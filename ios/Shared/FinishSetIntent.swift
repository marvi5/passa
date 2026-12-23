import AppIntents

/// Przycisk „Zrobione” w okienku. LiveActivityIntent uruchamia się w tle, bez otwierania apki.
struct FinishSetIntent: LiveActivityIntent {
    static let title: LocalizedStringResource = "Seria zrobiona"
    static let isDiscoverable = false

    func perform() async throws -> some IntentResult {
        await Workout.completeSet()
        return .result()
    }
}
