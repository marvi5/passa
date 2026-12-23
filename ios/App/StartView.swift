import ActivityKit
import SwiftUI
import UIKit
import UserNotifications

struct StartView: View {
    @AppStorage(Workout.doneKey) private var done = 0
    @AppStorage(Workout.lockScreenKey) private var fromLockScreen = 0
    @State private var restMessage = ""
    @State private var pushMessage = ""
    @State private var healthMessage = ""
    @State private var passaOpen = false
    @StateObject private var content = ContentStore.shared
    @Environment(\.scenePhase) private var phase

    private let green = Color(red: 0.04, green: 0.5, blue: 0.33)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Passa").font(.largeTitle.bold())
                    Text("Wersja próbna. Sprawdź po kolei te cztery rzeczy.")
                        .foregroundStyle(.secondary)
                }

                step(
                    "1. Ekran blokady",
                    "Stuknij, zablokuj telefon i poczekaj na okienko. Naciśnij w nim „Zrobione”, licznik ma ruszyć od nowa."
                ) {
                    button("Zacznij przerwę 30 s") { await startRest() }
                    message(restMessage)
                    result(fromLockScreen > 0, "Serie zaliczone z okienka: \(fromLockScreen)")
                    if done > 0 {
                        Button("Zakończ test") { Task { await Workout.finish() } }
                            .frame(minHeight: 44)
                    }
                }

                step(
                    "2. Popędzanie",
                    "Stuknij, zezwól na powiadomienia i zamknij apkę. Po 10 sekundach ma przyjść powiadomienie."
                ) {
                    button("Popędź mnie za 10 sekund") { await sendPush() }
                    message(pushMessage)
                }

                step(
                    "3. Cała Passa i aktualizacje",
                    "Nowe wersje pobierają się same i włączają przy następnym otwarciu apki."
                ) {
                    button("Otwórz Passę") { passaOpen = true }
                    Text("Wersja z \(content.versionText)").font(.subheadline)
                    message(content.status)
                    Button("Sprawdź aktualizację") { Task { await content.check() } }
                        .frame(minHeight: 44)
                }

                step(
                    "4. Zdrowie",
                    "Stuknij i zezwól na odczyt kroków i snu. Jeśli wyskoczy błąd, wyślij mi zrzut."
                ) {
                    button("Odczytaj kroki i sen") { await readHealth() }
                    message(healthMessage)
                }

                Text("iOS \(UIDevice.current.systemVersion) · \(Bundle.main.bundleIdentifier ?? "?")\nGdy coś nie działa, wyślij zrzut tego ekranu.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            .padding(24)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .task {
            // Tryb dla symulatora w chmurze: od razu pokazuje okienko, żeby dało się zrobić zrzut.
            if CommandLine.arguments.contains("--autostart") { await startRest(askFirst: false) }
            if CommandLine.arguments.contains("--passa") { passaOpen = true }
            await content.check()
        }
        .sheet(isPresented: $passaOpen) {
            PassaWebView(store: content)
                .ignoresSafeArea(edges: .bottom)
                .presentationDragIndicator(.visible)
        }
        .onChange(of: phase) { _, now in
            guard now == .active, !passaOpen else { return }
            content.activate()
            Task { await content.check() }
        }
    }

    private func startRest(askFirst: Bool = true) async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            restMessage = "Okienka są wyłączone. Włącz je: Ustawienia → Passa → Aktywności na żywo."
            return
        }
        if askFirst { _ = await askForNotifications() }
        do {
            try await Workout.start()
            restMessage = "Licznik działa. Zablokuj teraz telefon."
        } catch {
            restMessage = "Nie udało się: \(error.localizedDescription) (\(String(describing: error)))"
        }
    }

    private func sendPush() async {
        guard await askForNotifications() else {
            pushMessage = "Brak zgody. Włącz ją: Ustawienia → Passa → Powiadomienia."
            return
        }
        do {
            try await Workout.notify(
                id: "push",
                title: "Umowa była inna.",
                body: "Mycie twarzy: 3 dni przerwy. Zacznij od jednej rzeczy.",
                after: 10
            )
            pushMessage = "Wysłane. Zamknij apkę i poczekaj."
        } catch {
            pushMessage = "Nie udało się: \(error.localizedDescription)"
        }
    }

    private func readHealth() async {
        do {
            let report = try await HealthReader.read()
            let today = HealthReader.dayKey(Date(), .current)
            let steps = report.steps[today].map { "\($0) kroków dziś" } ?? "brak kroków z dziś"
            let night = report.sleep[today].map { "sen \($0.from)–\($0.to)" } ?? "brak snu z tej nocy"
            healthMessage = "Odczytane: \(steps), \(night). Dni z krokami: \(report.steps.count)."
            if report == HealthReport() {
                healthMessage = "Brak danych. Sprawdź zgodę: Ustawienia → Zdrowie → Dostęp do danych → Passa."
            }
        } catch {
            healthMessage = "Nie udało się: \(error.localizedDescription)"
        }
    }

    private func askForNotifications() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    private func step<Content: View>(_ title: String, _ text: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.title2.bold())
            Text(text)
            content()
        }
    }

    private func button(_ title: String, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            Text(title)
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 54)
                .foregroundStyle(Color(uiColor: .systemBackground))
                .background(Color(uiColor: .label), in: RoundedRectangle(cornerRadius: 16))
        }
    }

    @ViewBuilder
    private func message(_ text: String) -> some View {
        if !text.isEmpty {
            Text(text).font(.subheadline).foregroundStyle(.secondary)
        }
    }

    private func result(_ ok: Bool, _ text: String) -> some View {
        Label(text, systemImage: ok ? "checkmark.circle.fill" : "circle")
            .foregroundStyle(ok ? green : Color.secondary)
    }
}
