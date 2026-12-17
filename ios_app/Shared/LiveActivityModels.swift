import Foundation
import ActivityKit

struct LiveParcelSubItem: Codable, Hashable, Identifiable, Sendable {
    let id: String
    let title: String
    let primaryCode: String
    let badgeText: String
    let stationLabel: String
    let deepLink: String
}

struct LiveDeckSlide: Codable, Hashable, Identifiable, Sendable {
    let id: String
    let representativeId: String
    let kind: String
    let isBundle: Bool
    let count: Int
    let title: String
    let subtitle: String
    let primaryCode: String
    let badgeText: String
    let stateLabel: String
    let urgent: Bool
    let countdownTargetISO: String
    let deepLink: String
    let deepLinkLabel: String
    let navLink: String
    let navLabel: String
    let routeFrom: String
    let routeTo: String
    let departTimeText: String
    let arriveTimeText: String
    let metric1Label: String
    let metric1Value: String
    let metric2Label: String
    let metric2Value: String
    let metric3Label: String
    let metric3Value: String
    let bundleItems: [LiveParcelSubItem]

    var countdownDate: Date? {
        AtomicDateParser.parseISO(countdownTargetISO)
    }

    var hasFutureCountdown: Bool {
        guard let target = countdownDate else { return false }
        return target.timeIntervalSinceNow > 5 && target.timeIntervalSinceNow < 72 * 3600
    }

    var isMiniProgramLink: Bool {
        deepLink.hasPrefix("#小程序://") || deepLink.hasPrefix("weixin://")
    }

    var openAppURL: URL? {
        guard !deepLink.isEmpty else { return nil }
        var components = URLComponents()
        components.scheme = "atomlife"
        components.host = "live-open"
        var items = [URLQueryItem(name: "url", value: deepLink)]
        if !primaryCode.isEmpty {
            items.append(URLQueryItem(name: "code", value: primaryCode))
        }
        if !deepLinkLabel.isEmpty {
            items.append(URLQueryItem(name: "label", value: deepLinkLabel))
        }
        components.queryItems = items
        return components.url
    }

    var navAppURL: URL? {
        guard !navLink.isEmpty else { return nil }
        var components = URLComponents()
        components.scheme = "atomlife"
        components.host = "live-nav"
        var items = [URLQueryItem(name: "url", value: navLink)]
        if !navLabel.isEmpty {
            items.append(URLQueryItem(name: "label", value: navLabel))
        }
        components.queryItems = items
        return components.url
    }

    var kindDisplayName: String {
        switch kind {
        case "train": return "火车行程"
        case "flight": return "航班动态"
        case "food": return "餐饮取餐"
        case "queue": return "餐厅排队"
        case "parcel": return isBundle ? "多件快递" : "快递取件"
        case "movie": return "电影演出"
        case "medicine": return "用药提醒"
        case "coupon": return "团购核销"
        case "companion": return "阿童木陪跑"
        default: return "实时提醒"
        }
    }

    var kindSymbol: String {
        switch kind {
        case "train": return "tram.fill"
        case "flight": return "airplane"
        case "food": return "cup.and.saucer.fill"
        case "queue": return "fork.knife"
        case "parcel": return "shippingbox.fill"
        case "movie": return "ticket.fill"
        case "medicine": return "pills.fill"
        case "coupon": return "qrcode"
        case "companion": return "sparkles"
        default: return "bell.badge.fill"
        }
    }

    var accentHex: String {
        switch kind {
        case "train": return "#38BDF8"
        case "flight": return "#60A5FA"
        case "food": return "#FB923C"
        case "queue": return "#F59E0B"
        case "parcel": return "#34D399"
        case "movie": return "#A78BFA"
        case "medicine": return "#F472B6"
        case "coupon": return "#FBBF24"
        case "companion": return "#38BDF8"
        default: return "#94A3B8"
        }
    }

    static func from(_ item: WidgetLiveDeckItem) -> LiveDeckSlide {
        let d = item.details
        var rFrom = ""
        var rTo = ""
        var depT = ""
        var arrT = ""
        var m1L = "", m1V = ""
        var m2L = "", m2V = ""
        var m3L = "", m3V = ""

        switch item.kind {
        case "train":
            rFrom = d?.fromStation ?? ""
            rTo = d?.toStation ?? ""
            depT = d?.departTime ?? ""
            arrT = d?.arriveTime ?? ""
            m1L = "检票口"; m1V = emptyDash(d?.checkInGate)
            m2L = "车厢"; m2V = emptyDash(d?.carriage)
            m3L = "座位"; m3V = emptyDash(d?.seat)
        case "flight":
            rFrom = d?.fromAirport ?? ""
            rTo = d?.toAirport ?? ""
            depT = d?.departTime ?? ""
            arrT = d?.arriveTime ?? ""
            m1L = "登机口"; m1V = emptyDash(d?.boardingGate)
            m2L = "航站楼"; m2V = emptyDash(d?.fromTerminal)
            m3L = "值机"; m3V = emptyDash(d?.checkinCounter)
        case "movie":
            m1L = "影院"; m1V = emptyDash(d?.venue)
            m2L = "影厅"; m2V = emptyDash(d?.hall)
            m3L = "座位"; m3V = emptyDash(d?.seat)
        case "medicine":
            m1L = "剂量"; m1V = emptyDash(d?.dosage)
            m2L = "时机"; m2V = emptyDash(d?.timingNote)
            m3L = "状态"; m3V = emptyDash(item.stateLabel ?? item.badgeText)
        case "food", "queue":
            m1L = "号码"; m1V = emptyDash(item.primaryCode.isEmpty ? d?.queueNo : item.primaryCode)
            m2L = "进度"; m2V = emptyDash(item.badgeText ?? item.stateLabel)
            m3L = "门店"; m3V = emptyDash(d?.brand ?? d?.restaurant ?? item.title)
        case "parcel":
            m1L = "取件码"; m1V = emptyDash(item.primaryCode)
            m2L = "件数"; m2V = "\(max(1, item.count ?? 1))件"
            m3L = "地点"; m3V = emptyDash(d?.stationName ?? d?.location ?? d?.cabinetInfo)
        case "coupon":
            m1L = "平台"; m1V = emptyDash(d?.platform)
            m2L = "有效期"; m2V = emptyDash(d?.validUntil)
            m3L = "券码"; m3V = emptyDash(item.primaryCode)
        default:
            break
        }

        let subs = (item.items ?? []).prefix(4).map { sub in
            LiveParcelSubItem(
                id: sub.id,
                title: clamp(sub.title, max: 18),
                primaryCode: clamp(sub.primaryCode, max: 18),
                badgeText: clamp(sub.badgeText ?? "", max: 12),
                stationLabel: clamp(sub.details?.stationName ?? sub.details?.cabinetInfo ?? sub.subtitle ?? "", max: 20),
                deepLink: sub.deepLink ?? ""
            )
        }

        return LiveDeckSlide(
            id: item.id,
            representativeId: item.representativeId ?? item.id,
            kind: item.kind,
            isBundle: (item.isBundle ?? false) && subs.count > 1,
            count: max(1, item.count ?? 1),
            title: clamp(item.title, max: 32),
            subtitle: clamp(item.subtitle ?? "", max: 46),
            primaryCode: clamp(item.primaryCode, max: 22),
            badgeText: clamp(item.badgeText ?? "", max: 16),
            stateLabel: clamp(item.stateLabel ?? "", max: 24),
            urgent: item.urgent ?? false,
            countdownTargetISO: item.countdownTarget ?? item.eventTime ?? "",
            deepLink: item.deepLink ?? "",
            deepLinkLabel: clamp(item.deepLinkLabel ?? "打开原App", max: 14),
            navLink: item.navLink ?? "",
            navLabel: clamp(item.navLabel ?? "导航", max: 10),
            routeFrom: clamp(rFrom, max: 12),
            routeTo: clamp(rTo, max: 12),
            departTimeText: clamp(depT, max: 10),
            arriveTimeText: clamp(arrT, max: 10),
            metric1Label: m1L,
            metric1Value: clamp(m1V, max: 14),
            metric2Label: m2L,
            metric2Value: clamp(m2V, max: 14),
            metric3Label: m3L,
            metric3Value: clamp(m3V, max: 14),
            bundleItems: subs
        )
    }

    static func companion(from snapshot: WidgetSnapshot?) -> LiveDeckSlide {
        let pendingTasks = snapshot?.tasks.filter { !$0.done }.count ?? 0
        let remainingHabits = snapshot?.habits.filter { !$0.done }.count ?? 0
        let stepsLabel = snapshot?.fitness.stepsLabel ?? "0"
        let subLine = pendingTasks > 0
            ? "今日待办 \(pendingTasks) 项 · 习惯待完成 \(remainingHabits) 项"
            : "今日重要行程已清零 · 步数 \(stepsLabel)"

        return LiveDeckSlide(
            id: "astro_companion",
            representativeId: "astro_companion",
            kind: "companion",
            isBundle: false,
            count: 1,
            title: "阿童木 · 日常集待命中",
            subtitle: subLine,
            primaryCode: pendingTasks > 0 ? "\(pendingTasks)待办" : "Chill",
            badgeText: pendingTasks > 0 ? "待办\(pendingTasks)" : "悠闲中",
            stateLabel: "截屏/短信新卡片将自动顶替上岛",
            urgent: false,
            countdownTargetISO: "",
            deepLink: WidgetConfig.appURLScheme,
            deepLinkLabel: "打开日常集",
            navLink: "",
            navLabel: "",
            routeFrom: "",
            routeTo: "",
            departTimeText: "",
            arriveTimeText: "",
            metric1Label: "待办",
            metric1Value: "\(pendingTasks)项",
            metric2Label: "习惯",
            metric2Value: remainingHabits > 0 ? "剩\(remainingHabits)项" : "已满",
            metric3Label: "步数",
            metric3Value: stepsLabel,
            bundleItems: []
        )
    }

    private static func emptyDash(_ value: String?) -> String {
        let trimmed = (value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "—" : trimmed
    }

    private static func clamp(_ value: String, max: Int) -> String {
        guard value.count > max else { return value }
        return String(value.prefix(max))
    }
}

struct AtomicLiveActivityAttributes: ActivityAttributes, Sendable {
    public struct ContentState: Codable, Hashable, Sendable {
        let slides: [LiveDeckSlide]
        let activeIndex: Int
        let updatedAtISO: String

        var totalSlides: Int {
            max(1, slides.count)
        }

        var safeIndex: Int {
            guard !slides.isEmpty else { return 0 }
            let mod = activeIndex % slides.count
            return mod >= 0 ? mod : mod + slides.count
        }

        var currentSlide: LiveDeckSlide {
            guard !slides.isEmpty else {
                return LiveDeckSlide.companion(from: nil)
            }
            return slides[safeIndex]
        }

        /// ActivityKit limits serialized ContentState to ~4KB; trim excess trailing slides safely.
        func trimmedToFitPayload(maxBytes: Int = 3200) -> ContentState {
            let encoder = JSONEncoder()
            var candidateSlides = slides.isEmpty ? [LiveDeckSlide.companion(from: nil)] : slides
            var candidateIndex = candidateSlides.isEmpty ? 0 : (safeIndex % candidateSlides.count)

            var state = ContentState(slides: candidateSlides, activeIndex: candidateIndex, updatedAtISO: updatedAtISO)
            while candidateSlides.count > 1,
                  let data = try? encoder.encode(state),
                  data.count > maxBytes {
                if candidateIndex == candidateSlides.count - 1 {
                    candidateSlides.removeFirst()
                    candidateIndex = max(0, candidateIndex - 1)
                } else {
                    candidateSlides.removeLast()
                }
                state = ContentState(slides: candidateSlides, activeIndex: candidateIndex, updatedAtISO: updatedAtISO)
            }

            if let data = try? encoder.encode(state), data.count > maxBytes, let only = candidateSlides.first {
                let compactOnly = LiveDeckSlide(
                    id: only.id,
                    representativeId: only.representativeId,
                    kind: only.kind,
                    isBundle: only.isBundle,
                    count: only.count,
                    title: only.title,
                    subtitle: only.subtitle,
                    primaryCode: only.primaryCode,
                    badgeText: only.badgeText,
                    stateLabel: only.stateLabel,
                    urgent: only.urgent,
                    countdownTargetISO: only.countdownTargetISO,
                    deepLink: only.deepLink,
                    deepLinkLabel: only.deepLinkLabel,
                    navLink: only.navLink,
                    navLabel: only.navLabel,
                    routeFrom: only.routeFrom,
                    routeTo: only.routeTo,
                    departTimeText: only.departTimeText,
                    arriveTimeText: only.arriveTimeText,
                    metric1Label: only.metric1Label,
                    metric1Value: only.metric1Value,
                    metric2Label: only.metric2Label,
                    metric2Value: only.metric2Value,
                    metric3Label: only.metric3Label,
                    metric3Value: only.metric3Value,
                    bundleItems: Array(only.bundleItems.prefix(2))
                )
                return ContentState(slides: [compactOnly], activeIndex: 0, updatedAtISO: updatedAtISO)
            }
            return state
        }
    }

    let sessionKey: String
}
