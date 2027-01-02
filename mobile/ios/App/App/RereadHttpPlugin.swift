import Capacitor
import Foundation

/// Requests to other hosts, for `mobile/src/network.js`: a page of the app may ask only servers
/// that allow it, which a WebDAV server usually does not.
///
/// No cookies are kept and nothing is cached. The body of an answer goes into a file of the app's
/// cache, and the page reads it from there and gives the file back (`release`).
@objc(RereadHttpPlugin)
public class RereadHttpPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "RereadHttpPlugin"
    public let jsName = "RereadHttp"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "request", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "release", returnType: CAPPluginReturnPromise)
    ]

    private let lock = NSLock()
    private var running: [String: URLSessionTask] = [:]
    private let redirects = Redirects()
    private lazy var session: URLSession = {
        let settings = URLSessionConfiguration.ephemeral
        settings.httpCookieStorage = nil
        settings.httpShouldSetCookies = false
        settings.urlCache = nil
        settings.urlCredentialStorage = nil
        settings.timeoutIntervalForRequest = 120
        return URLSession(configuration: settings, delegate: redirects, delegateQueue: nil)
    }()
    private let answers = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("answers", isDirectory: true)

    override public func load() {
        let files = FileManager.default
        try? files.removeItem(at: answers)
        try? files.createDirectory(at: answers, withIntermediateDirectories: true)
    }

    @objc func request(_ call: CAPPluginCall) {
        guard let address = call.getString("url"), let url = URL(string: address) else {
            call.reject("Not a request")
            return
        }
        let id = call.getString("id") ?? ""
        var request = URLRequest(url: url)
        request.httpMethod = call.getString("method") ?? "GET"
        for (name, value) in call.getObject("headers") ?? [:] {
            if let value = value as? String { request.setValue(value, forHTTPHeaderField: name) }
        }
        if let body = call.getString("body") { request.httpBody = Data(base64Encoded: body) }

        let task = session.downloadTask(with: request) { [weak self] file, response, error in
            guard let self = self else { return }
            self.forget(id)
            guard let file = file, let response = response as? HTTPURLResponse else {
                call.reject((error as? URLError).map { "URLError \($0.code.rawValue)" } ?? "No answer")
                return
            }
            // The system deletes its own file as soon as this block is left.
            let kept = self.answers.appendingPathComponent(UUID().uuidString)
            do {
                try FileManager.default.moveItem(at: file, to: kept)
            } catch {
                call.reject("The answer could not be kept")
                return
            }
            var headers: [String: String] = [:]
            for (name, value) in response.allHeaderFields {
                if let name = name as? String, let value = value as? String { headers[name.lowercased()] = value }
            }
            call.resolve([
                "status": response.statusCode,
                "statusText": "",
                "url": response.url?.absoluteString ?? address,
                "headers": headers,
                "path": kept.absoluteString
            ])
        }
        // Read by `Redirects`, which is asked about a task and not about a request.
        task.taskDescription = call.getBool("follow") ?? true ? "follow" : "stay"
        lock.lock()
        running[id] = task
        lock.unlock()
        task.resume()
    }

    @objc func cancel(_ call: CAPPluginCall) {
        forget(call.getString("id") ?? "")?.cancel()
        call.resolve()
    }

    @objc func release(_ call: CAPPluginCall) {
        // Only what this plugin wrote: the path comes from a page.
        if let path = call.getString("path"), let file = URL(string: path),
           file.deletingLastPathComponent().standardizedFileURL.path == answers.standardizedFileURL.path {
            try? FileManager.default.removeItem(at: file)
        }
        call.resolve()
    }

    @discardableResult
    private func forget(_ id: String) -> URLSessionTask? {
        lock.lock()
        defer { lock.unlock() }
        return running.removeValue(forKey: id)
    }
}

private final class Redirects: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(task.taskDescription == "stay" ? nil : request)
    }
}
