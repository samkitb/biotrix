import Foundation

/// Minimal auto-reconnecting WebSocket that forwards JSON packets to /ws/ingest.
final class IngestSocket: NSObject, @unchecked Sendable {
    private var task: URLSessionWebSocketTask?
    private var url: URL?
    private let session = URLSession(configuration: .default)
    private var shouldRun = false
    var onState: (@Sendable (String) -> Void)?

    func connect(_ url: URL) {
        self.url = url
        shouldRun = true
        open()
    }

    func disconnect() {
        shouldRun = false
        task?.cancel(with: .normalClosure, reason: nil)
        task = nil
        onState?("disconnected")
    }

    private func open() {
        guard shouldRun, let url else { return }
        let t = session.webSocketTask(with: url)
        task = t
        t.resume()
        onState?("connecting")
        listen(t)
        // Probe: a ping confirms the socket is actually up.
        t.sendPing { [weak self] err in
            self?.onState?(err == nil ? "connected" : "error: \(err!.localizedDescription)")
            if err != nil { self?.scheduleReconnect() }
        }
    }

    private func listen(_ t: URLSessionWebSocketTask) {
        t.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .success: self.listen(t)            // backend never sends; keep the read loop alive
            case .failure:
                if self.task === t { self.scheduleReconnect() }
            }
        }
    }

    private func scheduleReconnect() {
        guard shouldRun else { return }
        onState?("reconnecting")
        DispatchQueue.global().asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.open() }
    }

    func send(json: [String: Any]) {
        guard let task, let data = try? JSONSerialization.data(withJSONObject: json),
              let text = String(data: data, encoding: .utf8) else { return }
        task.send(.string(text)) { _ in }
    }
}
