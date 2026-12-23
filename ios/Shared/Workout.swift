import ActivityKit
import Foundation
import UserNotifications

struct PlannedSet {
    let exercise: String
    let number: Int
    let count: Int
    let goal: String
}

/// Krótki trening na próbę. Działa też wtedy, gdy apka jest w tle, bo wywołuje go przycisk z okienka.
@MainActor
enum Workout {
    static let doneKey = "setsDone"
    static let lockScreenKey = "setsDoneFromLockScreen"
    static let restSeconds: TimeInterval = 30

    static let sets: [PlannedSet] = [
        PlannedSet(exercise: "Ściąganie drążka", number: 1, count: 3, goal: "70 kg × 8"),
        PlannedSet(exercise: "Ściąganie drążka", number: 2, count: 3, goal: "70 kg × 8"),
        PlannedSet(exercise: "Ściąganie drążka", number: 3, count: 3, goal: "60 kg × 7"),
        PlannedSet(exercise: "Wiosłowanie hantlem", number: 1, count: 3, goal: "35 kg × 8"),
        PlannedSet(exercise: "Wiosłowanie hantlem", number: 2, count: 3, goal: "35 kg × 8"),
        PlannedSet(exercise: "Wiosłowanie hantlem", number: 3, count: 3, goal: "35 kg × 8"),
    ]

    private static var store: UserDefaults { .standard }

    static func start() async throws {
        await finish()
        store.set(0, forKey: doneKey)
        store.set(0, forKey: lockScreenKey)
        let content = restContent(for: sets[0])
        _ = try Activity.request(
            attributes: RestAttributes(workout: "Próbny trening"),
            content: content,
            pushType: nil
        )
        await announceRestEnd(content.state)
    }

    static func completeSet() async {
        let done = store.integer(forKey: doneKey) + 1
        store.set(done, forKey: doneKey)
        store.set(store.integer(forKey: lockScreenKey) + 1, forKey: lockScreenKey)
        guard done < sets.count else {
            await finish()
            return
        }
        let content = restContent(for: sets[done])
        for activity in Activity<RestAttributes>.activities {
            await activity.update(content)
        }
        await announceRestEnd(content.state)
    }

    static func finish() async {
        for activity in Activity<RestAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: ["rest"])
    }

    /// Po `staleDate` system sam przerysowuje okienko, więc koniec przerwy widać bez budzenia apki.
    private static func restContent(for planned: PlannedSet) -> ActivityContent<RestAttributes.ContentState> {
        let now = Date()
        let end = now.addingTimeInterval(restSeconds)
        let state = RestAttributes.ContentState(
            exercise: planned.exercise,
            setNumber: planned.number,
            setCount: planned.count,
            goal: planned.goal,
            restStart: now,
            restEnd: end
        )
        return ActivityContent(state: state, staleDate: end)
    }

    private static func announceRestEnd(_ state: RestAttributes.ContentState) async {
        // Brak zgody na powiadomienia nie może zatrzymać licznika.
        try? await notify(
            id: "rest",
            title: "Koniec przerwy",
            body: "\(state.exercise), seria \(state.setNumber) z \(state.setCount): \(state.goal)",
            after: state.restEnd.timeIntervalSinceNow
        )
    }

    static func notify(id: String, title: String, body: String, after seconds: TimeInterval) async throws {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, seconds), repeats: false)
        let request = UNNotificationRequest(identifier: id, content: content, trigger: trigger)
        try await UNUserNotificationCenter.current().add(request)
    }
}
