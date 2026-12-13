// Bildschirmschoner-Hülle: zeigt index.html (three.js) in einer WKWebView.
// Welche Szene, steht im Info.plist (SaverScene); die Optionen in den ScreenSaverDefaults.
import ScreenSaver
import WebKit

final class Saver: ScreenSaverView, WKScriptMessageHandler {
    private let bundle = Bundle(for: Saver.self)
    private var web: WKWebView?
    private var sheet: NSWindow?
    private var scene: String { bundle.object(forInfoDictionaryKey: "SaverScene") as? String ?? "pipes" }
    private var defaults: UserDefaults { ScreenSaverDefaults(forModuleWithName: bundle.bundleIdentifier!)! }

    override init?(frame: NSRect, isPreview: Bool) {
        super.init(frame: frame, isPreview: isPreview)
        let w = makeWeb(config: false)
        w.frame = bounds
        w.autoresizingMask = [.width, .height]
        addSubview(w)
        web = w
        // shortcut: legacyScreenSaver läuft seit macOS 14 nach dem Ende weiter, darum beenden (wie WebViewScreenSaver)
        if !isPreview {
            DistributedNotificationCenter.default().addObserver(forName: .init("com.apple.screensaver.willstop"), object: nil, queue: .main) { _ in exit(0) }
        }
    }
    required init?(coder: NSCoder) { nil }

    private func makeWeb(config: Bool) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        // Texturen per file:// in WebGL laden (sonst gelten sie als fremde Herkunft)
        cfg.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")
        if config { cfg.userContentController.add(self, name: "save") }
        let w = WKWebView(frame: .zero, configuration: cfg)
        let file = bundle.url(forResource: "index", withExtension: "html")!
        var url = URLComponents(url: file, resolvingAgainstBaseURL: false)!
        url.fragment = "scene=\(scene)&\(defaults.string(forKey: "opts") ?? "")" + (config ? "&config=1" : "")
        w.loadFileURL(url.url!, allowingReadAccessTo: file.deletingLastPathComponent())
        return w
    }

    override var hasConfigureSheet: Bool { scene == "aquarium" || scene == "aviary" }

    override var configureSheet: NSWindow? {
        let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 360, height: 420), styleMask: [.titled], backing: .buffered, defer: false)
        win.contentView = makeWeb(config: true)
        sheet = win
        return win
    }

    // "Speichern" schickt "species=...&count=..", "Abbrechen" null.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        if let opts = m.body as? String {
            defaults.set(opts, forKey: "opts")
            defaults.synchronize()
            web?.removeFromSuperview()
            let w = makeWeb(config: false)
            w.frame = bounds
            w.autoresizingMask = [.width, .height]
            addSubview(w)
            web = w
        }
        c.removeScriptMessageHandler(forName: "save")
        if let s = sheet { if let p = s.sheetParent { p.endSheet(s) } else { s.close() } }
        sheet = nil
    }
}
