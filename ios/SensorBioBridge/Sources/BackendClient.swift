import Foundation

/// Talks to our FastAPI backend (never to Sensor Bio directly with a long-lived key).
struct BackendClient {
    let baseURL: String
    let bridgeSecret: String

    struct MintedToken: Decodable {
        let sdk_token: String
        let organization_id: String
        let expires_in_seconds: Int?
    }

    enum BackendError: LocalizedError {
        case badURL, http(Int, String)
        var errorDescription: String? {
            switch self {
            case .badURL: return "Backend URL is invalid"
            case .http(let code, let body): return "Backend HTTP \(code): \(body.prefix(160))"
            }
        }
    }

    private func url(_ path: String) throws -> URL {
        let trimmed = baseURL.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let u = URL(string: trimmed + path) else { throw BackendError.badURL }
        return u
    }

    func health() async throws -> Bool {
        let (data, resp) = try await URLSession.shared.data(from: try url("/api/health"))
        guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else {
            throw BackendError.http((resp as? HTTPURLResponse)?.statusCode ?? -1, String(decoding: data, as: UTF8.self))
        }
        return true
    }

    /// Our backend exchanges the org SDK key for a single-use sdk_token (POST /api/sdk/token).
    func mintToken() async throws -> MintedToken {
        var req = URLRequest(url: try url("/api/sdk/token"))
        req.httpMethod = "POST"
        req.setValue(bridgeSecret, forHTTPHeaderField: "X-Bridge-Secret")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data("{}".utf8)
        let (data, resp) = try await URLSession.shared.data(for: req)
        let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
        guard code == 200 else { throw BackendError.http(code, String(decoding: data, as: UTF8.self)) }
        return try JSONDecoder().decode(MintedToken.self, from: data)
    }

    /// ws://host:port/ws/ingest?secret=…
    func ingestURL() throws -> URL {
        let base = try url("")
        var comps = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        comps.scheme = (comps.scheme == "https") ? "wss" : "ws"
        comps.path = "/ws/ingest"
        comps.queryItems = [URLQueryItem(name: "secret", value: bridgeSecret)]
        guard let u = comps.url else { throw BackendError.badURL }
        return u
    }
}
