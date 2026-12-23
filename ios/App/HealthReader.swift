import Foundation
import HealthKit

/// Kroki i sen z ostatnich dni. Apka tylko czyta, niczego w Zdrowiu nie zapisuje.
struct HealthReport: Encodable, Equatable {
    struct Night: Encodable, Equatable {
        let from: String
        let to: String
    }

    var steps: [String: Int] = [:]
    var sleep: [String: Night] = [:]
}

enum HealthError: LocalizedError {
    case unavailable

    var errorDescription: String? { "Zdrowie nie jest dostępne na tym urządzeniu." }
}

enum HealthReader {
    private static let store = HKHealthStore()

    static func read(days: Int = 14) async throws -> HealthReport {
        guard HKHealthStore.isHealthDataAvailable() else { throw HealthError.unavailable }
        let stepType = HKQuantityType(.stepCount)
        let sleepType = HKCategoryType(.sleepAnalysis)
        try await store.requestAuthorization(toShare: [], read: [stepType, sleepType])

        let calendar = Calendar.current
        let now = Date()
        let start = calendar.date(byAdding: .day, value: 1 - days, to: calendar.startOfDay(for: now))!
        let range = HKQuery.predicateForSamples(withStart: start, end: now)
        var report = HealthReport()

        let daily = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: stepType, predicate: range),
            options: .cumulativeSum,
            anchorDate: start,
            intervalComponents: DateComponents(day: 1)
        )
        for day in try await daily.result(for: store).statistics() {
            guard let sum = day.sumQuantity() else { continue }
            report.steps[dayKey(day.startDate, calendar)] = Int(sum.doubleValue(for: .count()))
        }

        let samples = HKSampleQueryDescriptor(
            predicates: [.categorySample(type: sleepType, predicate: range)],
            sortDescriptors: [SortDescriptor(\.startDate)]
        )
        let asleep = Set(HKCategoryValueSleepAnalysis.allAsleepValues.map(\.rawValue))
        let intervals = try await samples.result(for: store)
            .filter { asleep.contains($0.value) }
            .map { DateInterval(start: $0.startDate, end: $0.endDate) }
        report.sleep = nights(from: intervals, calendar: calendar)
        return report
    }

    /// Łączy fazy snu w noce. Przerwa do 2 godzin to nadal ta sama noc, a z drzemek i nocy zostaje najdłuższy sen dnia.
    static func nights(from intervals: [DateInterval], calendar: Calendar) -> [String: HealthReport.Night] {
        var blocks: [DateInterval] = []
        for interval in intervals.sorted(by: { $0.start < $1.start }) {
            if let last = blocks.last, interval.start.timeIntervalSince(last.end) <= 2 * 3600 {
                blocks[blocks.count - 1] = DateInterval(start: last.start, end: max(last.end, interval.end))
            } else {
                blocks.append(interval)
            }
        }
        var longest: [String: DateInterval] = [:]
        for block in blocks where block.duration >= 3600 && block.duration < 24 * 3600 {
            let key = dayKey(block.end, calendar)
            if block.duration > longest[key]?.duration ?? 0 { longest[key] = block }
        }
        return longest.mapValues { HealthReport.Night(from: clock($0.start, calendar), to: clock($0.end, calendar)) }
    }

    static func dayKey(_ date: Date, _ calendar: Calendar) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }

    private static func clock(_ date: Date, _ calendar: Calendar) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour!, c.minute!)
    }
}
