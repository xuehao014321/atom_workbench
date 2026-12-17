import SwiftUI
import UIKit
import WebKit
import WidgetKit

struct ContentView: View {
    @Binding var reloadTrigger: UUID
    @State private var isLoading = true
    @State private var loadFailed = false

    var body: some View {
        ZStack {
            AtomicWebView(
                urlString: WidgetConfig.serverURL,
                reloadTrigger: reloadTrigger,
                isLoading: $isLoading,
                loadFailed: $loadFailed
            )
            .ignoresSafeArea(.container, edges: .bottom)

            if isLoading {
                VStack(spacing: 12) {
                    ProgressView()
                        .scaleEffect(1.1)
                    Text("正在打开日常集…")
                        .font(.system(.subheadline, design: .rounded, weight: .medium))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 22)
                .padding(.vertical, 16)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            }

            if loadFailed {
                VStack(spacing: 14) {
                    Text("☁️ 连接暂缓")
                        .font(.system(.headline, design: .rounded, weight: .bold))
                    Text("请检查网络连接后重试")
                        .font(.system(.subheadline, design: .rounded))
                        .foregroundStyle(.secondary)
                    Button("重新加载") {
                        loadFailed = false
                        isLoading = true
                        reloadTrigger = UUID()
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.95, green: 0.39, blue: 0.27))
                }
                .padding(24)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            }
        }
    }
}

struct AtomicWebView: UIViewRepresentable {
    let urlString: String
    let reloadTrigger: UUID
    @Binding var isLoading: Bool
    @Binding var loadFailed: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.defaultWebpagePreferences.allowsContentJavaScript = true

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.bounces = true
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground

        // 支持原生下拉刷新，刷新时同步触发桌面小组件更新
        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.handleRefresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        if let url = URL(string: urlString) {
            webView.load(URLRequest(url: url))
        }
        context.coordinator.lastReloadTrigger = reloadTrigger
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        if context.coordinator.lastReloadTrigger != reloadTrigger {
            context.coordinator.lastReloadTrigger = reloadTrigger
            if webView.url != nil {
                webView.reload()
            } else if let url = URL(string: urlString) {
                webView.load(URLRequest(url: url))
            }
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        var parent: AtomicWebView
        var lastReloadTrigger: UUID = UUID()

        init(_ parent: AtomicWebView) {
            self.parent = parent
        }

        @objc func handleRefresh(_ sender: UIRefreshControl) {
            WidgetCenter.shared.reloadAllTimelines()
            Task {
                _ = await LiveActivityManager.syncFromServer(
                    startIfMissing: true,
                    allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                )
            }
            if let scrollView = sender.superview as? UIScrollView,
               let webView = scrollView.superview as? WKWebView {
                webView.reload()
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
                sender.endRefreshing()
            }
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url,
                  let scheme = url.scheme?.lowercased(),
                  scheme != "http" && scheme != "https" && scheme != "about" && scheme != "data" && scheme != "blob" else {
                decisionHandler(.allow)
                return
            }
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            parent.isLoading = false
            parent.loadFailed = false
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            parent.isLoading = false
            if (error as NSError).code != NSURLErrorCancelled {
                parent.loadFailed = true
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            parent.isLoading = false
            if (error as NSError).code != NSURLErrorCancelled {
                parent.loadFailed = true
            }
        }
    }
}
