import SwiftUI
import WidgetKit
import UIKit
import ActivityKit
import UserNotifications

@main
struct AtomicLifeApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var reloadTrigger = UUID()

    var body: some Scene {
        WindowGroup {
            ContentView(reloadTrigger: $reloadTrigger)
                .task {
                    await TravelSync.refresh()
                }
                .onOpenURL { url in
                    handleIncomingURL(url)
                }
        }
        .onChange(of: scenePhase) { _, newPhase in
            if newPhase == .active {
                Task {
                    await TravelSync.refresh()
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
                await TravelSync.refresh()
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
                await TravelSync.refresh()
                WidgetCenter.shared.reloadAllTimelines()
            }
        }
    }
}


// The same fetch drives the current deck, future reservations and notification fallback.
// Only a successful, fresh response can remove a reservation after a cancellation or edit.
@MainActor
enum TravelSync {
    private static let prefix = "atomic.travel."
    private static var syncing = false
    private static var rerun = false

    static func refresh() async {
        if syncing { rerun = true; return }
        syncing = true
        defer { syncing = false }
        repeat {
            rerun = false
            let fresh = await WidgetAPI.fetchSnapshot(allowCached: false)
            if let snapshot = fresh ?? WidgetAPI.loadCachedSnapshot() {
                _ = await LiveActivityManager.syncFromSnapshot(
                    snapshot, startIfMissing: true,
                    allowCompanionFallback: LiveActivityManager.isCompanionEnabled
                )
                if fresh != nil { await reconcile(snapshot.liveDeck) }
                WidgetCenter.shared.reloadAllTimelines()
            }
        } while rerun
    }

    private static func reconcile(_ deck: [WidgetLiveDeckItem]) async {
        let now = Date()
        var groups: [Date: [WidgetLiveDeckItem]] = [:]
        for item in deck {
            guard let start = item.travelStart, start > now else { continue }
            groups[start, default: []].append(item)
        }
        let dates = Array(groups.keys.sorted().prefix(32))
        var reminders: [String: UNNotificationRequest] = [:]
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests().filter { $0.identifier.hasPrefix(prefix) }
        #if compiler(>=6.2)
        if #available(iOS 26.0, *) {
            let keys = Set(dates.prefix(2).map { key($0) })
            for activity in Activity<AtomicLiveActivityAttributes>.activities
                where activity.activityState == .pending && activity.attributes.sessionKey.hasPrefix(prefix) {
                if !keys.contains(activity.attributes.sessionKey) || !ActivityAuthorizationInfo().areActivitiesEnabled {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
        }
        #endif
        for (index, date) in dates.enumerated() {
            guard let items = groups[date], let first = items.first, date > Date() else { continue }
            let id = key(date)
            #if compiler(>=6.2)
            if #available(iOS 26.0, *), index < 2, ActivityAuthorizationInfo().areActivitiesEnabled,
               await reserve(items, date: date, id: id) { continue }
            #endif
            let text = UNMutableNotificationContent()
            text.title = "日常集 · 出行提醒"
            text.body = items.count > 1 ? "有多段行程即将出发，点按查看。" :
                (first.kind == "flight" ? "航班将在 24 小时后起飞，点按查看值机信息。" : "今天有列车行程，点按查看车次。")
            if first.kind == "train" { text.interruptionLevel = .passive }
            else { text.sound = .default }
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = TimeZone(secondsFromGMT: 0)!
            let parts = calendar.dateComponents([.timeZone, .year, .month, .day, .hour, .minute, .second], from: date)
            let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
            reminders[id] = UNNotificationRequest(identifier: id, content: text, trigger: trigger)
        }
        let obsolete = pending.map(\.identifier).filter { reminders[$0] == nil }
        if !obsolete.isEmpty { center.removePendingNotificationRequests(withIdentifiers: obsolete) }
        guard !reminders.isEmpty else { return }
        let settings = await center.notificationSettings()
        if settings.authorizationStatus == .notDetermined {
            guard UIApplication.shared.applicationState == .active,
                  (try? await center.requestAuthorization(options: [.alert, .sound])) == true else { return }
        } else if settings.authorizationStatus == .denied { return }
        for request in reminders.values {
            do { try await center.add(request) }
            catch { print("Travel reminder unavailable") }
        }
    }

    private static func key(_ date: Date) -> String {
        prefix + String(Int64(date.timeIntervalSince1970 * 1000))
    }

}

#if compiler(>=6.2)
extension TravelSync {
    @available(iOS 26.0, *)
    private static func reserve(_ items: [WidgetLiveDeckItem], date: Date, id: String) async -> Bool {
        let existing = Activity<AtomicLiveActivityAttributes>.activities.first {
            $0.activityState == .pending && $0.attributes.sessionKey == id
        }
        let slides = items.prefix(6).map { LiveDeckSlide.from($0) }
        let state = AtomicLiveActivityAttributes.ContentState(
            slides: slides, activeIndex: 0, updatedAtISO: ISO8601DateFormatter().string(from: date)
        ).trimmedToFitPayload()
        let content = ActivityContent(state: state, staleDate: date.addingTimeInterval(3600))
        if let existing {
            if existing.content.state != state { await existing.update(content) }
            return true
        }
        guard UIApplication.shared.applicationState == .active else { return false }
        do {
            _ = try Activity<AtomicLiveActivityAttributes>.request(
                attributes: AtomicLiveActivityAttributes(sessionKey: id), content: content,
                pushType: nil, style: .standard,
                alertConfiguration: AlertConfiguration(title: "日常集 · 出行提醒", body: "行程已显示，点按查看最新信息。", sound: .default),
                start: date
            )
            return true
        } catch {
            return false
        }
    }
}
#endif
