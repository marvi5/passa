import ActivityKit
import Foundation

/// To, co widzi okienko na ekranie blokady: bieżąca seria i koniec przerwy.
struct RestAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var exercise: String
        var setNumber: Int
        var setCount: Int
        var goal: String
        /// Puste, gdy nie ma przerwy i czas na serię.
        var restStart: Date?
        var restEnd: Date?
        var finished: Bool
    }

    var workout: String
}
