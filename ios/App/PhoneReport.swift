import AppIntents
import CoreMotion
import Foundation

/// Kroki i sen dla Passy. Bez Apple Zdrowie, bo na darmowym koncie nie da się dostać do niego zgody:
/// kroki liczy czujnik ruchu iPhone'a, a sen zapisują Skróty.
struct PhoneReport: Encodable, Equatable {
    var steps: [String: Int] = [:]
    var sleep: [String: SleepLog.Night] = [:]

    static func read() async throws -> PhoneReport {
        PhoneReport(steps: try await StepCounter.read(), sleep: SleepLog.load().nights)
    }

    static func dayKey(_ date: Date, _ calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }
}

// MARK: Kroki

enum StepError: LocalizedError {
    case unavailable, denied

    var errorDescription: String? {
        switch self {
        case .unavailable: return "Ten telefon nie liczy kroków."
        case .denied: return "Brak zgody na ruch. Włącz ją: Ustawienia → Passa → Ruch i fitness."
        }
    }
}

enum StepCounter {
    /// Telefon pamięta kroki z ostatnich 7 dni.
    static func read(days: Int = 7, now: Date = Date()) async throws -> [String: Int] {
        guard CMPedometer.isStepCountingAvailable() else { throw StepError.unavailable }
        let pedometer = CMPedometer()
        var out: [String: Int] = [:]
        for day in ranges(days: days, now: now, calendar: .current) {
            // Pierwsze pytanie pokazuje systemową prośbę o zgodę.
            let steps = try await count(pedometer, from: day.start, to: day.end)
            if steps > 0 { out[PhoneReport.dayKey(day.start)] = steps }
        }
        return out
    }

    static func ranges(days: Int, now: Date, calendar: Calendar) -> [DateInterval] {
        let today = calendar.startOfDay(for: now)
        return (0..<days).compactMap { back in
            guard let start = calendar.date(byAdding: .day, value: -back, to: today),
                  let next = calendar.date(byAdding: .day, value: 1, to: start) else { return nil }
            return DateInterval(start: start, end: max(start, min(next, now)))
        }
    }

    private static func count(_ pedometer: CMPedometer, from: Date, to: Date) async throws -> Int {
        try await withCheckedThrowingContinuation { done in
            pedometer.queryPedometerData(from: from, to: to) { data, error in
                if let data {
                    done.resume(returning: data.numberOfSteps.intValue)
                } else if CMPedometer.authorizationStatus() == .denied || CMPedometer.authorizationStatus() == .restricted {
                    done.resume(throwing: StepError.denied)
                } else {
                    done.resume(throwing: error ?? StepError.unavailable)
                }
            }
        }
    }
}

// MARK: Sen

/// Zaśnięcia i pobudki zapisane przez Skróty.
struct SleepLog: Codable, Equatable {
    struct Night: Codable, Equatable {
        let from: String
        let to: String
    }

    var bedAt: Date?
    var nights: [String: Night] = [:]

    mutating func bed(_ now: Date) {
        bedAt = now
    }

    /// Zwraca długość snu albo nil, gdy nie było zapisanego zaśnięcia.
    mutating func wake(_ now: Date, calendar: Calendar = .current) -> TimeInterval? {
        guard let start = bedAt else { return nil }
        bedAt = nil
        let length = now.timeIntervalSince(start)
        guard length >= 600, length <= 20 * 3600 else { return nil }
        nights[PhoneReport.dayKey(now, calendar)] = Night(from: Self.clock(start, calendar), to: Self.clock(now, calendar))
        for old in nights.keys.sorted(by: >).dropFirst(14) { nights[old] = nil }
        return length
    }

    private static func clock(_ date: Date, _ calendar: Calendar) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour!, c.minute!)
    }

    private static let key = "sleepLog"

    static func load() -> SleepLog {
        UserDefaults.standard.data(forKey: key).flatMap { try? JSONDecoder().decode(SleepLog.self, from: $0) } ?? SleepLog()
    }

    func save() {
        UserDefaults.standard.set(try? JSONEncoder().encode(self), forKey: Self.key)
    }
}

struct BedIntent: AppIntent {
    static let title: LocalizedStringResource = "Idę spać"
    static let description = IntentDescription("Zapisuje w Passie godzinę zaśnięcia.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        var log = SleepLog.load()
        log.bed(Date())
        log.save()
        return .result(dialog: "Dobranoc. Godzina zapisana.")
    }
}

struct WakeIntent: AppIntent {
    static let title: LocalizedStringResource = "Już nie śpię"
    static let description = IntentDescription("Zapisuje w Passie pobudkę i długość snu.")

    func perform() async throws -> some IntentResult & ProvidesDialog {
        var log = SleepLog.load()
        let length = log.wake(Date())
        log.save()
        guard let length else { return .result(dialog: "Nie mam zapisanego zaśnięcia.") }
        let minutes = Int(length / 60)
        return .result(dialog: "Sen: \(minutes / 60) h \(minutes % 60) min.")
    }
}

/// Dzięki temu obie czynności są od razu w aplikacji Skróty.
struct PassaShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: BedIntent(), phrases: ["Idę spać w \(.applicationName)"], shortTitle: "Idę spać", systemImageName: "moon.fill")
        AppShortcut(intent: WakeIntent(), phrases: ["Już nie śpię w \(.applicationName)"], shortTitle: "Już nie śpię", systemImageName: "sun.max.fill")
    }
}
