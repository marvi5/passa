import SwiftUI
import UserNotifications

@main
struct PassaApp: App {
    private let notifications = ForegroundNotifications()

    init() {
        UNUserNotificationCenter.current().delegate = notifications
        // Działa też, gdy apkę obudzi w tle przycisk z okienka.
        Workout.onChange = { state in
            RestBell.shared.follow(state)
            NotificationCenter.default.post(name: .workoutChanged, object: nil)
        }
    }

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

extension Notification.Name {
    static let workoutChanged = Notification.Name("workoutChanged")
}

/// Bez tego system nie pokazuje powiadomień, gdy apka jest akurat otwarta.
final class ForegroundNotifications: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        // Koniec przerwy widać już na ekranie treningu.
        completionHandler(notification.request.identifier.hasPrefix("rest") ? [] : [.banner, .sound])
    }
}
