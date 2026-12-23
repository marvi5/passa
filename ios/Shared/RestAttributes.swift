import ActivityKit
import Foundation

/// To, co widzi okienko na ekranie blokady: następna seria i koniec przerwy.
struct RestAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var exercise: String
        var setNumber: Int
        var setCount: Int
        var goal: String
        var restStart: Date
        var restEnd: Date
    }

    var workout: String
}
