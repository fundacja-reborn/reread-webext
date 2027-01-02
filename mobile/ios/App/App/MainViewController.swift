import Capacitor
import UIKit
import WebKit

/// The app's web view, with the two plugins that live in this app and not in a package.
class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RereadHttpPlugin())
        bridge?.registerPluginInstance(RereadPagesPlugin())
        // For the trial's table: the web view itself names an old system on purpose.
        let device = UIDevice.current
        let system = "\(device.systemName) \(device.systemVersion), WebKit \(Bundle(for: WKWebView.self).infoDictionary?["CFBundleVersion"] ?? "?")"
        bridge?.webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: "window.rereadSystem = '\(system)'", injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
    }
}

/// Keeps the web view clear of the clock and of the bottom edge: the extension's pages were written
/// for a browser, which does that for them.
class FrameViewController: UIViewController {
    private let main = MainViewController()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        addChild(main)
        main.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(main.view)
        let free = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            main.view.topAnchor.constraint(equalTo: free.topAnchor),
            main.view.bottomAnchor.constraint(equalTo: free.bottomAnchor),
            main.view.leadingAnchor.constraint(equalTo: free.leadingAnchor),
            main.view.trailingAnchor.constraint(equalTo: free.trailingAnchor)
        ])
        main.didMove(toParent: self)
    }
}
