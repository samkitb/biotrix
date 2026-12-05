import SwiftUI
import SensorBioSDK

@main
struct SensorBioBridgeApp: App {
    @StateObject private var model = BridgeModel()

    init() {
        SB_SDK.environment = .production
        sensorBio.hydrateSession()   // restore a prior SDK session from the keychain, if any
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(model)
                .preferredColorScheme(.dark)
        }
    }
}
