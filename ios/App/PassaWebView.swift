import SwiftUI
import UIKit
import WebKit

/// Okno z ekranami Passy. Pliki czyta z telefonu, więc działa bez internetu.
struct PassaWebView: UIViewRepresentable {
    let store: ContentStore

    func makeCoordinator() -> Coordinator {
        Coordinator(store: store)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(ContentFiles(root: store.root), forURLScheme: "passa")
        config.userContentController.add(context.coordinator, name: "passa")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = .systemBackground
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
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

        init(store: ContentStore) {
            self.store = store
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            switch type {
            case "ready": store.confirmReady()
            case "vibrate": vibrate(body["kind"] as? String)
            case "health": sendHealth(to: message.webView)
            default: break
            }
        }

        private func vibrate(_ kind: String?) {
            switch kind {
            case "done": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "alarm": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
        }

        private func sendHealth(to web: WKWebView?) {
            Task { @MainActor in
                var answer: [String: Any] = ["type": "health"]
                do {
                    answer["report"] = try JSONSerialization.jsonObject(with: JSONEncoder().encode(await HealthReader.read()))
                } catch {
                    answer["error"] = error.localizedDescription
                }
                // Dane idą jako argument, a nie jako sklejony kod.
                _ = try? await web?.callAsyncJavaScript(
                    "window.passaNative?.(message)", arguments: ["message": answer], contentWorld: .page
                )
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
