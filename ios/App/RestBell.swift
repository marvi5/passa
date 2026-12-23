import AudioToolbox
import AVFoundation
import Foundation

/// Dzwonek na koniec przerwy. Gra jak muzyka, więc słychać go przy wyciszonym telefonie i razem ze Spotify.
/// W czasie treningu w tle leci cisza, dzięki której system nie usypia apki.
@MainActor
final class RestBell {
    static let shared = RestBell()

    private var silence: AVAudioPlayer?
    private var bell: AVAudioPlayer?
    private var waiting: Task<Void, Never>?
    private var end: Date?
    private var rung: Date?

    private init() {
        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
        ) { [weak self] note in
            // Po rozmowie telefonicznej wracamy do pilnowania przerwy.
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard raw == AVAudioSession.InterruptionType.ended.rawValue else { return }
            Task { @MainActor in self?.resume() }
        }
    }

    func follow(_ state: WorkoutState?) {
        let next = state?.restEnd
        // Ekran mógł zakończyć przerwę ułamek sekundy przed nami; dzwonek i tak ma zagrać.
        if let old = end, old != next, old.timeIntervalSinceNow < 0.3 { ring(old) }
        guard let state, state.ring, !state.sets.isEmpty else {
            stop()
            return
        }
        startSilence()
        guard next != end else { return }
        end = next
        waiting?.cancel()
        guard let next else { return }
        waiting = Task { [weak self] in
            try? await Task.sleep(for: .seconds(max(0, next.timeIntervalSinceNow)))
            guard !Task.isCancelled else { return }
            self?.ring(next)
            await Workout.restFinished()
        }
    }

    /// Próba dźwięku z ekranu testów.
    func preview() {
        activate()
        play()
    }

    private func ring(_ moment: Date) {
        guard rung != moment else { return }
        rung = moment
        play()
        Workout.cancelRestNotification()
        guard let next = Workout.state?.sets.first else { return }
        Task {
            try? await Workout.notify(
                id: "rest-now", title: "Koniec przerwy",
                body: "\(next.exercise), seria \(next.number) z \(next.count): \(next.goal)", after: 0.5, sound: nil
            )
        }
    }

    private func play() {
        if bell == nil, let url = Bundle.main.url(forResource: "dzwonek", withExtension: "wav") {
            bell = try? AVAudioPlayer(contentsOf: url)
        }
        bell?.currentTime = 0
        bell?.play()
        AudioServicesPlaySystemSound(kSystemSoundID_Vibrate)
    }

    private func activate() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, options: [.mixWithOthers])
        try? session.setActive(true)
    }

    private func startSilence() {
        guard silence?.isPlaying != true else { return }
        activate()
        if silence == nil { silence = try? AVAudioPlayer(data: Self.silentFile()) }
        silence?.numberOfLoops = -1
        silence?.play()
    }

    private func resume() {
        guard let state = Workout.state, state.ring, !state.sets.isEmpty else { return }
        startSilence()
    }

    private func stop() {
        waiting?.cancel()
        waiting = nil
        end = nil
        silence?.stop()
    }

    /// Plik WAV z 5 sekundami ciszy.
    nonisolated static func silentFile() -> Data {
        let rate: UInt32 = 8000
        let bytes = rate * 2 * 5
        var data = Data()
        func add(_ text: String) { data.append(contentsOf: text.utf8) }
        func add32(_ value: UInt32) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        func add16(_ value: UInt16) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        add("RIFF"); add32(36 + bytes); add("WAVE")
        add("fmt "); add32(16); add16(1); add16(1); add32(rate); add32(rate * 2); add16(2); add16(16)
        add("data"); add32(bytes)
        data.append(Data(count: Int(bytes)))
        return data
    }
}
