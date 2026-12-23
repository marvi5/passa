import SwiftUI

/// Od razu cała Passa. Ekran testów otwiera się z jej ustawień.
struct RootView: View {
    @StateObject private var content = ContentStore.shared
    @Environment(\.scenePhase) private var phase
    @State private var testsOpen = false
    @State private var leftAt: Date?

    var body: some View {
        PassaWebView(store: content, openTests: { testsOpen = true })
            .id(content.version)
            .ignoresSafeArea()
            .sheet(isPresented: $testsOpen) { StartView() }
            .task {
                if CommandLine.arguments.contains("--tests") { testsOpen = true }
                await content.check()
            }
            .onChange(of: phase) { _, now in
                if now == .background { leftAt = Date() }
                guard now == .active else { return }
                // Pobrana wersja włącza się po dłuższej przerwie, a nigdy w trakcie treningu.
                if let left = leftAt, Date().timeIntervalSince(left) > 600, Workout.state == nil { content.activate() }
                leftAt = nil
                Task { await content.check() }
            }
    }
}
