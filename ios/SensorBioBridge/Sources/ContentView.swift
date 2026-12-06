import SwiftUI
import SensorBioSDK

struct ContentView: View {
    @EnvironmentObject var model: BridgeModel

    var body: some View {
        NavigationStack {
            Form {
                Section("1 · Backend (your laptop on the same Wi-Fi)") {
                    TextField("http://192.168.x.x:8000", text: $model.backendURL)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Bridge secret (backend/.secrets/bridge_secret)", text: $model.bridgeSecret)
                    HStack {
                        Button("Test connection") { Task { await model.testBackend() } }
                        Spacer()
                        statusDot(model.backendOK)
                    }
                }
                Section("2 · Sensor Bio account") {
                    TextField("User id", text: $model.userId)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    HStack {
                        Button(model.signedIn ? "Signed in" : "Sign in via SDK token") { Task { await model.signIn() } }
                        Spacer()
                        statusDot(model.signedIn)
                    }
                }
                Section("3 · Band") {
                    Text(model.pairingText).font(.callout.monospaced())
                    // Two buttons in one Form row: without .borderless, a tap fires BOTH actions
                    // (begin + end pairing at once), so pairing never starts.
                    HStack {
                        Button("Pair band") { model.beginPairing() }
                            .buttonStyle(.borderless)
                        Spacer()
                        Button("Done") { model.endPairing() }
                            .buttonStyle(.borderless)
                    }
                    ForEach(model.discovered, id: \.id) { d in
                        Button { model.select(d) } label: {
                            Text(d.name).font(.callout.monospaced())
                        }
                    }
                    LabeledContent("BLE connected", value: model.connected ? "yes" : "no")
                }
                Section("4 · Stream to dashboard") {
                    Button(model.streaming ? "Stop streaming" : "Start streaming") {
                        if model.streaming { model.stopStreaming() } else { Task { await model.startStreaming() } }
                    }
                    .tint(model.streaming ? .red : .cyan)
                    LabeledContent("Socket", value: model.wsState)
                    LabeledContent("PPG samples/s", value: String(format: "%.1f", model.samplesPerSecond))
                    LabeledContent("Samples sent", value: "\(model.samplesSent)")
                    LabeledContent("HR", value: model.lastHR.map { "\($0) bpm" } ?? "—")
                    LabeledContent("SNR", value: model.lastSNR.map { String(format: "%.1f dB", $0) } ?? "—")
                    LabeledContent("Timestamps", value: model.timestampMode)
                }
                Section("Log") {
                    ForEach(Array(model.log.enumerated()), id: \.offset) { _, line in
                        Text(line).font(.caption.monospaced()).foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("WaveBridge")
        }
    }

    @ViewBuilder private func statusDot(_ ok: Bool?) -> some View {
        Circle().fill(ok == nil ? Color.gray : (ok! ? Color.cyan : Color.red)).frame(width: 10, height: 10)
    }
}
