import SwiftUI
import UserNotifications

@main
struct PassaApp: App {
    private let notifications = ForegroundNotifications()

    init() {
        UNUserNotificationCenter.current().delegate = notifications
    }

    var body: some Scene {
        WindowGroup {
            StartView()
        }
    }
}

/// Bez tego system nie pokazuje powiadomień, gdy apka jest akurat otwarta.
final class ForegroundNotifications: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }
}
