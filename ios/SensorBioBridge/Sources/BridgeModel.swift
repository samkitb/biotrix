import Foundation
import Combine
import SwiftUI
import SensorBioSDK

/// Owns the Sensor Bio SDK session, pairing, live streaming and forwarding to the backend.
@MainActor
final class BridgeModel: ObservableObject {
    // Settings (persisted)
    @Published var backendURL: String { didSet { UserDefaults.standard.set(backendURL, forKey: "backendURL") } }
    @Published var bridgeSecret: String { didSet { UserDefaults.standard.set(bridgeSecret, forKey: "bridgeSecret") } }
    @Published var userId: String { didSet { UserDefaults.standard.set(userId, forKey: "userId") } }

    // Live state
    @Published var backendOK: Bool?
    @Published var signedIn = false
    @Published var pairingText = "Not paired"
    @Published var discovered: [SB_DiscoveredDevice] = []
    @Published var connected = false
    @Published var streaming = false
    @Published var wsState = "disconnected"
    @Published var samplesPerSecond: Double = 0
    @Published var samplesSent = 0
    @Published var lastHR: Int?
    @Published var lastSNR: Float?
    @Published var timestampMode = "—"
    @Published var log: [String] = []

    private var bag = Set<AnyCancellable>()
    private var streamBag = Set<AnyCancellable>()
    private var pending: [[Double]] = []
    private var rateWindow: [Date] = []
    private let socket = IngestSocket()
    private var flushTimer: Timer?
    private var recordingTask: Task<Void, Never>?

    init() {
        let d = UserDefaults.standard
        backendURL = d.string(forKey: "backendURL") ?? "http://192.168.1.10:8000"
        bridgeSecret = d.string(forKey: "bridgeSecret") ?? ""
        userId = d.string(forKey: "userId") ?? "wave-participant-01"

        socket.onState = { [weak self] s in Task { @MainActor in self?.wsState = s } }

        sensorBio.$connected
            .receive(on: DispatchQueue.main)
            .sink { [weak self] c in self?.connected = c }
            .store(in: &bag)

        sensorBio.$pairingState
            .receive(on: DispatchQueue.main)
            .sink { [weak self] state in self?.render(pairing: state) }
            .store(in: &bag)
    }

    var client: BackendClient { BackendClient(baseURL: backendURL, bridgeSecret: bridgeSecret) }

    func note(_ s: String) {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
        log.insert("\(f.string(from: Date()))  \(s)", at: 0)
        if log.count > 60 { log.removeLast(log.count - 60) }
    }

    // MARK: Backend

    func testBackend() async {
        do { backendOK = try await client.health(); note("Backend reachable") }
        catch { backendOK = false; note("Backend unreachable: \(error.localizedDescription)") }
    }

    // MARK: Account (single-use token minted by our backend, then registerUser)

    func signIn() async {
        do {
            let minted = try await client.mintToken()
            SB_SDK.sdkCredentials = SB_SDKCredentials(organizationId: minted.organization_id,
                                                      sdkToken: minted.sdk_token)
            let outcome = try await sensorBio.registerUser(userId: userId)
            switch outcome {
            case .success:
                signedIn = true
                note("Signed in as \(userId)")
            case .failure(let code):
                signedIn = false
                note("registerUser failed: \(code)")
            @unknown default:
                note("registerUser: unexpected outcome")
            }
        } catch {
            note("Sign-in error: \(error.localizedDescription)")
        }
    }

    // MARK: Pairing

    func beginPairing() {
        discovered = []
        sensorBio.beginPairing()
        note("Scanning for bands… keep the band close")
    }

    func select(_ device: SB_DiscoveredDevice) {
        sensorBio.selectDevice(device.id)
    }

    func endPairing() { sensorBio.endPairing() }

    private func render(pairing state: SB_PairingState?) {
        switch state {
        case .none:
            pairingText = sensorBio.pairedDevice != nil ? "Paired" : "Not paired"
        case .some(.scanning(let devices)):
            discovered = devices
            pairingText = "Scanning… \(devices.count) found"
        case .some(.connecting):
            pairingText = "Connecting…"
        case .some(.awaitingConfirmation):
            pairingText = "Press the button on the band to confirm"
        case .some(.paired):
            pairingText = "Paired ✓"
            note("Band paired")
        case .some(.failed(let reason)):
            pairingText = "Pairing failed: \(reason)"
            note("Pairing failed: \(reason)")
        @unknown default:
            pairingText = "Pairing: \(String(describing: state))"
        }
    }

    // MARK: Streaming

    func startStreaming() async {
        guard !streaming else { return }
        do {
            socket.connect(try client.ingestURL())
        } catch {
            note("Bad backend URL: \(error.localizedDescription)"); return
        }
        streaming = true
        samplesSent = 0
        pending.removeAll()

        sensorBio.ppg
            .receive(on: DispatchQueue.main)
            .sink { [weak self] sample in self?.onPPG(ts: sample.0, value: sample.1) }
            .store(in: &streamBag)
        sensorBio.hr
            .receive(on: DispatchQueue.main)
            .sink { [weak self] s in self?.lastHR = s.1 }
            .store(in: &streamBag)
        sensorBio.snr
            .receive(on: DispatchQueue.main)
            .sink { [weak self] s in self?.lastSNR = s.1 }
            .store(in: &streamBag)

        flushTimer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.flush() }
        }

        // The band only streams raw PPG during an SDK-orchestrated recording.
        // recordActivity is open-ended; we cancel it (no submission) when the user stops.
        recordingTask = Task { @MainActor [weak self] in
            do {
                try await sensorBio.recordActivity(activityName: "Wearer Integrity Stream", minDuration: 0)
            } catch is CancellationError {
            } catch {
                self?.note("Recording ended: \(error.localizedDescription)")
            }
        }
        note("Streaming started")
    }

    func stopStreaming() {
        guard streaming else { return }
        sensorBio.cancelCurrentRecording()
        recordingTask?.cancel()
        recordingTask = nil
        flushTimer?.invalidate(); flushTimer = nil
        flush()
        streamBag.removeAll()
        socket.disconnect()
        streaming = false
        note("Streaming stopped")
    }

    /// The SDK's ppg publisher yields (timestamp, value). We normalise the timestamp to epoch
    /// milliseconds; if it is not a plausible epoch time we fall back to the phone clock.
    private func onPPG(ts: Int64, value: Float) {
        let now = Date()
        let tsMs: Double
        let t = Double(ts)
        if t > 1.6e15 { tsMs = t / 1000; timestampMode = "device µs" }
        else if t > 1.6e12 { tsMs = t; timestampMode = "device ms" }
        else if t > 1.6e9 && t < 1e11 { tsMs = t * 1000; timestampMode = "device s" }
        else { tsMs = now.timeIntervalSince1970 * 1000; timestampMode = "phone clock (device ts=\(ts))" }
        pending.append([tsMs, Double(value)])
        rateWindow.append(now)
        let cutoff = now.addingTimeInterval(-2)
        while let first = rateWindow.first, first < cutoff { rateWindow.removeFirst() }
        samplesPerSecond = Double(rateWindow.count) / 2.0
    }

    private func flush() {
        guard !pending.isEmpty else { return }
        var packet: [String: Any] = [
            "type": "ppg",
            "device_id": deviceID,
            "samples": pending,
        ]
        if let s = lastSNR { packet["snr_db"] = Double(s) }
        if let h = lastHR { packet["hr_bpm"] = h }
        socket.send(json: packet)
        samplesSent += pending.count
        pending.removeAll(keepingCapacity: true)
    }

    private var deviceID: String {
        if let mac = sensorBio.pairedDevice?.macAddress, !mac.isEmpty { return "SB-\(mac)" }
        return "SB-BAND"
    }
}
