import SwiftUI
import UIKit
import WebKit

/// Okno z ekranami Passy. Pliki czyta z telefonu, więc działa bez internetu.
struct PassaWebView: UIViewRepresentable {
    let store: ContentStore
    let openTests: () -> Void

    func makeCoordinator() -> Coordinator {
        Coordinator(store: store, openTests: openTests)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(ContentFiles(root: store.root), forURLScheme: "passa")
        config.userContentController.add(context.coordinator, name: "passa")
        // Lista funkcji tej wersji apki, bo ekrany aktualizują się częściej niż ona sama.
        config.userContentController.addUserScript(
            WKUserScript(source: "window.passaCan = ['clipboard'];", injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        context.coordinator.web = web
        store.willLoad()
        web.load(URLRequest(url: URL(string: "passa://app/index.html")!))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "passa")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        private let store: ContentStore
        private let openTests: () -> Void
        private var observer: NSObjectProtocol?
        weak var web: WKWebView?

        init(store: ContentStore, openTests: @escaping () -> Void) {
            self.store = store
            self.openTests = openTests
            super.init()
            observer = NotificationCenter.default.addObserver(forName: .workoutChanged, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.sendPressed() }
            }
        }

        deinit {
            if let observer { NotificationCenter.default.removeObserver(observer) }
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            switch type {
            case "ready": store.confirmReady()
            case "vibrate": vibrate(body["kind"] as? String)
            case "health": sendHealth()
            case "workout":
                guard let new: WorkoutMessage = decode(body) else { return }
                Task { @MainActor in await Workout.apply(new.state, seen: new.seen) }
            case "workoutEnd": Task { @MainActor in await Workout.end() }
            case "workoutNews": sendPressed()
            case "reminders":
                guard let new: ReminderMessage = decode(body) else { return }
                Task { await Reminders.replace(with: new.items) }
            case "tests": openTests()
            case "copy": UIPasteboard.general.string = body["text"] as? String ?? ""
            // iPhone sam pyta o zgodę na wklejenie; można ją dać na stałe w Ustawieniach.
            case "paste": send(["type": "paste", "text": UIPasteboard.general.string ?? ""])
            default: break
            }
        }

        private func decode<T: Decodable>(_ body: [String: Any]) -> T? {
            guard JSONSerialization.isValidJSONObject(body), let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
            return try? JSONDecoder().decode(T.self, from: data)
        }

        /// Dane idą do Passy jako argument, a nie jako sklejony kod.
        private func send(_ message: [String: Any]) {
            Task { @MainActor in
                _ = try? await web?.callAsyncJavaScript(
                    "window.passaNative?.(message)", arguments: ["message": message], contentWorld: .page
                )
            }
        }

        /// Serie zaliczone przyciskiem z okienka.
        private func sendPressed() {
            guard let state = Workout.state, !state.pressed.isEmpty else { return }
            send(["type": "sets", "id": state.id, "pressed": state.pressed.map { ($0.timeIntervalSince1970 * 1000).rounded() }])
        }

        /// System potrafi zamknąć okno z powodu pamięci; dane są zapisane, więc wystarczy je otworzyć od nowa.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        private func vibrate(_ kind: String?) {
            switch kind {
            case "done": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "alarm": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
        }

        private func sendHealth() {
            Task { @MainActor in
                var answer: [String: Any] = ["type": "health"]
                do {
                    answer["report"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(await PhoneReport.read()))
                } catch {
                    answer["error"] = error.localizedDescription
                }
                send(answer)
            }
        }

        /// W oknie zostaje tylko Passa. Linki do stron otwiera Safari.
        func webView(
            _ webView: WKWebView,
            decidePolicyFor action: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = action.request.url, url.scheme != "passa" else {
                decisionHandler(.allow)
                return
            }
            if url.scheme == "https" { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for action: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
            return nil
        }

        /// O zgodę na aparat pyta sam system, drugie pytanie jest zbędne.
        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            decisionHandler(type == .camera ? .grant : .deny)
        }
    }
}

/// Stan treningu przysłany przez Passę; czasy w milisekundach.
struct WorkoutMessage: Decodable {
    let id: String
    let title: String
    let seen: Int
    let ring: Bool
    let restStart: Double?
    let restEnd: Double?
    let sets: [PlannedSet]

    var state: WorkoutState {
        func date(_ ms: Double?) -> Date? { ms.map { Date(timeIntervalSince1970: $0 / 1000) } }
        return WorkoutState(id: id, title: title, sets: sets, restStart: date(restStart), restEnd: date(restEnd), ring: ring)
    }
}

struct ReminderMessage: Decodable {
    let items: [Reminder]
}

/// Podaje pliki z folderu z treścią pod adresem passa://app/.
final class ContentFiles: NSObject, WKURLSchemeHandler {
    private let root: URL
    private static let types = [
        "html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
        "json": "application/json; charset=utf-8", "webmanifest": "application/manifest+json", "png": "image/png",
    ]

    init(root: URL) {
        self.root = root
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let path = String(url.path.drop { $0 == "/" })
        let name = path.isEmpty ? "index.html" : path
        let allowed = name == "wersja.json" || ContentStore.isSafe(name)
        let data = allowed ? try? Data(contentsOf: root.appendingPathComponent(name)) : nil
        let type = Self.types[(name as NSString).pathExtension] ?? "application/octet-stream"
        let response = HTTPURLResponse(
            url: url,
            statusCode: data == nil ? 404 : 200,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": type, "Cache-Control": "no-store"]
        )!
        task.didReceive(response)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
