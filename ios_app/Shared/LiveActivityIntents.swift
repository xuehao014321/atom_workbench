import Foundation
import AppIntents
import WidgetKit

struct PrevLiveCardIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "上一张实时卡片"
    static var description = IntentDescription("在灵动岛垂直切换上一张实时卡片")

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.stepPage(delta: -1)
        return .result()
    }
}

struct NextLiveCardIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "下一张实时卡片"
    static var description = IntentDescription("在灵动岛垂直切换下一张实时卡片")

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.stepPage(delta: 1)
        return .result()
    }
}

struct CompleteLiveCardIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "标记实时卡片已完成"
    static var description = IntentDescription("在灵动岛或锁屏卡片一键核销/完成该事项")

    @Parameter(title: "卡片ID")
    var cardId: String

    init() {
        self.cardId = ""
    }

    init(cardId: String) {
        self.cardId = cardId
    }

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.completeCard(cardId: cardId)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct FocusParcelIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "查看单件快递详情"
    static var description = IntentDescription("从多件快递网格点击进入单件大码视图")

    @Parameter(title: "包裹ID")
    var parcelId: String

    init() {
        self.parcelId = ""
    }

    init(parcelId: String) {
        self.parcelId = parcelId
    }

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.focusParcel(id: parcelId)
        return .result()
    }
}

struct UnfocusParcelIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "返回全部快递"
    static var description = IntentDescription("从单件快递放大视图返回多件聚合网格")

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.focusParcel(id: nil)
        return .result()
    }
}

struct DismissCompanionIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "收起阿童木挂件"
    static var description = IntentDescription("暂时关闭阿童木灵动岛待机挂件")

    func perform() async throws -> some IntentResult {
        await LiveActivityManager.endAllActivities(disableCompanion: true)
        return .result()
    }
}
