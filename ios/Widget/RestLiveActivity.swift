import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@main
struct PassaWidgets: WidgetBundle {
    var body: some Widget {
        RestLiveActivity()
    }
}

struct RestLiveActivity: Widget {
    private static let green = Color(red: 0.18, green: 0.68, blue: 0.47)

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: RestAttributes.self) { context in
            LockScreenCard(state: context.state, restOver: context.isStale, green: Self.green)
                .activityBackgroundTint(Color(red: 0.08, green: 0.09, blue: 0.1))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    VStack(alignment: .leading) {
                        Text(context.state.exercise).font(.headline).lineLimit(1)
                        Text(setText(context.state)).font(.subheadline).foregroundStyle(.secondary)
                    }
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Countdown(state: context.state, restOver: context.isStale)
                        .font(.title2.bold())
                        .frame(maxWidth: 80)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    DoneButton(green: Self.green)
                }
            } compactLeading: {
                Image(systemName: "dumbbell.fill").foregroundStyle(Self.green)
            } compactTrailing: {
                Countdown(state: context.state, restOver: context.isStale)
                    .frame(maxWidth: 44)
            } minimal: {
                Image(systemName: "dumbbell.fill").foregroundStyle(Self.green)
            }
        }
    }
}

private func setText(_ state: RestAttributes.ContentState) -> String {
    "Seria \(state.setNumber) z \(state.setCount) · \(state.goal)"
}

private struct LockScreenCard: View {
    let state: RestAttributes.ContentState
    let restOver: Bool
    let green: Color

    var body: some View {
        VStack(spacing: 12) {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(restOver ? "Czas na serię" : "Przerwa, dalej")
                        .font(.subheadline)
                        .foregroundStyle(.white.opacity(0.65))
                    Text(state.exercise).font(.headline).lineLimit(1)
                    Text(setText(state)).font(.subheadline)
                }
                Spacer(minLength: 12)
                Countdown(state: state, restOver: restOver)
                    .font(.system(size: 40, weight: .bold, design: .rounded))
                    .frame(maxWidth: 120)
            }
            DoneButton(green: green)
        }
        .foregroundStyle(.white)
        .padding(16)
    }
}

private struct Countdown: View {
    let state: RestAttributes.ContentState
    let restOver: Bool

    var body: some View {
        Group {
            if restOver {
                Text("Już")
            } else {
                Text(timerInterval: state.restStart...state.restEnd, countsDown: true)
            }
        }
        .monospacedDigit()
        .multilineTextAlignment(.trailing)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    }
}

private struct DoneButton: View {
    let green: Color

    var body: some View {
        Button(intent: FinishSetIntent()) {
            Text("Zrobione")
                .font(.headline)
                .foregroundStyle(.black)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(green, in: Capsule())
        }
        .buttonStyle(.plain)
    }
}
