import XCTest
@testable import Passa

@MainActor
final class ContentStoreTests: XCTestCase {
    private var base: URL!
    private var defaults: UserDefaults!
    private var suite = ""

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        suite = UUID().uuidString
        defaults = UserDefaults(suiteName: suite)
        try publish(100, in: "bundled")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
        defaults.removePersistentDomain(forName: suite)
    }

    /// Udaje opublikowaną wersję: dwa pliki i lista z sumami.
    private func publish(_ version: Int, in folder: String, corrupt: Bool = false, extra: String? = nil) throws {
        let dir = base.appendingPathComponent(folder, isDirectory: true)
        try? FileManager.default.removeItem(at: dir)
        try FileManager.default.createDirectory(at: dir.appendingPathComponent("js"), withIntermediateDirectories: true)
        var sums: [String: String] = [:]
        for path in ["index.html", "js/app.js"] {
            let data = Data("\(path) \(version)".utf8)
            try data.write(to: dir.appendingPathComponent(path))
            sums[path] = corrupt ? "0000" : ContentStore.checksum(data)
        }
        if let extra { sums[extra] = "0000" }
        try JSONEncoder().encode(ContentManifest(version: version, files: sums)).write(to: dir.appendingPathComponent("wersja.json"))
    }

    private func open() -> ContentStore {
        ContentStore(
            bundled: base.appendingPathComponent("bundled", isDirectory: true),
            library: base.appendingPathComponent("library", isDirectory: true),
            defaults: defaults,
            updates: base.appendingPathComponent("server", isDirectory: true)
        )
    }

    func testDownloadsAndSwitchesOnNextOpen() async throws {
        try publish(200, in: "server")
        let store = open()
        XCTAssertEqual(store.version, 100)
        await store.check()
        XCTAssertEqual(store.version, 100, "w trakcie używania nic się nie podmienia")
        let next = open()
        XCTAssertEqual(next.version, 200)
        XCTAssertEqual(try String(contentsOf: next.root.appendingPathComponent("js/app.js"), encoding: .utf8), "js/app.js 200")
    }

    func testIgnoresOlderAndDamagedVersions() async throws {
        try publish(50, in: "server")
        await open().check()
        XCTAssertEqual(open().version, 100)
        try publish(300, in: "server", corrupt: true)
        await open().check()
        XCTAssertEqual(open().version, 100)
        try publish(300, in: "server", extra: "../poza.txt")
        await open().check()
        XCTAssertEqual(open().version, 100)
    }

    func testReturnsToPreviousWhenNewVersionNeverStarts() async throws {
        try publish(200, in: "server")
        await open().check()
        let good = open()
        good.willLoad()
        good.confirmReady()
        try publish(300, in: "server")
        await good.check()

        open().willLoad()
        XCTAssertEqual(open().version, 300, "jedna przerwana próba to za mało")
        open().willLoad()
        XCTAssertEqual(open().version, 200)
        await open().check()
        XCTAssertEqual(open().version, 200, "zepsuta wersja nie wraca")

        try publish(400, in: "server")
        await open().check()
        XCTAssertEqual(open().version, 400)
    }

    func testNewerAppReplacesOldDownload() async throws {
        try publish(200, in: "server")
        await open().check()
        try publish(500, in: "bundled")
        XCTAssertEqual(open().version, 500)
    }

    func testSafePaths() {
        for path in ["index.html", "js/app.js", "icons/icon-180.png"] { XCTAssertTrue(ContentStore.isSafe(path), path) }
        for path in ["", "/etc/x", "../x", "js/../x", "js//x", "a b", "js\\x", "wersja.json"] { XCTAssertFalse(ContentStore.isSafe(path), path) }
    }
}
