import Foundation
import UserNotifications

/// Przypomnienia, które Passa układa z nawyków i planów. Każda nowa lista zastępuje poprzednią.
struct Reminder: Decodable, Equatable {
    let id: String
    let title: String
    let body: String
    /// Milisekundy od 1970 roku, tak jak w JavaScripcie.
    let at: Double
}

enum Reminders {
    private static let prefix = "nudge-"

    static func replace(with list: [Reminder]) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        guard !list.isEmpty, (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
        for item in upcoming(list, now: Date()) {
            try? await Workout.notify(id: item.id, title: item.title, body: item.body, after: item.at / 1000 - Date().timeIntervalSince1970)
        }
    }

    /// System trzyma najwyżej 64 zaplanowane powiadomienia; zostawiamy miejsce na przerwy.
    static func upcoming(_ list: [Reminder], now: Date) -> [Reminder] {
        Array(list.filter { $0.id.hasPrefix(prefix) && $0.at / 1000 > now.timeIntervalSince1970 + 1 }.sorted { $0.at < $1.at }.prefix(40))
    }
}
