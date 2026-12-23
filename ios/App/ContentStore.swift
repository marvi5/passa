import CryptoKit
import Foundation

/// Plik wersja.json: numer wersji i suma kontrolna każdego pliku.
struct ContentManifest: Codable {
    let version: Int
    let files: [String: String]
}

enum ContentError: LocalizedError {
    case badResponse
    case badPath(String)
    case badChecksum(String)

    var errorDescription: String? {
        switch self {
        case .badResponse: return "Serwer z aktualizacjami nie odpowiada."
        case .badPath(let path): return "Niedozwolona nazwa pliku: \(path)"
        case .badChecksum(let path): return "Plik \(path) pobrał się z błędem."
        }
    }
}

/// Ekrany i logika Passy. Apka ma w sobie wersję startową, a nowsze pobiera sama:
/// sprawdza sumy kontrolne, włącza je przy następnym otwarciu i wraca do poprzedniej, gdy nowa się nie uruchomi.
@MainActor
final class ContentStore: ObservableObject {
    static let shared = ContentStore(
        bundled: Bundle.main.bundleURL.appendingPathComponent("web", isDirectory: true),
        library: FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Tresc", isDirectory: true),
        defaults: .standard,
        updates: (Bundle.main.object(forInfoDictionaryKey: "PassaUpdateURL") as? String).flatMap(URL.init(string:))
    )

    @Published private(set) var status = ""
    @Published private(set) var version = 0
    private(set) var root: URL

    private let bundled: URL
    private let library: URL
    private let defaults: UserDefaults
    private let updates: URL?
    private let files = FileManager.default
    private var checking = false

    private enum Key {
        static let confirmed = "contentConfirmed"
        static let attempts = "contentAttempts"
        static let rejected = "contentRejected"
    }
    /// Dwie nieudane próby, a nie jedna: pierwszą mogło przerwać szybkie zamknięcie apki.
    private static let maxAttempts = 2

    init(bundled: URL, library: URL, defaults: UserDefaults, updates: URL?) {
        self.bundled = bundled
        self.library = library
        self.defaults = defaults
        self.updates = updates
        root = bundled
        activate()
    }

    var versionText: String {
        guard version > 0 else { return "nieznanego dnia" }
        return Date(timeIntervalSince1970: TimeInterval(version)).formatted(date: .abbreviated, time: .shortened)
    }

    // MARK: Wybór wersji

    /// Włącza najnowszą sprawną wersję. Wywoływane, gdy Passa nie jest akurat otwarta.
    func activate() {
        let base = manifest(in: bundled)?.version ?? 0
        if version > base, defaults.integer(forKey: Key.confirmed) != version,
           defaults.integer(forKey: Key.attempts) >= Self.maxAttempts {
            reject(version)
        }
        let rejected = defaults.integer(forKey: Key.rejected)
        let best = downloaded().first { $0 > base && $0 != rejected && isComplete(folder($0)) }
        // Po restarcie apki `version` jest zerem, więc zepsutą wersję rozpoznajemy też tutaj.
        if let best, version == 0, defaults.integer(forKey: Key.confirmed) != best,
           defaults.integer(forKey: Key.attempts) >= Self.maxAttempts {
            reject(best)
            return activate()
        }
        if let best {
            if best != version, version != 0 { defaults.set(0, forKey: Key.attempts) }
            root = folder(best)
            version = best
        } else {
            root = bundled
            version = base
        }
        // Zostaje bieżąca i jedna poprzednia, na wypadek powrotu.
        for old in downloaded().filter({ $0 < version }).dropFirst() { try? files.removeItem(at: folder(old)) }
    }

    /// Passa zaczyna się ładować.
    func willLoad() {
        guard defaults.integer(forKey: Key.confirmed) != version else { return }
        defaults.set(defaults.integer(forKey: Key.attempts) + 1, forKey: Key.attempts)
    }

    /// Passa zgłosiła, że działa.
    func confirmReady() {
        defaults.set(version, forKey: Key.confirmed)
        defaults.set(0, forKey: Key.attempts)
    }

    private func reject(_ bad: Int) {
        defaults.set(bad, forKey: Key.rejected)
        defaults.set(0, forKey: Key.attempts)
        try? files.removeItem(at: folder(bad))
        version = 0
        status = "Nowa wersja nie działała, więc wróciła poprzednia."
    }

    private func folder(_ version: Int) -> URL {
        library.appendingPathComponent(String(version), isDirectory: true)
    }

    private func downloaded() -> [Int] {
        ((try? files.contentsOfDirectory(atPath: library.path)) ?? []).compactMap { Int($0) }.sorted(by: >)
    }

    private func manifest(in folder: URL) -> ContentManifest? {
        guard let data = try? Data(contentsOf: folder.appendingPathComponent("wersja.json")) else { return nil }
        return try? JSONDecoder().decode(ContentManifest.self, from: data)
    }

    private func isComplete(_ folder: URL) -> Bool {
        guard let manifest = manifest(in: folder) else { return false }
        return manifest.files.keys.allSatisfy { files.fileExists(atPath: folder.appendingPathComponent($0).path) }
    }

    // MARK: Pobieranie

    func check() async {
        guard let updates, !checking else { return }
        checking = true
        defer { checking = false }
        let temporary = library.appendingPathComponent("pobieranie", isDirectory: true)
        do {
            let list = try await download("wersja.json", from: updates, stamp: Int(Date().timeIntervalSince1970))
            let remote = try JSONDecoder().decode(ContentManifest.self, from: list)
            let newest = max(version, downloaded().first ?? 0, defaults.integer(forKey: Key.rejected))
            guard remote.version > newest else {
                if remote.version <= version { status = "Masz najnowszą wersję." }
                return
            }
            status = "Pobieram nową wersję."
            try? files.removeItem(at: temporary)
            for (path, checksum) in remote.files {
                guard Self.isSafe(path) else { throw ContentError.badPath(path) }
                let data = try await download(path, from: updates, stamp: remote.version)
                guard Self.checksum(data) == checksum else { throw ContentError.badChecksum(path) }
                let target = temporary.appendingPathComponent(path)
                try files.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try data.write(to: target)
            }
            try list.write(to: temporary.appendingPathComponent("wersja.json"))
            try? files.removeItem(at: folder(remote.version))
            // Folder dostaje właściwą nazwę dopiero, gdy jest kompletny.
            try files.moveItem(at: temporary, to: folder(remote.version))
            status = "Nowa wersja jest pobrana. Włączy się przy następnym otwarciu."
        } catch {
            try? files.removeItem(at: temporary)
            status = "Nie udało się pobrać aktualizacji: \(error.localizedDescription)"
        }
    }

    private func download(_ path: String, from base: URL, stamp: Int) async throws -> Data {
        var url = base.appendingPathComponent(path)
        if !url.isFileURL {
            guard url.scheme == "https" else { throw ContentError.badResponse }
            // Znacznik omija pamięć podręczną serwera, więc pliki pasują do listy.
            url.append(queryItems: [URLQueryItem(name: "v", value: String(stamp))])
        }
        let request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, http.statusCode != 200 { throw ContentError.badResponse }
        return data
    }

    nonisolated static func checksum(_ data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    /// Tylko zwykłe nazwy plików wewnątrz folderu z treścią.
    nonisolated static func isSafe(_ path: String) -> Bool {
        let parts = path.split(separator: "/", omittingEmptySubsequences: false)
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._-")
        return !path.isEmpty && path != "wersja.json" && parts.allSatisfy { part in
            !part.isEmpty && part != "." && part != ".." && part.unicodeScalars.allSatisfy(allowed.contains)
        }
    }
}
