import XCTest
@testable import Passa

final class HealthReaderTests: XCTestCase {
    private var calendar: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "Europe/Warsaw")!
        return c
    }()

    private func sleep(_ from: (Int, Int, Int), _ to: (Int, Int, Int)) -> DateInterval {
        func date(_ x: (Int, Int, Int)) -> Date {
            calendar.date(from: DateComponents(year: 2026, month: 12, day: x.0, hour: x.1, minute: x.2))!
        }
        return DateInterval(start: date(from), end: date(to))
    }

    func testJoinsPhasesIntoOneNight() {
        let phases = [sleep((22, 23, 40), (23, 2, 0)), sleep((23, 2, 30), (23, 5, 0)), sleep((23, 5, 0), (23, 7, 10))]
        XCTAssertEqual(HealthReader.nights(from: phases, calendar: calendar), ["2026-12-23": .init(from: "23:40", to: "07:10")])
    }

    func testNapDoesNotReplaceNight() {
        let day = [sleep((23, 0, 30), (23, 7, 0)), sleep((23, 15, 0), (23, 16, 30)), sleep((23, 20, 0), (23, 20, 20))]
        XCTAssertEqual(HealthReader.nights(from: day, calendar: calendar), ["2026-12-23": .init(from: "00:30", to: "07:00")])
    }

    func testOverlappingSourcesAndNoData() {
        let both = [sleep((22, 23, 0), (23, 7, 0)), sleep((22, 23, 30), (23, 6, 0))]
        XCTAssertEqual(HealthReader.nights(from: both, calendar: calendar)["2026-12-23"], .init(from: "23:00", to: "07:00"))
        XCTAssertTrue(HealthReader.nights(from: [], calendar: calendar).isEmpty)
    }

    func testReportMatchesWhatPassaReads() throws {
        let report = HealthReport(steps: ["2026-12-23": 8421], sleep: ["2026-12-23": .init(from: "23:40", to: "07:10")])
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(report)) as? NSDictionary
        XCTAssertEqual(json, ["steps": ["2026-12-23": 8421], "sleep": ["2026-12-23": ["from": "23:40", "to": "07:10"]]])
    }
}
