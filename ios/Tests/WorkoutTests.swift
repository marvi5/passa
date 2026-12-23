import XCTest
@testable import Passa

final class WorkoutTests: XCTestCase {
    private func planned(_ number: Int, rest: Int = 90) -> PlannedSet {
        PlannedSet(exercise: "Wiosło", number: number, count: 3, goal: "35 kg × 8", rest: rest)
    }

    func testButtonMovesToNextSetAndStartsRest() {
        let now = Date(timeIntervalSince1970: 1000)
        var state = WorkoutState(id: "1", title: "Plecy", sets: [planned(1), planned(2, rest: 60)], ring: true)
        state.completeSet(at: now)
        XCTAssertEqual(state.sets.map(\.number), [2])
        XCTAssertEqual(state.restEnd, now.addingTimeInterval(90))
        XCTAssertEqual(state.pressed, [now])
        state.completeSet(at: now)
        XCTAssertTrue(state.sets.isEmpty)
        XCTAssertNil(state.restEnd, "po ostatniej serii nie ma przerwy")
        state.completeSet(at: now)
        XCTAssertEqual(state.pressed.count, 2, "stuknięcie po końcu nic nie zmienia")
    }

    func testStateSurvivesSaving() throws {
        let state = WorkoutState(id: "1", title: "Plecy", sets: [planned(1)], restStart: Date(timeIntervalSince1970: 5), restEnd: Date(timeIntervalSince1970: 95), ring: false, pressed: [Date(timeIntervalSince1970: 5)])
        XCTAssertEqual(try JSONDecoder().decode(WorkoutState.self, from: JSONEncoder().encode(state)), state)
    }

    @MainActor
    func testOldScreenDoesNotUndoLockScreenPress() async {
        await Workout.end()
        let start = WorkoutState(id: "t", title: "Plecy", sets: [planned(1), planned(2), planned(3)], ring: false)
        await Workout.apply(start, seen: 0)
        await Workout.completeSet()
        await Workout.apply(start, seen: 0)
        XCTAssertEqual(Workout.state?.sets.count, 2, "ekran nie wiedział o stuknięciu, więc jego stan jest pomijany")
        await Workout.apply(WorkoutState(id: "t", title: "Plecy", sets: [planned(3)], ring: false), seen: 1)
        XCTAssertEqual(Workout.state?.sets.count, 1)
        XCTAssertEqual(Workout.state?.pressed.count, 1)
        await Workout.end()
        XCTAssertNil(Workout.state)
    }

    func testMessageFromScreen() throws {
        let json = #"{"type":"workout","id":"17","title":"Plecy","seen":2,"ring":true,"restStart":null,"restEnd":5000,"sets":[{"exercise":"A","number":1,"count":3,"goal":"10","rest":60}]}"#
        let message = try JSONDecoder().decode(WorkoutMessage.self, from: Data(json.utf8))
        XCTAssertEqual(message.state.restEnd, Date(timeIntervalSince1970: 5))
        XCTAssertNil(message.state.restStart)
        XCTAssertEqual(message.seen, 2)
    }

    func testRemindersSkipPastAndForeign() {
        let now = Date(timeIntervalSince1970: 100)
        let list = [("nudge-b", 300.0), ("nudge-a", 200), ("nudge-old", 50), ("rest", 400)].map { Reminder(id: $0.0, title: "", body: "", at: $0.1 * 1000) }
        XCTAssertEqual(Reminders.upcoming(list, now: now).map(\.id), ["nudge-a", "nudge-b"])
    }

    func testBellAndSilenceAreValidSounds() throws {
        XCTAssertNotNil(Bundle.main.url(forResource: "dzwonek", withExtension: "wav"))
        XCTAssertEqual(RestBell.silentFile().count, 44 + 80000)
    }
}
