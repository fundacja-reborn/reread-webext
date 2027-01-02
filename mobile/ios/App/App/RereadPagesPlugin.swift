import Capacitor
import UIKit
import WebKit

/// Opens a page of the web in a view of its own (`PageViewController`) and answers with what the
/// reader's script made of it when Save was pressed, or with null when the view was closed.
@objc(RereadPagesPlugin)
public class RereadPagesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RereadPagesPlugin"
    public let jsName = "RereadPages"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)
    ]

    @objc func open(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address), url.scheme == "https" else {
            call.reject("Not an address")
            return
        }
        DispatchQueue.main.async { [weak self] in
            let shown = PageViewController(
                url: url, script: call.getString("script") ?? "",
                save: call.getString("save") ?? "", close: call.getString("close") ?? ""
            ) { page in
                call.resolve(["page": page ?? NSNull()])
            }
            let frame = UINavigationController(rootViewController: shown)
            frame.modalPresentationStyle = .fullScreen
            self?.bridge?.viewController?.present(frame, animated: true)
        }
    }
}

/// A page of the web, shown to be saved. It is somebody else's page with its own scripts, so it
/// gets nothing of the app: this web view has no bridge, and its cookies and its storage are kept
/// apart from the app's.
final class PageViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    /// Always the same one, so that a site signed in to stays signed in to.
    private static let store = UUID(uuidString: "6C1B5B0E-6B0B-4B6E-9C55-3D8D0E1F7A21")!

    private let url: URL
    private let script: String
    private let done: (String?) -> Void
    private let web: WKWebView
    private let saveButton: UIBarButtonItem
    private var address: NSKeyValueObservation?

    init(url: URL, script: String, save: String, close: String, done: @escaping (String?) -> Void) {
        self.url = url
        self.script = script
        self.done = done
        let settings = WKWebViewConfiguration()
        settings.websiteDataStore = WKWebsiteDataStore(forIdentifier: Self.store)
        web = WKWebView(frame: .zero, configuration: settings)
        saveButton = UIBarButtonItem(title: save, style: .done, target: nil, action: nil)
        super.init(nibName: nil, bundle: nil)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        saveButton.target = self
        saveButton.action = #selector(keep)
        navigationItem.rightBarButtonItem = saveButton
        navigationItem.leftBarButtonItem = UIBarButtonItem(
            title: close, style: .plain, target: self, action: #selector(leave))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("Made in code only") }

    override func loadView() { view = web }

    override func viewDidLoad() {
        super.viewDidLoad()
        address = web.observe(\.url) { [weak self] web, _ in self?.title = web.url?.host }
        web.load(URLRequest(url: url))
    }

    /// A link that asks for a window of its own opens here: there is no other window.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if action.targetFrame == nil { webView.load(action.request) }
        return nil
    }

    @objc private func keep() {
        saveButton.isEnabled = false
        web.evaluateJavaScript(script) { [weak self] answer, _ in
            guard let page = answer as? String else {
                self?.saveButton.isEnabled = true
                return
            }
            self?.finish(page)
        }
    }

    @objc private func leave() { finish(nil) }

    private func finish(_ page: String?) {
        dismiss(animated: true) { [done] in done(page) }
    }
}
