import UIKit
import Capacitor

/// The app's one screen: Capacitor's web view, which shows the web app.
///
/// SceneDelegate uses this class instead of Capacitor's own
/// CAPBridgeViewController, so it can:
/// - register plugins that live in this app rather than in an npm package
///   (Capacitor finds those by itself);
/// - turn on Safari's swipe from the left edge to go back (and from the right
///   edge to go forward). The web app keeps each screen as a step in the web
///   view's history (React Router), so the swipe goes back exactly like the
///   browser's Back button: to the search results, the notebook, and so on.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(WebAuthPlugin())
        bridge?.registerPluginInstance(SpeechAnswerPlugin())
        webView?.allowsBackForwardNavigationGestures = true
    }
}
