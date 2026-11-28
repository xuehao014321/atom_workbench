import AppIntents
import WidgetKit

/// iOS 17+ 原生桌面小组件交互意图：在桌面原地勾选日程完成，绝不跳转 App 或快捷指令
struct ToggleTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "切换日程完成状态"
    static var description = IntentDescription("在桌面小组件直接完成或恢复日常集日程")

    @Parameter(title: "任务 ID")
    var taskId: String

    init() {}

    init(taskId: String) {
        self.taskId = taskId
    }

    func perform() async throws -> some IntentResult {
        let cmd = "toggle_task:\(taskId)"
        WidgetAPI.applyOptimisticAction(cmd)
        let ok = await WidgetAPI.performAction(cmd)
        if ok { _ = await WidgetAPI.fetchSnapshot() }
        return .result()
    }
}

/// iOS 17+ 原生桌面小组件交互意图：在桌面原地喝水 +1 / +250ml
struct AddWaterIntent: AppIntent {
    static var title: LocalizedStringResource = "喝水打卡"
    static var description = IntentDescription("在桌面小组件直接记录一杯喝水")

    @Parameter(title: "习惯 ID")
    var habitId: String

    init() {}

    init(habitId: String) {
        self.habitId = habitId
    }

    func perform() async throws -> some IntentResult {
        let cmd = "add_water:\(habitId)"
        WidgetAPI.applyOptimisticAction(cmd)
        let ok = await WidgetAPI.performAction(cmd)
        if ok { _ = await WidgetAPI.fetchSnapshot() }
        return .result()
    }
}

/// iOS 17+ 原生桌面小组件交互意图：在桌面原地完成/计数习惯打卡
struct ToggleHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "习惯打卡"
    static var description = IntentDescription("在桌面小组件直接完成日常集习惯")

    @Parameter(title: "习惯 ID")
    var habitId: String

    init() {}

    init(habitId: String) {
        self.habitId = habitId
    }

    func perform() async throws -> some IntentResult {
        let cmd = "toggle_habit:\(habitId)"
        WidgetAPI.applyOptimisticAction(cmd)
        let ok = await WidgetAPI.performAction(cmd)
        if ok { _ = await WidgetAPI.fetchSnapshot() }
        return .result()
    }
}
