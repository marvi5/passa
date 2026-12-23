import ActivityKit
import Foundation
import UserNotifications

struct PlannedSet: Codable, Hashable {
    let exercise: String
    let number: Int
    let count: Int
    let goal: String
    /// Przerwa po tej serii, w sekundach.
    let rest: Int
}

/// Trwający trening widziany przez telefon. Zapisuje się od razu, bo przycisk z okienka
/// może obudzić apkę, której ekrany jeszcze nie działają.
struct WorkoutState: Codable, Equatable {
    var id: String
    var title: String
    /// Serie, które zostały; pierwsza jest bieżąca.
    var sets: [PlannedSet]
    var restStart: Date?
    var restEnd: Date?
    var ring: Bool
    /// Kiedy zaliczono serie przyciskiem z okienka. Passa dopisuje je do treningu.
    var pressed: [Date] = []

    mutating func completeSet(at now: Date) {
        guard let done = sets.first else { return }
        sets.removeFirst()
        pressed.append(now)
        let resting = !sets.isEmpty && done.rest > 0
        restStart = resting ? now : nil
        restEnd = resting ? now.addingTimeInterval(TimeInterval(done.rest)) : nil
    }
}

@MainActor
enum Workout {
    /// Apka podpina tu dzwonek i ekrany Passy.
    static var onChange: ((WorkoutState?) -> Void)?

    private static let key = "workoutState"

    static var state: WorkoutState? {
        get { UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(WorkoutState.self, from: $0) } }
        set { UserDefaults.standard.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: key) }
    }

    /// Nowy stan z Passy. `seen` to liczba stuknięć z okienka, o których Passa już wie;
    /// jeśli nie zna wszystkich, jej stan jest nieaktualny i najpierw dostaje brakujące.
    static func apply(_ new: WorkoutState, seen: Int) async {
        var next = new
        if let old = state, old.id == new.id {
            guard seen >= old.pressed.count else {
                onChange?(old)
                return
            }
            next.pressed = old.pressed
        }
        state = next
        await show(next)
    }

    static func completeSet() async {
        guard var current = state else { return }
        current.completeSet(at: Date())
        state = current
        await show(current)
    }

    static func restFinished() async {
        guard var current = state, current.restEnd != nil else { return }
        current.restStart = nil
        current.restEnd = nil
        state = current
        await show(current)
    }

    static func end() async {
        state = nil
        cancelRestNotification()
        for activity in Activity<RestAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        onChange?(nil)
    }

    private static func show(_ current: WorkoutState) async {
        let next = current.sets.first
        let content = ActivityContent(
            state: RestAttributes.ContentState(
                exercise: next?.exercise ?? current.title,
                setNumber: next?.number ?? 0,
                setCount: next?.count ?? 0,
                goal: next?.goal ?? "",
                restStart: current.restStart,
                restEnd: current.restEnd,
                finished: next == nil
            ),
            // Po tej chwili system sam przerysuje okienko, nawet gdy apka śpi.
            staleDate: current.restEnd
        )
        let running = Activity<RestAttributes>.activities
        if running.isEmpty {
            // Nowe okienko można otworzyć tylko z otwartej apki; w tle zostaje samo powiadomienie.
            _ = try? Activity.request(attributes: RestAttributes(workout: current.title), content: content, pushType: nil)
        }
        for activity in running { await activity.update(content) }
        // W trakcie aktualizacji mogło przyjść coś nowszego; wtedy resztą zajmie się tamto wywołanie.
        guard state == current else { return }

        cancelRestNotification()
        if let end = current.restEnd, let next {
            // Zapas na wypadek, gdyby system uśpił apkę. Gdy dzwonek zagra, to powiadomienie jest odwoływane.
            try? await notify(
                id: "rest", title: "Koniec przerwy",
                body: "\(next.exercise), seria \(next.number) z \(next.count): \(next.goal)",
                after: end.timeIntervalSinceNow + 1.5,
                sound: current.ring ? UNNotificationSound(named: UNNotificationSoundName("dzwonek.wav")) : .default
            )
            guard state == current else { return }
        }
        onChange?(current)
    }

    static func cancelRestNotification() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["rest"])
    }

    static func notify(id: String, title: String, body: String, after seconds: TimeInterval, sound: UNNotificationSound? = .default) async throws {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = sound
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(0.5, seconds), repeats: false)
        try await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
