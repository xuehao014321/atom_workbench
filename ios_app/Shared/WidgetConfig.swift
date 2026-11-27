import Foundation

/// 日常集 (ATOMIC LIFE) 原生 iOS 客户端 & WidgetKit 共享配置
/// 注意：无需付费 App Groups，100% 兼容免费个人 Apple ID + SideStore / AltStore 侧载
enum WidgetConfig {
    /// 你的日常集公网服务器地址
    static let serverURL = "https://your-atom-server.example.com"

    /// 你的服务端 FINANCE_INGEST_TOKEN（在 Xcode 编译前替换成你的真实 Token）
    static let ingestToken = "请填入你的FINANCE_INGEST_TOKEN"

    /// 小组件外观："auto" 跟随系统深浅色 | "light" 始终温润陶瓷白 | "dark" 始终深空黑
    static let themePreference = "auto"

    /// 主 App 自定义协议（小组件点击顶部/底部直接拉起本地独立 App，不走 Safari）
    static let appURLScheme = "atomlife://open"

    static var isTokenConfigured: Bool {
        let trimmed = ingestToken.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.count >= 12 && !trimmed.contains("请填入")
    }
}
