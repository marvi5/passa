import XCTest
@testable import Passa

final class PhoneReportTests: XCTestCase {
    private var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Warsaw")!
        return c
    }()

    private func date(_ day: Int, _ hour: Int, _ minute: Int, month: Int = 12) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: month, day: day, hour: hour, minute: minute))!
    }

    func testNightFromShortcuts() {
        var log = SleepLog()
        XCTAssertNil(log.wake(date(23, 7, 0), calendar: calendar), "bez zaśnięcia nie ma nocy")
        log.bed(date(22, 23, 40))
        XCTAssertEqual(log.wake(date(23, 7, 10), calendar: calendar), 7.5 * 3600)
        XCTAssertEqual(log.nights, ["2026-12-23": .init(from: "23:40", to: "07:10")])
        XCTAssertNil(log.bedAt)
    }

    func testMistakesAreNotSleep() {
        var log = SleepLog()
        log.bed(date(23, 22, 0))
        XCTAssertNil(log.wake(date(23, 22, 5), calendar: calendar))
        log.bed(date(20, 22, 0))
        XCTAssertNil(log.wake(date(23, 7, 0), calendar: calendar))
        XCTAssertTrue(log.nights.isEmpty)
    }

    func testKeepsTwoWeeks() {
        var log = SleepLog()
        for day in 1...20 {
            log.bed(date(day, 0, 30))
            _ = log.wake(date(day, 7, 0), calendar: calendar)
        }
        XCTAssertEqual(log.nights.count, 14)
        XCTAssertNotNil(log.nights["2026-12-20"])
        XCTAssertNil(log.nights["2026-12-06"])
    }

    func testStepDaysEndNowAndSurviveClockChange() {
        let now = date(26, 15, 0, month: 10) // 25 października 2026 doba ma 25 godzin
        let days = StepCounter.ranges(days: 3, now: now, calendar: calendar)
        XCTAssertEqual(days.map { PhoneReport.dayKey($0.start, calendar) }, ["2026-10-26", "2026-10-25", "2026-10-24"])
        let hours: [Double] = [15, 25, 24]
        XCTAssertEqual(days.map { $0.duration / 3600 }, hours)
    }

    func testReportMatchesWhatPassaReads() throws {
        let report = PhoneReport(steps: ["2026-12-23": 8421], sleep: ["2026-12-23": .init(from: "23:40", to: "07:10")])
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(report)) as? NSDictionary
        XCTAssertEqual(json, ["steps": ["2026-12-23": 8421], "sleep": ["2026-12-23": ["from": "23:40", "to": "07:10"]]])
    }
}
