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
    let airline: String
    let flightNo: String
    let durationText: String
    let bookingRef: String
    let passenger: String
    let eventDateLabel: String
    let ticketStatus: String
    let metric1Label: String
    let metric1Value: String
    let metric2Label: String
    let metric2Value: String
    let metric3Label: String
    let metric3Value: String
    let metric4Label: String
    let metric4Value: String
    let bundleItems: [LiveParcelSubItem]

    var countdownDate: Date? {
        AtomicDateParser.parseISO(countdownTargetISO)
    }

    var hasFutureCountdown: Bool {
        guard let target = countdownDate else { return false }
        return target.timeIntervalSinceNow > 5 && target.timeIntervalSinceNow < 72 * 3600
    }

    var hasRoute: Bool {
        (kind == "flight" || kind == "train") && (!routeFrom.isEmpty || !routeTo.isEmpty)
    }

    var nonEmptyMetrics: [(label: String, value: String)] {
        [
            (metric1Label, metric1Value),
            (metric2Label, metric2Value),
            (metric3Label, metric3Value),
            (metric4Label, metric4Value)
        ]
            .filter { !$0.0.isEmpty && !$0.1.isEmpty && $0.1 != "—" }
    }

    var cleanDetailLine: String {
        let genericFillers: Set<String> = [
            "待取件", "待核销", "取餐待领取", "排队进展中", "团购/消费券待核销",
            "记得按时服药", "点击右侧直达或完成后打勾消卡", "快递驿站"
        ]
        var rawParts = subtitle.components(separatedBy: " · ")
        if !hasRoute {
            rawParts.append(contentsOf: nonEmptyMetrics.map(\.value))
        }

        var kept: [String] = []
        for raw in rawParts {
            let frag = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if frag.isEmpty || frag == "—" || frag == "-" { continue }
            if !primaryCode.isEmpty && frag.caseInsensitiveCompare(primaryCode) == .orderedSame { continue }
            if frag == title || (frag.count >= 3 && title.contains(frag)) { continue }
            if !badgeText.isEmpty && frag == badgeText { continue }
            if genericFillers.contains(frag) { continue }
            if kept.contains(where: { $0 == frag || $0.contains(frag) }) { continue }
            kept.removeAll { frag.count > $0.count && frag.contains($0) }
            kept.append(frag)
            if kept.count >= 3 { break }
        }
        return kept.joined(separator: " · ")
    }

    var compactAppLabel: String {
        let trimmed = deepLinkLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed == "打开微信小程序" { return "小程序" }
        if trimmed.hasPrefix("打开"), trimmed.count > 2 {
            return String(trimmed.dropFirst(2))
        }
        return trimmed.isEmpty ? "原App" : trimmed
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

    private var isVoucherStyle: Bool {
        ["平台", "有效期", "门店"].contains(metric1Label)
    }

    var kindDisplayName: String {
        switch kind {
        case "train": return "火车行程"
        case "flight": return "航班动态"
        case "food": return "餐饮取餐"
        case "queue": return "餐厅排队"
        case "parcel": return isBundle ? "多件快递" : "快递取件"
        case "ticket": return isVoucherStyle ? "团购核销" : "电影演出"
        case "movie": return "电影票券"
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
        case "ticket": return isVoucherStyle ? "qrcode" : "ticket.fill"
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
        case "ticket": return isVoucherStyle ? "#FBBF24" : "#A78BFA"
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
        var pairs: [(String, String)] = []

        var resolvedTitle = item.title
        if item.kind == "parcel", isGenericNotificationTitle(item.title),
           let st = d?.stationName?.trimmingCharacters(in: .whitespacesAndNewlines),
           !st.isEmpty, st != "快递驿站" {
            resolvedTitle = st
        }

        let invalidMetricSet: Set<String> = [
            "—", "-", "待公布", "待定", "待分配", "暂未公布", "暂未分配",
            "暂无", "无", "未知", "未选座", "未分配", "N/A", "TBD", "NONE", "NULL"
        ]
        let nonClockMetricLabels: Set<String> = ["登机口", "值机", "座位", "检票口", "站台", "候车室"]

        func isClockString(_ val: String) -> Bool {
            let parts = val.split(separator: ":")
            guard parts.count == 2,
                  let h = Int(parts[0]), let m = Int(parts[1]) else { return false }
            return (0...23).contains(h) && (0...59).contains(m) && parts[1].count == 2
        }

        func appendMetric(_ label: String, _ raw: String?) {
            let clean = (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            guard !clean.isEmpty, !invalidMetricSet.contains(clean.uppercased()), !invalidMetricSet.contains(clean) else { return }
            if nonClockMetricLabels.contains(label), isClockString(clean) { return }
            if !item.primaryCode.isEmpty, clean.caseInsensitiveCompare(item.primaryCode) == .orderedSame {
                return
            }
            if clean == resolvedTitle || (item.kind == "parcel" && label == "驿站" && resolvedTitle.contains(clean)) {
                return
            }
            pairs.append((label, clean))
        }

        let countdownTargetStr = item.countdownTarget ?? item.eventTime ?? ""
        let isNearBoarding: Bool = {
            guard let target = AtomicDateParser.parseISO(countdownTargetStr) else { return false }
            let diff = target.timeIntervalSinceNow
            return diff <= 3 * 3600 && diff >= -1800
        }()

        switch item.kind {
        case "train":
            rFrom = d?.fromStation ?? ""
            rTo = d?.toStation ?? ""
            depT = d?.departTime ?? ""
            arrT = d?.arriveTime ?? ""
            appendMetric("检票口", d?.checkInGate)
            let seatJoined = [d?.carriage, d?.seat].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
            appendMetric("席位", seatJoined.isEmpty ? d?.carriage : seatJoined)
            if let pt = d?.platformTrack, !pt.isEmpty {
                appendMetric("上车点", pt)
            } else {
                appendMetric("候车室", d?.waitingRoom)
            }
            appendMetric("席别", d?.seatClass)
            appendMetric("乘车人", d?.passenger)
            appendMetric("历时", d?.duration)
        case "flight":
            rFrom = combineAirport(d?.fromAirport, d?.fromTerminal)
            rTo = combineAirport(d?.toAirport, d?.toTerminal)
            depT = d?.departTime ?? ""
            arrT = d?.arriveTime ?? ""
            appendMetric("登机口", d?.boardingGate)
            appendMetric("登机时间", d?.boardingTime)
            if isNearBoarding {
                appendMetric("座位", d?.seat)
                appendMetric("值机", d?.checkinCounter)
                appendMetric("行李盘", d?.baggageCarousel)
                appendMetric("状态", d?.ticketStatus)
            } else {
                appendMetric("值机", d?.checkinCounter)
                appendMetric("座位", d?.seat)
                appendMetric("预订号", d?.bookingRef)
                appendMetric("出行人", d?.passenger)
            }
        case "movie", "ticket", "coupon":
            if d?.subtype == "voucher" {
                appendMetric("有效期", d?.validUntil)
                appendMetric("平台", d?.platform)
                appendMetric("门店", d?.venue)
                appendMetric("须知", d?.usageRules)
                if pairs.isEmpty {
                    appendMetric("有效期", "待核销")
                }
            } else {
                appendMetric("开场", d?.startTime)
                appendMetric("影厅", d?.hall)
                appendMetric("座位", d?.seat)
                appendMetric("影院", d?.venue)
                appendMetric("状态", d?.entryStatus)
            }
        case "medicine":
            appendMetric("剂量", d?.dosage)
            appendMetric("时机", d?.timingNote)
            appendMetric("时间", d?.scheduleTime)
            appendMetric("状态", item.stateLabel ?? item.badgeText)
        case "food":
            if item.stateLabel != "请取餐" {
                appendMetric("预计取餐", d?.estimatedPickupTime)
                if let minutes = d?.waitMinutes, minutes > 0, (d?.estimatedPickupTime ?? "").isEmpty {
                    appendMetric("预计等待", "约\(minutes)分钟")
                }
            }
            appendMetric("取餐点", d?.pickupSpot)
            appendMetric("门店", d?.storeName)
            appendMetric("餐品", d?.items)
            appendMetric("进度", item.stateLabel ?? d?.statusText ?? item.badgeText)
        case "queue":
            if let ahead = d?.tablesAhead, ahead >= 0 {
                appendMetric("前方", "\(ahead)桌")
            }
            appendMetric("当前叫号", d?.currentCallingNo)
            appendMetric("桌型", d?.tableType)
            if let wm = d?.waitMinutes, wm > 0 {
                appendMetric("预计", "约\(wm)分钟")
            }
            appendMetric("进度", item.badgeText ?? item.stateLabel)
            appendMetric("位置", d?.location)
        case "parcel":
            if (item.count ?? 1) > 1 {
                appendMetric("件数", "\(max(1, item.count ?? 1))件")
                appendMetric("驿站", d?.stationName)
            } else {
                appendMetric("驿站", d?.stationName)
                appendMetric("柜号", d?.cabinetInfo)
                appendMetric("地点", d?.location)
                appendMetric("快递", d?.courier)
                appendMetric("状态", d?.pickupStatus)
            }
        default:
            break
        }

        let m1L = pairs.count > 0 ? pairs[0].0 : ""
        let m1V = pairs.count > 0 ? pairs[0].1 : ""
        let m2L = pairs.count > 1 ? pairs[1].0 : ""
        let m2V = pairs.count > 1 ? pairs[1].1 : ""
        let m3L = pairs.count > 2 ? pairs[2].0 : ""
        let m3V = pairs.count > 2 ? pairs[2].1 : ""
        let m4L = pairs.count > 3 ? pairs[3].0 : ""
        let m4V = pairs.count > 3 ? pairs[3].1 : ""

        let rawAirline = (d?.airline ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let rawCodeNo = (d?.flightNo ?? d?.trainNo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let resolvedFlightNo = rawCodeNo.isEmpty ? item.primaryCode : rawCodeNo
        let rawDateLabel = (d?.eventDateLabel ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let dateLabel = rawDateLabel.isEmpty ? formatShortDate(d?.eventDate) : rawDateLabel

        let subs = (item.items ?? []).prefix(4).map { sub in
            let subParts = [sub.details?.stationName, sub.details?.cabinetInfo, sub.details?.location]
                .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
                .filter { !$0.isEmpty }
            let joinedStation = subParts.isEmpty ? (sub.subtitle ?? "") : subParts.joined(separator: " · ")
            return LiveParcelSubItem(
                id: sub.id,
                title: clamp(sub.title, max: 18),
                primaryCode: clamp(sub.primaryCode, max: 18),
                badgeText: clamp(sub.badgeText ?? "", max: 12),
                stationLabel: clamp(joinedStation, max: 24),
                deepLink: sub.deepLink ?? ""
            )
        }

        return LiveDeckSlide(
            id: item.id,
            representativeId: item.representativeId ?? item.id,
            kind: item.kind,
            isBundle: (item.isBundle ?? false) && subs.count > 1,
            count: max(1, item.count ?? 1),
            title: clamp(resolvedTitle, max: 32),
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
            routeFrom: clamp(rFrom, max: 16),
            routeTo: clamp(rTo, max: 16),
            departTimeText: clamp(depT, max: 10),
            arriveTimeText: clamp(arrT, max: 10),
            airline: clamp(rawAirline, max: 16),
            flightNo: clamp(resolvedFlightNo, max: 14),
            durationText: clamp(d?.duration ?? "", max: 14),
            bookingRef: clamp(d?.bookingRef ?? "", max: 16),
            passenger: clamp(d?.passenger ?? "", max: 22),
            eventDateLabel: clamp(dateLabel, max: 16),
            ticketStatus: clamp(d?.ticketStatus ?? "", max: 12),
            metric1Label: m1L,
            metric1Value: clamp(m1V, max: 18),
            metric2Label: m2L,
            metric2Value: clamp(m2V, max: 18),
            metric3Label: m3L,
            metric3Value: clamp(m3V, max: 18),
            metric4Label: m4L,
            metric4Value: clamp(m4V, max: 18),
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
            airline: "",
            flightNo: "",
            durationText: "",
            bookingRef: "",
            passenger: "",
            eventDateLabel: "",
            ticketStatus: "",
            metric1Label: "待办",
            metric1Value: "\(pendingTasks)项",
            metric2Label: "习惯",
            metric2Value: remainingHabits > 0 ? "剩\(remainingHabits)项" : "已满",
            metric3Label: "步数",
            metric3Value: stepsLabel,
            metric4Label: "",
            metric4Value: "",
            bundleItems: []
        )
    }

    private static func isGenericNotificationTitle(_ raw: String) -> Bool {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || t == "快递驿站" || t == "菜鸟驿站" || t == "丰巢" {
            return true
        }
        return t.hasSuffix("取件通知")
            || t.hasSuffix("到件通知")
            || t.hasSuffix("快递通知")
            || t.hasSuffix("取餐通知")
            || t.hasSuffix("排队通知")
            || t.hasSuffix("系统通知")
    }

    private static func combineAirport(_ airport: String?, _ terminal: String?) -> String {
        let a = (airport ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let t = (terminal ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !a.isEmpty else { return "" }
        guard !t.isEmpty else { return a }
        if a.hasSuffix(t) { return a }
        return "\(a) \(t)"
    }

    private static func formatShortDate(_ isoDate: String?) -> String {
        let parts = (isoDate ?? "").split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]) else {
            return ""
        }
        return "\(m)月\(d)日"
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
                    airline: only.airline,
                    flightNo: only.flightNo,
                    durationText: only.durationText,
                    bookingRef: only.bookingRef,
                    passenger: only.passenger,
                    eventDateLabel: only.eventDateLabel,
                    ticketStatus: only.ticketStatus,
                    metric1Label: only.metric1Label,
                    metric1Value: only.metric1Value,
                    metric2Label: only.metric2Label,
                    metric2Value: only.metric2Value,
                    metric3Label: only.metric3Label,
                    metric3Value: only.metric3Value,
                    metric4Label: only.metric4Label,
                    metric4Value: only.metric4Value,
                    bundleItems: Array(only.bundleItems.prefix(2))
                )
                return ContentState(slides: [compactOnly], activeIndex: 0, updatedAtISO: updatedAtISO)
            }
            return state
        }
    }

    let sessionKey: String
}
