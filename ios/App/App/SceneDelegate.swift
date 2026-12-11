import UIKit
import Capacitor

/// The app's single window scene. Its window and root `OfflineGateViewController` are created by
/// UIKit from `Main.storyboard` (`UISceneStoryboardFile` in Info.plist).
///
/// Incoming custom-scheme URLs and Universal Links arrive here, both on a cold start (in the
/// connection options) and while running. They are captured for the offline gate, then forwarded
/// to Capacitor, which delivers them to the App plugin's `appUrlOpen` event.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        for context in connectionOptions.urlContexts {
            OfflinePendingLink.shared.capture(context.url)
        }
        for userActivity in connectionOptions.userActivities {
            captureUniversalLink(userActivity)
        }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        for context in URLContexts {
            OfflinePendingLink.shared.capture(context.url)
        }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        captureUniversalLink(userActivity)
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    private func captureUniversalLink(_ userActivity: NSUserActivity) {
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL {
            OfflinePendingLink.shared.capture(url)
        }
    }
}
