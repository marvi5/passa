import ActivityKit
import SwiftUI
import UIKit
import UserNotifications

struct StartView: View {
    @State private var pressed = 0
    @State private var running = false
    @State private var restMessage = ""
    @State private var pushMessage = ""
    @State private var healthMessage = ""
    @StateObject private var content = ContentStore.shared

    private let green = Color(red: 0.04, green: 0.5, blue: 0.33)

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Funkcje telefonu").font(.largeTitle.bold())
                    Text("Tu sprawdzisz, czy wszystko działa na tym iPhonie.")
                        .foregroundStyle(.secondary)
                }

                step(
                    "1. Ekran blokady i dzwonek",
                    "Stuknij i zablokuj telefon. Po 20 sekundach ma zagrać dzwonek, także przy wyciszeniu i ze Spotify."
                ) {
                    button("Zacznij przerwę 20 s") { await startRest() }
                    message(restMessage)
                    result(pressed > 0, "Serie zaliczone z okienka: \(pressed)")
                    HStack(spacing: 24) {
                        Button("Posłuchaj dzwonka") { RestBell.shared.preview() }
                        if running { Button("Zakończ test") { Task { await endTest() } } }
                    }
                    .frame(minHeight: 44)
                }

                step(
                    "2. Popędzanie",
                    "Stuknij, zezwól na powiadomienia i zamknij apkę. Po 10 sekundach ma przyjść powiadomienie."
                ) {
                    button("Popędź mnie za 10 sekund") { await sendPush() }
                    message(pushMessage)
                }

                step("3. Aktualizacje", "Nowe wersje pobierają się same i włączają przy następnym otwarciu apki.") {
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
            refresh()
            // Tryb dla symulatora w chmurze: od razu pokazuje okienko, żeby dało się zrobić zrzut.
            if CommandLine.arguments.contains("--autostart") { await startRest(askFirst: false) }
        }
        .onReceive(NotificationCenter.default.publisher(for: .workoutChanged)) { _ in refresh() }
    }

    private func refresh() {
        let state = Workout.state
        running = state?.id == "test"
        if running { pressed = state?.pressed.count ?? 0 }
    }

    private func endTest() async {
        await Workout.end()
        restMessage = ""
    }

    private func startRest(askFirst: Bool = true) async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            restMessage = "Okienka są wyłączone. Włącz je: Ustawienia → Passa → Aktywności na żywo."
            return
        }
        if askFirst { _ = await askForNotifications() }
        if let real = Workout.state, real.id != "test" {
            restMessage = "Trwa prawdziwy trening. Test zrób po jego zakończeniu."
            return
        }
        await Workout.end()
        pressed = 0
        let sets = (1...4).map { PlannedSet(exercise: "Próbne ćwiczenie", number: $0, count: 4, goal: "20 kg × 10", rest: 20) }
        let now = Date()
        await Workout.apply(
            WorkoutState(id: "test", title: "Test", sets: sets, restStart: now, restEnd: now.addingTimeInterval(20), ring: true), seen: 0
        )
        restMessage = "Licznik działa. Zablokuj teraz telefon."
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
