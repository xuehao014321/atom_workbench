import Foundation
import ActivityKit

struct LiveParcelSubItem: Codable, Hashable, Identifiable, Sendable {
    let id: String
    let title: String
    let primaryCode: String
    let badgeText: String
    let stationLabel: String
    let cabinetInfo: String
    let courier: String
    let location: String
    let deepLink: String
    let deepLinkLabel: String
    let navLink: String
}

struct LiveDeckSlide: Codable, Hashable, Identifiable, Sendable {
    let id: String
    let representativeId: String
    let kind: String
    let subtype: String
    let isBundle: Bool
    let count: Int
    let title: String
    let subtitle: String
    let primaryCode: String
    let badgeText: String
    let stateLabel: String
    let urgent: Bool
    let countdownTargetISO: String
    let endTimeISO: String
    let phase: String
    let countdownMode: String
    let compactTrailingText: String
    let nextPhaseAtISO: String
    let staleTrailingText: String
    let accentHexOverride: String
    let hideOnIsland: Bool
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

    var nextPhaseAtDate: Date? {
        AtomicDateParser.parseISO(nextPhaseAtISO)
    }

    var hasFutureCountdown: Bool {
        guard countdownMode != "none", let target = countdownDate else { return false }
        return target.timeIntervalSinceNow > 5 && target.timeIntervalSinceNow < 24 * 3600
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
            "待取件", "待核销", "取餐待领取", "团购/消费券待核销",
            "记得按时服药", "点击右侧直达或完成后打勾消卡", "快递驿站"
        ]
        let metricValues = Set(nonEmptyMetrics.map { $0.value.trimmingCharacters(in: .whitespacesAndNewlines) })
        let rawParts = subtitle.components(separatedBy: " · ")

        var kept: [String] = []
        for raw in rawParts {
            let frag = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if frag.isEmpty || frag == "—" || frag == "-" { continue }
            if !primaryCode.isEmpty && frag.caseInsensitiveCompare(primaryCode) == .orderedSame { continue }
            if frag == title || (frag.count >= 3 && title.contains(frag)) { continue }
            if !badgeText.isEmpty && frag == badgeText { continue }
            if metricValues.contains(frag) { continue }
            if genericFillers.contains(frag) { continue }
            if kept.contains(where: { $0 == frag || $0.contains(frag) }) { continue }
            kept.removeAll { frag.count > $0.count && frag.contains($0) }
            kept.append(frag)
            if kept.count >= 2 { break }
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

    var doneButtonLabel: String {
        switch kind {
        case "medicine": return "已服药"
        case "companion": return "收起"
        default: return "完成"
        }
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
        subtype == "voucher" || kind == "coupon" || ["平台", "有效期", "门店"].contains(metric1Label)
    }

    var kindDisplayName: String {
        switch kind {
        case "train": return "火车高铁"
        case "flight": return "航班动态"
        case "food": return "餐饮取餐"
        case "parcel": return isBundle ? "多件快递" : "快递取件"
        case "ticket": return isVoucherStyle ? "团购核销" : "电影演出"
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
        let custom = accentHexOverride.trimmingCharacters(in: .whitespacesAndNewlines)
        if custom.hasPrefix("#"), custom.count == 7 { return custom }
        switch kind {
        case "train": return "#38BDF8"
        case "flight": return "#60A5FA"
        case "food": return "#FB923C"
        case "parcel": return "#FBBF24"
        case "ticket": return isVoucherStyle ? "#2DD4BF" : "#A78BFA"
        case "movie": return "#A78BFA"
        case "medicine": return "#34D399"
        case "coupon": return "#2DD4BF"
        case "companion": return "#94A3B8"
        default: return "#94A3B8"
        }
    }

    func resolvedCompactTrailing(isStale: Bool) -> String {
        if isStale, !staleTrailingText.isEmpty {
            return staleTrailingText
        }
        if !compactTrailingText.isEmpty {
            return compactTrailingText
        }
        if kind == "parcel", isBundle {
            return "\(count)件待取"
        }
        if (kind == "train" || kind == "flight") {
            if !departTimeText.isEmpty { return departTimeText }
            if !flightNo.isEmpty { return flightNo }
        }
        if !primaryCode.isEmpty { return primaryCode }
        if !badgeText.isEmpty { return badgeText }
        return kindDisplayName
    }

    func resolvedStatusPillText(isStale: Bool) -> String {
        if isStale, !staleTrailingText.isEmpty {
            if kind == "train" && staleTrailingText.contains("车") { return "检票上车" }
            if kind == "train" && staleTrailingText.hasPrefix("检") { return "即将检票" }
            if kind == "medicine" && staleTrailingText.hasPrefix("服") { return "该服药了" }
            if kind == "parcel" && staleTrailingText.contains("天") { return "滞留提醒" }
        }
        let s = stateLabel.trimmingCharacters(in: .whitespacesAndNewlines)
        if !s.isEmpty {
            if (kind == "train" || kind == "flight"), !departTimeText.isEmpty, s == departTimeText {
                if !eventDateLabel.isEmpty { return eventDateLabel }
                if !ticketStatus.isEmpty { return ticketStatus }
                return "待出发"
            }
            return s
        }
        if !ticketStatus.isEmpty { return ticketStatus }
        if !badgeText.isEmpty { return badgeText }
        return eventDateLabel.isEmpty ? kindDisplayName : eventDateLabel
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
        let nonClockMetricLabels: Set<String> = ["登机口", "值机口", "值机", "座位", "预订号", "检票口", "站台", "候车室", "行李转盘"]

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
            if item.kind != "flight", !item.primaryCode.isEmpty, clean.caseInsensitiveCompare(item.primaryCode) == .orderedSame {
                return
            }
            if clean == resolvedTitle || (item.kind == "parcel" && label == "驿站" && resolvedTitle.contains(clean)) {
                return
            }
            pairs.append((label, clean))
        }

        let countdownTargetStr = item.countdownTarget ?? item.eventTime ?? ""
        let itemPhase = (item.phase ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let isNearBoarding: Bool = {
            if itemPhase == "boarding" || itemPhase == "boarding_seat" || itemPhase == "boarding_gate" { return true }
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
            let seatJoined = [d?.carriage, d?.seat].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
            let seatValue = seatJoined.isEmpty ? d?.carriage : seatJoined
            if itemPhase == "boarding" || itemPhase == "in_transit" {
                appendMetric("席位", seatValue)
                if let pt = d?.platformTrack, !pt.isEmpty {
                    appendMetric("站台", pt)
                } else {
                    appendMetric("候车室", d?.waitingRoom)
                }
                appendMetric("检票口", d?.checkInGate)
            } else {
                appendMetric("检票口", d?.checkInGate)
                appendMetric("席位", seatValue)
                appendMetric("停检", d?.checkinCutoffTime)
                if let pt = d?.platformTrack, !pt.isEmpty {
                    appendMetric("站台", pt)
                } else {
                    appendMetric("候车室", d?.waitingRoom)
                }
            }
            if pairs.count < 2 {
                appendMetric("席别", d?.seatClass)
            }
        case "flight":
            rFrom = combineAirport(d?.fromAirport, d?.fromTerminal)
            rTo = combineAirport(d?.toAirport, d?.toTerminal)
            depT = d?.departTime ?? ""
            arrT = d?.arriveTime ?? ""
            let checkedIn = ["已值机", "正在登机", "登机中", "即将登机", "催促登机"].contains(d?.ticketStatus ?? "")
            if itemPhase == "landed" {
                appendMetric("行李转盘", d?.baggageCarousel)
                appendMetric("到达航站楼", d?.toTerminal)
                appendMetric("座位", d?.seat)
            } else if itemPhase == "in_flight" {
                appendMetric("座位", d?.seat)
                appendMetric("到达航站楼", d?.toTerminal)
                appendMetric("行李转盘", d?.baggageCarousel)
                appendMetric("预订号", d?.bookingRef)
            } else if checkedIn || itemPhase == "boarding_seat" {
                appendMetric("登机口", d?.boardingGate)
                appendMetric("座位", d?.seat)
                appendMetric("登机时间", d?.boardingTime)
                appendMetric("预订号", d?.bookingRef)
            } else {
                appendMetric("预订号", d?.bookingRef)
                appendMetric("值机口", d?.checkinCounter)
                appendMetric("座位", d?.seat)
                appendMetric("值机截止", d?.checkinCutoffTime)
                appendMetric("登机口", d?.boardingGate)
            }
        case "movie", "ticket", "coupon":
            if d?.subtype == "voucher" || item.kind == "coupon" {
                if let rem = d?.remainingCount, rem > 0 {
                    appendMetric("可用张数", "余 \(rem) 张")
                }
                appendMetric("有效期", d?.validUntil)
                appendMetric("门店", d?.venue)
                appendMetric("平台", d?.platform)
            } else {
                if itemPhase == "seating" || itemPhase == "in_show" {
                    appendMetric("影厅", d?.hall)
                    appendMetric("座位", d?.seat)
                    if !item.primaryCode.isEmpty {
                        pairs.append(("取票码", item.primaryCode))
                    }
                } else {
                    appendMetric("开场", d?.startTime)
                    appendMetric("影厅", d?.hall)
                    appendMetric("座位", d?.seat)
                }
            }
        case "medicine":
            appendMetric("剂量", d?.dosage)
            appendMetric("时机", d?.timingNote)
            appendMetric("定时", d?.scheduleTime)
        case "food":
            // 静态凭证减法：不展示过时的前方杯数，仅保留固定取餐核心信息
            appendMetric("取餐点", d?.pickupSpot)
            appendMetric("餐品", d?.items)
            if item.stateLabel != "请取餐", d?.foodStatus != "ready" {
                appendMetric("预计可取", d?.estimatedPickupTime)
            }
        case "parcel":
            if (item.count ?? 1) > 1 {
                appendMetric("件数", "\(max(1, item.count ?? 1))件")
                appendMetric("驿站", d?.stationName)
            } else {
                appendMetric("柜号", d?.cabinetInfo)
                appendMetric("快递", d?.courier)
                appendMetric("地点", d?.location)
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
            let stName = (sub.details?.stationName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let cab = (sub.details?.cabinetInfo ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let cour = (sub.details?.courier ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let loc = (sub.details?.location ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let subParts = [stName, cab, loc].filter { !$0.isEmpty }
            let joinedStation = subParts.isEmpty ? (sub.subtitle ?? "") : subParts.joined(separator: " · ")
            return LiveParcelSubItem(
                id: sub.id,
                title: clamp(sub.title, max: 18),
                primaryCode: clamp(sub.primaryCode, max: 16),
                badgeText: clamp(sub.badgeText ?? "", max: 10),
                stationLabel: clamp(joinedStation, max: 20),
                cabinetInfo: clamp(cab, max: 14),
                courier: clamp(cour, max: 12),
                location: clamp(loc, max: 22),
                deepLink: clamp(sub.deepLink ?? "", max: 80),
                deepLinkLabel: clamp(sub.deepLinkLabel ?? "", max: 12),
                navLink: clamp(sub.navLink ?? "", max: 100)
            )
        }

        let resolvedSubtype = (d?.subtype ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let defaultCompact = (item.kind == "parcel" && (item.count ?? 1) > 1)
            ? "\(max(1, item.count ?? 1))件待取"
            : ((item.kind == "train" || item.kind == "flight") && !depT.isEmpty ? depT : item.primaryCode)

        return LiveDeckSlide(
            id: item.id,
            representativeId: item.representativeId ?? item.id,
            kind: item.kind,
            subtype: resolvedSubtype,
            isBundle: (item.isBundle ?? false) && subs.count > 1,
            count: max(1, item.count ?? 1),
            title: clamp(resolvedTitle, max: 32),
            subtitle: clamp(item.subtitle ?? "", max: 46),
            primaryCode: clamp(item.primaryCode, max: 22),
            badgeText: clamp(item.badgeText ?? "", max: 16),
            stateLabel: clamp(item.stateLabel ?? "", max: 20),
            urgent: item.urgent ?? false,
            countdownTargetISO: countdownTargetStr,
            endTimeISO: item.endTime ?? d?.endTime ?? "",
            phase: itemPhase,
            countdownMode: item.countdownMode ?? "none",
            compactTrailingText: clamp((item.compactTrailingText ?? "").isEmpty ? defaultCompact : (item.compactTrailingText ?? ""), max: 10),
            nextPhaseAtISO: item.nextPhaseAt ?? "",
            staleTrailingText: clamp(item.staleTrailingText ?? "", max: 10),
            accentHexOverride: item.accentHex ?? "",
            hideOnIsland: item.hideOnIsland ?? false,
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
            subtype: "",
            isBundle: false,
            count: 1,
            title: "阿童木 · 日常集待命中",
            subtitle: subLine,
            primaryCode: pendingTasks > 0 ? "\(pendingTasks)项待办" : "节奏良好",
            badgeText: pendingTasks > 0 ? "待办\(pendingTasks)" : "悠闲中",
            stateLabel: "陪跑中 · 轻松节奏",
            urgent: false,
            countdownTargetISO: "",
            endTimeISO: "",
            phase: "companion",
            countdownMode: "none",
            compactTrailingText: pendingTasks > 0 ? "\(pendingTasks)待办" : "待命",
            nextPhaseAtISO: "",
            staleTrailingText: "",
            accentHexOverride: "#94A3B8",
            hideOnIsland: false,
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

    func focusedSubSlide(for parcelId: String?) -> LiveDeckSlide? {
        guard isBundle,
              let pid = parcelId?.trimmingCharacters(in: .whitespacesAndNewlines),
              !pid.isEmpty,
              let sub = bundleItems.first(where: { $0.id == pid }) else {
            return nil
        }

        let resolvedTitle = sub.title.isEmpty
            ? (sub.stationLabel.isEmpty ? "快递驿站" : sub.stationLabel)
            : sub.title
        let detailParts = [sub.location, sub.cabinetInfo, sub.courier]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty && $0 != resolvedTitle }
        let resolvedSubtitle = detailParts.isEmpty ? sub.stationLabel : detailParts.joined(separator: " · ")

        var singlePairs: [(String, String)] = []
        if !sub.cabinetInfo.isEmpty { singlePairs.append(("柜号", sub.cabinetInfo)) }
        if !sub.courier.isEmpty { singlePairs.append(("快递", sub.courier)) }
        if !sub.location.isEmpty {
            singlePairs.append(("地点", sub.location))
        } else if !sub.stationLabel.isEmpty && sub.stationLabel != resolvedTitle {
            singlePairs.append(("驿站", sub.stationLabel))
        }

        let m1L = singlePairs.count > 0 ? singlePairs[0].0 : ""
        let m1V = singlePairs.count > 0 ? singlePairs[0].1 : ""
        let m2L = singlePairs.count > 1 ? singlePairs[1].0 : ""
        let m2V = singlePairs.count > 1 ? singlePairs[1].1 : ""
        let m3L = singlePairs.count > 2 ? singlePairs[2].0 : ""
        let m3V = singlePairs.count > 2 ? singlePairs[2].1 : ""
        let statusStr = sub.badgeText.isEmpty ? "待取件" : sub.badgeText

        return LiveDeckSlide(
            id: sub.id,
            representativeId: sub.id,
            kind: "parcel",
            subtype: "",
            isBundle: false,
            count: 1,
            title: resolvedTitle,
            subtitle: resolvedSubtitle,
            primaryCode: sub.primaryCode,
            badgeText: statusStr,
            stateLabel: statusStr,
            urgent: urgent,
            countdownTargetISO: "",
            endTimeISO: "",
            phase: phase,
            countdownMode: "none",
            compactTrailingText: Self.clamp(sub.primaryCode, max: 10),
            nextPhaseAtISO: "",
            staleTrailingText: "",
            accentHexOverride: accentHex,
            hideOnIsland: false,
            deepLink: sub.deepLink.isEmpty ? deepLink : sub.deepLink,
            deepLinkLabel: sub.deepLinkLabel.isEmpty ? deepLinkLabel : sub.deepLinkLabel,
            navLink: sub.navLink.isEmpty ? navLink : sub.navLink,
            navLabel: navLabel,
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
            metric1Label: m1L,
            metric1Value: m1V,
            metric2Label: m2L,
            metric2Value: m2V,
            metric3Label: m3L,
            metric3Value: m3V,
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
        let focusedParcelId: String?

        init(
            slides: [LiveDeckSlide],
            activeIndex: Int,
            updatedAtISO: String,
            focusedParcelId: String? = nil
        ) {
            self.slides = slides
            self.activeIndex = activeIndex
            self.updatedAtISO = updatedAtISO
            self.focusedParcelId = focusedParcelId
        }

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

        var resolvedFocusedSlide: LiveDeckSlide? {
            currentSlide.focusedSubSlide(for: focusedParcelId)
        }

        var effectiveSlide: LiveDeckSlide {
            resolvedFocusedSlide ?? currentSlide
        }

        var isFocusingParcel: Bool {
            resolvedFocusedSlide != nil
        }

        /// ActivityKit limits serialized ContentState to ~4KB; trim excess trailing slides & oversized links safely.
        func trimmedToFitPayload(maxBytes: Int = 3200) -> ContentState {
            let encoder = JSONEncoder()
            var candidateSlides = slides.isEmpty ? [LiveDeckSlide.companion(from: nil)] : slides
            var candidateIndex = candidateSlides.isEmpty ? 0 : (safeIndex % candidateSlides.count)
            let validFocus: String? = candidateSlides[candidateIndex].focusedSubSlide(for: focusedParcelId) != nil
                ? focusedParcelId
                : nil

            var state = ContentState(
                slides: candidateSlides,
                activeIndex: candidateIndex,
                updatedAtISO: updatedAtISO,
                focusedParcelId: validFocus
            )
            while candidateSlides.count > 1,
                  let data = try? encoder.encode(state),
                  data.count > maxBytes {
                if candidateIndex == candidateSlides.count - 1 {
                    candidateSlides.removeFirst()
                    candidateIndex = max(0, candidateIndex - 1)
                } else {
                    candidateSlides.removeLast()
                }
                let keptFocus = candidateSlides[candidateIndex].focusedSubSlide(for: validFocus) != nil ? validFocus : nil
                state = ContentState(
                    slides: candidateSlides,
                    activeIndex: candidateIndex,
                    updatedAtISO: updatedAtISO,
                    focusedParcelId: keptFocus
                )
            }

            if let data = try? encoder.encode(state), data.count > maxBytes, let only = candidateSlides.first {
                let compactSubs = Array(only.bundleItems.prefix(4)).map { sub in
                    LiveParcelSubItem(
                        id: sub.id,
                        title: String(sub.title.prefix(14)),
                        primaryCode: sub.primaryCode,
                        badgeText: sub.badgeText,
                        stationLabel: String(sub.stationLabel.prefix(14)),
                        cabinetInfo: String(sub.cabinetInfo.prefix(10)),
                        courier: String(sub.courier.prefix(8)),
                        location: String(sub.location.prefix(14)),
                        deepLink: "",
                        deepLinkLabel: "",
                        navLink: ""
                    )
                }
                let compactOnly = LiveDeckSlide(
                    id: only.id,
                    representativeId: only.representativeId,
                    kind: only.kind,
                    subtype: only.subtype,
                    isBundle: only.isBundle,
                    count: only.count,
                    title: String(only.title.prefix(24)),
                    subtitle: String(only.subtitle.prefix(28)),
                    primaryCode: only.primaryCode,
                    badgeText: only.badgeText,
                    stateLabel: only.stateLabel,
                    urgent: only.urgent,
                    countdownTargetISO: only.countdownTargetISO,
                    endTimeISO: only.endTimeISO,
                    phase: only.phase,
                    countdownMode: only.countdownMode,
                    compactTrailingText: only.compactTrailingText,
                    nextPhaseAtISO: only.nextPhaseAtISO,
                    staleTrailingText: only.staleTrailingText,
                    accentHexOverride: only.accentHexOverride,
                    hideOnIsland: only.hideOnIsland,
                    deepLink: only.deepLink.count > 120 ? String(only.deepLink.prefix(120)) : only.deepLink,
                    deepLinkLabel: only.deepLinkLabel,
                    navLink: only.navLink.count > 120 ? String(only.navLink.prefix(120)) : only.navLink,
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
                    bundleItems: compactSubs
                )
                return ContentState(
                    slides: [compactOnly],
                    activeIndex: 0,
                    updatedAtISO: updatedAtISO,
                    focusedParcelId: compactOnly.focusedSubSlide(for: validFocus) != nil ? validFocus : nil
                )
            }
            return state
        }
    }

    let sessionKey: String
}
