import SwiftUI
import WidgetKit

@main
struct AtomicLifeApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var reloadTrigger = UUID()

    var body: some Scene {
        WindowGroup {
            ContentView(reloadTrigger: $reloadTrigger)
                .onOpenURL { _ in
                    // 从桌面小组件点击「日常集 ↗」或底部栏拉起本地 App 时，刷新页面并同步小组件
                    reloadTrigger = UUID()
                    WidgetCenter.shared.reloadAllTimelines()
                }
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .background || newPhase == .inactive {
                // 划回桌面瞬间自动刷新原生桌面小组件，实现 App <-> 桌面零延迟联动
                WidgetCenter.shared.reloadAllTimelines()
            }
        }
    }
}
