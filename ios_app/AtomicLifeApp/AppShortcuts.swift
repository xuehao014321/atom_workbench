import AppIntents
import WidgetKit

struct SyncLiveActivityIntent: AppIntent {
    static var title: LocalizedStringResource = "刷新日常集灵动岛"
    static var description = IntentDescription("从后端拉取最新取餐、快递、行程与排队进度并同步到灵动岛与锁屏")
    static var openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult {
        _ = await LiveActivityManager.syncFromServer(
            startIfMissing: true,
            allowCompanionFallback: LiveActivityManager.isCompanionEnabled
        )
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct StartAstroCompanionIntent: AppIntent {
    static var title: LocalizedStringResource = "唤醒阿童木灵动岛"
    static var description = IntentDescription("让阿童木挂在灵动岛陪跑待命（无紧急卡片时展示待办与步数）")
    static var openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult {
        _ = await LiveActivityManager.startCompanionMode()
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct AtomicLifeShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: SyncLiveActivityIntent(),
            phrases: [
                "同步\(.applicationName)灵动岛",
                "刷新\(.applicationName)实况",
                "更新\(.applicationName)岛上卡片"
            ],
            shortTitle: "同步灵动岛",
            systemImageName: "sparkles"
        )
        AppShortcut(
            intent: StartAstroCompanionIntent(),
            phrases: [
                "唤醒\(.applicationName)阿童木",
                "开启\(.applicationName)岛载"
            ],
            shortTitle: "阿童木上岛",
            systemImageName: "face.smiling"
        )
    }
}
