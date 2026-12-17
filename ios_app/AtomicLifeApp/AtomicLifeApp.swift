import SwiftUI
import WidgetKit
import UIKit

@main
struct AtomicLifeApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var reloadTrigger = UUID()

    var body: some Scene {
        WindowGroup {
            ContentView(reloadTrigger: $reloadTrigger)
                .task {
                    _ = await LiveActivityManager.syncFromServer(
                        startIfMissing: true,
                        allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                    )
                }
                .onOpenURL { url in
                    handleIncomingURL(url)
                }
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                Task {
                    _ = await LiveActivityManager.syncFromServer(
                        startIfMissing: true,
                        allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                    )
                    WidgetCenter.shared.reloadAllTimelines()
                }
            } else if newPhase == .background || newPhase == .inactive {
                // 划回桌面瞬间自动刷新原生桌面小组件，实现 App <-> 桌面零延迟联动
                WidgetCenter.shared.reloadAllTimelines()
            }
        }
    }

    private func handleIncomingURL(_ url: URL) {
        let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        let host = (components?.host ?? url.host ?? "").lowercased()
        let query = Dictionary(
            uniqueKeysWithValues: (components?.queryItems ?? []).compactMap { item in
                item.value.map { (item.name, $0) }
            }
        )

        switch host {
        case "live-open", "live-nav":
            let targetRaw = (query["url"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let copyCode = (query["code"] ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if targetRaw.hasPrefix("#小程序://") {
                UIPasteboard.general.string = targetRaw
                if let wxURL = URL(string: "weixin://") {
                    UIApplication.shared.open(wxURL, options: [:], completionHandler: nil)
                }
                return
            }
            if !copyCode.isEmpty {
                UIPasteboard.general.string = copyCode
            }
            if let targetURL = URL(string: targetRaw), !targetRaw.isEmpty {
                UIApplication.shared.open(targetURL, options: [:], completionHandler: nil)
                return
            }
            reloadTrigger = UUID()

        case "live-sync":
            Task {
                _ = await LiveActivityManager.syncFromServer(
                    startIfMissing: true,
                    allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                )
                WidgetCenter.shared.reloadAllTimelines()
            }

        case "live-pet":
            Task {
                _ = await LiveActivityManager.startCompanionMode()
                WidgetCenter.shared.reloadAllTimelines()
            }

        default:
            // 从桌面小组件点击「日常集 ↗」或底部栏拉起本地 App 时，刷新页面并同步小组件与灵动岛
            reloadTrigger = UUID()
            Task {
                _ = await LiveActivityManager.syncFromServer(
                    startIfMissing: true,
                    allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                )
                WidgetCenter.shared.reloadAllTimelines()
            }
        }
    }
}
