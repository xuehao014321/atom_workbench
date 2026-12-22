import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private func islandAccentColor(_ hex: String, opacity: Double = 1.0) -> Color {
    let sanitized = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
    var value: UInt64 = 0
    Scanner(string: sanitized).scanHexInt64(&value)
    let r = Double((value >> 16) & 0xFF) / 255.0
    let g = Double((value >> 8) & 0xFF) / 255.0
    let b = Double(value & 0xFF) / 255.0
    return Color(.sRGB, red: r, green: g, blue: b, opacity: opacity)
}

private func astroAssetName(for slide: LiveDeckSlide) -> String {
    if slide.kind == "companion" { return "AstroHeadHappy" }
    if slide.urgent { return "AstroHeadFocused" }
    if slide.kind == "food" { return "AstroHeadWink" }
    return "AstroHead"
}

struct AtomicLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtomicLiveActivityAttributes.self) { context in
            LiveActivityLockScreenView(state: context.state, isStale: context.isStale)
                .activityBackgroundTint(islandAccentColor("#0E1119", opacity: 0.94))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let slide = context.state.effectiveSlide
            let isFocusedParcel = context.state.isFocusingParcel
            let bundleCount = context.state.currentSlide.count
            let accent = islandAccentColor(slide.accentHex)
            let astroName = astroAssetName(for: slide)
            let urgentColor = islandAccentColor("#FB7185")

            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 7) {
                        AstroIslandAvatar(assetName: astroName, size: 23)
                        VStack(alignment: .leading, spacing: 1.5) {
                            HStack(spacing: 4) {
                                Image(systemName: slide.kindSymbol)
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(accent)
                                let upperLabel = (slide.kind == "flight" && !slide.airline.isEmpty)
                                    ? slide.airline
                                    : (slide.hasRoute ? slide.kindDisplayName : (isFocusedParcel ? "单件详情" : "日常集"))
                                Text(upperLabel)
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.68))
                                    .lineLimit(1)
                            }
                            let mainLead: String = {
                                if (slide.kind == "flight" || slide.kind == "train"), !slide.flightNo.isEmpty {
                                    return slide.flightNo
                                }
                                return slide.cardHeading
                            }()
                            Text(mainLead)
                                .minimumScaleFactor(0.82)
                                .font(.system(size: 14, weight: .bold, design: .rounded))
                                .foregroundStyle(accent)
                                .lineLimit(1)
                        }
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    let pillText = slide.cardStatus(stale: context.isStale)
                    let pillFg = slide.urgent ? urgentColor : accent
                    let pillBg = slide.urgent ? urgentColor.opacity(0.22) : accent.opacity(0.16)
                    Text(pillText)
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(pillFg)
                        .lineLimit(1)
                        .minimumScaleFactor(0.82)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3.5)
                        .background(Capsule().fill(pillBg))
                        .padding(.trailing, 4)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    IslandExpandedBottomView(
                        slide: slide,
                        accent: accent,
                        totalSlides: context.state.totalSlides,
                        safeIndex: context.state.safeIndex,
                        isFocusedParcel: isFocusedParcel,
                        bundleCount: bundleCount
                    )
                }
            } compactLeading: {
                AstroCornerBadgeAvatar(
                    assetName: astroName,
                    symbol: slide.kindSymbol,
                    accent: accent,
                    urgent: slide.urgent,
                    size: 21
                )
            } compactTrailing: {
                CompactTrailingBadgeView(
                    slide: slide,
                    accent: accent,
                    urgentColor: urgentColor,
                    isStale: context.isStale
                )
            } minimal: {
                AstroCornerBadgeAvatar(
                    assetName: astroName,
                    symbol: slide.kindSymbol,
                    accent: accent,
                    urgent: slide.urgent,
                    size: 20
                )
            }
            .keylineTint(accent)
        }
    }
}

private struct AstroIslandAvatar: View {
    let assetName: String
    let size: CGFloat

    var body: some View {
        Image(assetName)
            .resizable()
            .aspectRatio(contentMode: .fit)
            .frame(width: size, height: size)
    }
}

private struct AstroCornerBadgeAvatar: View {
    let assetName: String
    let symbol: String
    let accent: Color
    let urgent: Bool
    let size: CGFloat

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            AstroIslandAvatar(assetName: assetName, size: size)
            Image(systemName: symbol)
                .font(.system(size: 6.5, weight: .bold))
                .foregroundStyle(accent)
                .frame(width: 11, height: 11)
                .background(
                    Circle()
                        .fill(islandAccentColor("#0B101B"))
                        .overlay(
                            Circle()
                                .stroke(urgent ? islandAccentColor("#FB7185") : .white.opacity(0.22), lineWidth: 0.9)
                        )
                )
                .offset(x: 2, y: 1)

            if urgent {
                Circle()
                    .fill(islandAccentColor("#FB7185"))
                    .frame(width: 5, height: 5)
                    .offset(x: 2, y: -size + 6)
            }
        }
        .frame(width: size + 4, height: size + 2)
    }
}

private struct CompactTrailingBadgeView: View {
    let slide: LiveDeckSlide
    let accent: Color
    let urgentColor: Color
    let isStale: Bool

    var body: some View {
        let fg = slide.urgent ? urgentColor : accent
        Group {
            if #available(iOS 18.0, *),
               !isStale,
               slide.countdownMode == "hm_no_seconds",
               slide.hasFutureCountdown,
               let target = slide.countdownDate {
                Text(.currentDate, format: .offset(to: target, allowedFields: [.hour, .minute], maxFieldCount: 1, sign: .never))
            } else {
                Text(slide.resolvedCompactTrailing(isStale: isStale))
            }
        }
        .font(.system(size: 12, weight: .bold, design: .rounded))
        .foregroundStyle(fg)
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.74)
        .frame(maxWidth: 54, alignment: .trailing)
    }
}

private struct IslandExpandedBottomView: View {
    let slide: LiveDeckSlide
    let accent: Color
    let totalSlides: Int
    let safeIndex: Int
    let isFocusedParcel: Bool
    let bundleCount: Int

    var body: some View {
        ViewThatFits(in: .vertical) {
            layout(dense: false)
            layout(dense: true)
        }
        .frame(maxWidth: .infinity)
    }

    private func layout(dense: Bool) -> some View {
        let doneFill = islandAccentColor("#10B981", opacity: 0.20)
        let doneText = islandAccentColor("#6EE7B7")

        return VStack(alignment: .leading, spacing: dense ? 3 : 5) {
            ActivityCardBody(slide: slide, accent: accent, expanded: true, dense: dense)

            HStack(spacing: 5) {
                if isFocusedParcel {
                    Button(intent: UnfocusParcelIntent()) {
                        Label("全部\(bundleCount)件", systemImage: "chevron.left")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                            .padding(.horizontal, 8)
                            .frame(minHeight: dense ? 22 : 25)
                            .background(Capsule().fill(.white.opacity(0.16)))
                    }
                    .buttonStyle(.plain)
                }

                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Image(systemName: "location.north.fill")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 25, height: 25)
                            .background(Circle().fill(.white.opacity(0.14)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        HStack(spacing: 3) {
                            Text(slide.compactAppLabel)
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 9, weight: .bold))
                        }
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(.black)
                        .lineLimit(1)
                        .padding(.horizontal, 9)
                        .frame(minHeight: dense ? 22 : 25)
                        .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 4)

                if totalSlides > 1 {
                    HStack(spacing: 2) {
                        Button(intent: PrevLiveCardIntent()) {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 8.5, weight: .bold))
                                .frame(width: 22, height: 22)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        Text("\(safeIndex + 1)/\(totalSlides)")
                            .font(.system(size: 10, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.78))

                        Button(intent: NextLiveCardIntent()) {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 8.5, weight: .bold))
                                .frame(width: 22, height: 22)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 4)
                    .background(Capsule().fill(.white.opacity(0.10)))
                }

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .minimumScaleFactor(0.85)
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 9)
                            .frame(minHeight: dense ? 22 : 25)
                            .background(Capsule().fill(doneFill))
                    }
                    .buttonStyle(.plain)
                } else if slide.isBundle {
                    Text("点码查看")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.white.opacity(0.68))
                        .frame(minHeight: dense ? 22 : 25)
                } else {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .minimumScaleFactor(0.85)
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 9)
                            .frame(minHeight: dense ? 22 : 25)
                            .background(Capsule().fill(doneFill))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 5)
        .padding(.top, 0)
        .padding(.bottom, 3)
    }
}

// Use the width offered by ActivityKit. Avoid fixed device widths or a second outer mask.
private extension LiveDeckSlide {
    var cardHeading: String {
        if kind == "companion" { return "日常陪伴" }
        if isBundle { return "快递取件" }
        if kind == "medicine" { return "用药提醒" }
        return kindDisplayName
    }

    func cardStatus(stale: Bool) -> String {
        let result = resolvedStatusPillText(isStale: stale)
        if kind == "companion" { return "陪跑中" }
        if !hasRoute && !isBundle && result == primaryCode { return cardCodeLabel }
        return result
    }

    var cardCodeLabel: String {
        switch kind {
        case "food": return "取餐号"
        case "parcel": return "取件码"
        case "medicine": return !nonEmptyMetrics.contains(where: { $0.label == "定时" }) ? "剂量" : "用药时间"
        case "ticket", "movie", "coupon": return subtype == "voucher" || kind == "coupon" ? "核销码" : "取票码"
        case "companion": return "今日待办"
        default: return "凭证"
        }
    }

    var cardCode: String {
        if kind == "medicine", let time = nonEmptyMetrics.first(where: { $0.label == "定时" }) { return time.value }
        if kind == "companion" { return metric1Value }
        if ["待取件","待核销","待取餐","—","-"].contains(primaryCode) { return "" }
        return primaryCode
    }

    var cardName: String { kind == "companion" ? "今日进度" : title }

    var cardFacts: [(label: String, value: String)] {
        var facts = hasRoute ? nonEmptyMetrics : nonEmptyMetrics.filter { $0.value != cardCode && $0.value != cardName }
        if kind == "medicine" && !primaryCode.isEmpty && primaryCode != cardCode
            && !facts.contains(where: { $0.label == "剂量" }) {
            facts.insert(("剂量", primaryCode), at: 0)
        }
        if kind == "train" && facts.isEmpty {
            if !passenger.isEmpty { facts.append(("乘车人", passenger)) }
            if !bookingRef.isEmpty { facts.append(("取票号", bookingRef)) }
        }
        return Array(facts.prefix(3))
    }

    var cardCaption: String {
        if kind == "companion" { return "日常集陪跑" }
        let seen = [cardName, cardCode, primaryCode, stateLabel] + nonEmptyMetrics.map { $0.value }
        let extra = cleanDetailLine.components(separatedBy: " · ").first { part in
            !part.isEmpty && !seen.contains(where: { !$0.isEmpty && part.contains($0) })
        }
        if let extra { return extra }
        if !eventDateLabel.isEmpty { return eventDateLabel }
        if !deepLinkLabel.isEmpty && compactAppLabel != cardName && compactAppLabel != "原App" { return compactAppLabel }
        return ""
    }
}

// One body for both ActivityKit presentations. Only type and spacing adapt to available height.
private struct ActivityCardBody: View {
    let slide: LiveDeckSlide
    let accent: Color
    let expanded: Bool
    let dense: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var size: CGFloat { dense ? (expanded ? 19 : 22) : (expanded ? 23 : 26) }
    private var mainHeight: CGFloat { dense ? 39 : (expanded ? 44 : 47) }

    var body: some View {
        VStack(spacing: dense ? 3 : 5) {
            if slide.isBundle && !slide.bundleItems.isEmpty {
                parcelGrid
            } else {
                Group {
                    if slide.hasRoute {
                        ActivityRouteRow(slide: slide, accent: accent, expanded: expanded, dense: dense)
                    } else if slide.cardCode.count > 10 {
                        longCode
                    } else {
                        summary
                    }
                }
                .frame(minHeight: mainHeight)
                let facts = slide.cardFacts
                if !facts.isEmpty {
                    HStack(spacing: expanded ? 5 : 6) {
                        ForEach(Array(facts.enumerated()), id: \.offset) { _, m in
                            IslandMetricChip(label: m.label, value: m.value)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: dense ? 63 : (expanded ? 70 : 73))
        .lineLimit(1)
    }

    private var longCode: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack {
                Text(slide.cardName)
                    .font(.system(size: dense ? 12 : 14, weight: .semibold))
                    .foregroundStyle(.white)
                Spacer(minLength: 5)
                caption(slide.cardCodeLabel)
            }
            Text(slide.cardCode)
                .font(.system(size: dense ? 18 : 21, weight: .bold, design: .rounded))
                .foregroundStyle(accent)
                .monospacedDigit()
                .minimumScaleFactor(0.55)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var summary: some View {
        let value = slide.cardCode
        return HStack(spacing: 9) {
            VStack(alignment: .leading, spacing: 1) {
                Text(slide.cardName)
                    .font(.system(size: size - 3, weight: .bold, design: .rounded))
                    .foregroundStyle(.white)
                    .minimumScaleFactor(0.74)
                if !slide.cardCaption.isEmpty {
                    caption(slide.cardCaption)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !value.isEmpty {
                VStack(alignment: .trailing, spacing: 0) {
                    Text(value)
                        .font(.system(size: value.count >= 8 ? size - 6 : size, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(accent)
                        .minimumScaleFactor(0.62)
                        .contentTransition(reduceMotion ? .identity : .opacity)
                        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: value)
                    caption(slide.cardCodeLabel)
                }
                .frame(maxWidth: value.count >= 8 ? 143 : 128, alignment: .trailing)
                .layoutPriority(1)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func caption(_ text: String) -> some View {
        Text(text)
            .font(.system(size: dense ? 11 : (expanded ? 12 : 13), weight: .medium))
            .foregroundStyle(.white.opacity(0.68))
            .minimumScaleFactor(0.84)
    }

    private var parcelGrid: some View {
        let items = Array(slide.bundleItems.prefix(slide.count > 4 ? 3 : 4))
        let more = slide.count - items.count
        let twoRows = items.count > 2
        return VStack(spacing: 4) {
            HStack(spacing: 6) {
                ForEach(items.prefix(2)) { sub in
                    ParcelGridCellView(sub: sub, accent: accent, large: !twoRows, dense: dense, expanded: expanded)
                }
            }
            if twoRows {
                HStack(spacing: 6) {
                    ForEach(items.dropFirst(2)) { sub in
                        ParcelGridCellView(sub: sub, accent: accent, large: false, dense: dense, expanded: expanded)
                    }
                    if more > 0 {
                        Link(destination: URL(string: "atomlife://live-sync")!) {
                            Text("另有 \(more) 件 ↗")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(accent)
                                .frame(maxWidth: .infinity, minHeight: dense ? 29 : 33)
                                .background(RoundedRectangle(cornerRadius: 11).fill(accent.opacity(0.12)))
                        }
                    }
                }
            }
        }
    }
}

private struct ActivityRouteRow: View {
    let slide: LiveDeckSlide
    let accent: Color
    let expanded: Bool
    let dense: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private func endpoint(_ time: String, _ place: String, trailing: Bool) -> some View {
        VStack(alignment: trailing ? .trailing : .leading, spacing: 0) {
            Text(time.isEmpty ? "--:--" : time)
                .font(.system(size: dense ? (expanded ? 19 : 22) : (expanded ? 23 : 26), weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.78)
                .contentTransition(reduceMotion ? .identity : .numericText())
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.22), value: time)
            Text(place.isEmpty ? (trailing ? "目的地" : "出发地") : place)
                .font(.system(size: dense ? 11 : (expanded ? 12 : 13), weight: .medium))
                .foregroundStyle(.white.opacity(0.80))
                .minimumScaleFactor(0.82)
                .truncationMode(.middle)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: trailing ? .trailing : .leading)
        .accessibilityElement(children: .combine)
    }

    var body: some View {
        HStack(spacing: 6) {
            endpoint(slide.departTimeText, slide.routeFrom, trailing: false)
            VStack(spacing: 2) {
                HStack(spacing: 4) {
                    Circle().fill(accent).frame(width: 4, height: 4)
                    Capsule().fill(accent.opacity(0.55)).frame(height: 1.5)
                    Image(systemName: slide.kindSymbol)
                        .font(.system(size: expanded ? 13 : 15, weight: .semibold))
                        .foregroundStyle(accent)
                    Capsule().fill(accent.opacity(0.55)).frame(height: 1.5)
                    Circle().fill(accent).frame(width: 4, height: 4)
                }
                .accessibilityHidden(true)
                if !slide.durationText.isEmpty {
                    Text(slide.durationText)
                        .font(.system(size: 11, weight: .medium, design: .rounded))
                        .foregroundStyle(.white.opacity(0.70))
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                }
            }
            .frame(minWidth: 48, idealWidth: 84, maxWidth: 98)
            endpoint(slide.arriveTimeText, slide.routeTo, trailing: true)
        }
        .frame(maxWidth: .infinity)
    }
}

private struct IslandMetricChip: View {
    let label: String
    let value: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        HStack(spacing: 4) {
            Text(label)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.white.opacity(0.68))
                .minimumScaleFactor(0.86)
            Text(value)
                .font(.system(size: 14, weight: .bold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(.white)
                .minimumScaleFactor(0.78)
                .layoutPriority(1)
                .truncationMode(.middle)
                .contentTransition(reduceMotion ? .identity : .opacity)
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.20), value: value)
        }
        .lineLimit(1)
        .padding(.horizontal, 5)
        .frame(maxWidth: .infinity, minHeight: 21)
        .background(Capsule().fill(.white.opacity(0.085)))
        .accessibilityElement(children: .combine)
    }
}


private struct ParcelGridCellView: View {
    let sub: LiveParcelSubItem
    let accent: Color
    let large: Bool
    let dense: Bool
    let expanded: Bool

    var body: some View {
        HStack(spacing: 3) {
            Button(intent: FocusParcelIntent(parcelId: sub.id)) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(sub.primaryCode)
                        .font(.system(size: large ? (expanded ? 23 : 26) : (dense ? 14 : 16), weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(accent)
                        .minimumScaleFactor(0.65)
                    Text(sub.stationLabel.isEmpty ? sub.title : sub.stationLabel)
                        .font(.system(size: large ? 12 : (dense ? 9 : 10), weight: .medium))
                        .foregroundStyle(.white.opacity(0.70))
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Button(intent: CompleteLiveCardIntent(cardId: sub.id)) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 16))
                    .foregroundStyle(islandAccentColor("#6EE7B7"))
                    .frame(width: 22, height: 24)
            }
            .accessibilityLabel("完成取件 \(sub.primaryCode)")
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 8)
        .frame(maxWidth: .infinity, minHeight: large ? (dense ? 58 : 68) : (dense ? 29 : 33))
        .background(RoundedRectangle(cornerRadius: large ? 16 : 11, style: .continuous).fill(.white.opacity(0.085)))
    }
}

private struct LiveActivityLockScreenView: View {
    let state: AtomicLiveActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        ViewThatFits(in: .vertical) {
            layout(dense: false)
            layout(dense: true)
        }
        .frame(maxWidth: .infinity, idealHeight: 158, maxHeight: 158)
    }

    private func layout(dense: Bool) -> some View {
        let slide = state.effectiveSlide
        let isFocusedParcel = state.isFocusingParcel
        let bundleCount = state.currentSlide.count
        let accent = islandAccentColor(slide.accentHex)
        let urgentColor = islandAccentColor("#FB7185")
        let doneFill = islandAccentColor("#10B981", opacity: 0.20)
        let doneText = islandAccentColor("#6EE7B7")

        return VStack(alignment: .leading, spacing: dense ? 3 : 5) {
            // 1. 统一 Header：头像 + 图标/主标识（聚焦单件时附返回全部按钮） | 唯一语义状态胶囊 + 翻页器
            HStack(spacing: 7) {
                AstroIslandAvatar(assetName: astroAssetName(for: slide), size: 22)

                if isFocusedParcel {
                    Button(intent: UnfocusParcelIntent()) {
                        HStack(spacing: 3) {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 9, weight: .bold))
                            Text("全部\(bundleCount)件")
                                .font(.system(size: 12, weight: .bold))
                        }
                        .foregroundStyle(.white.opacity(0.92))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(.white.opacity(0.14)))
                    }
                    .buttonStyle(.plain)
                } else if slide.kind == "flight" || slide.kind == "train" {
                    HStack(spacing: 5) {
                        Image(systemName: slide.kindSymbol)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(slide.airline.isEmpty ? slide.kindDisplayName : slide.airline)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        Text(slide.flightNo)
                            .font(.system(size: 13, weight: .bold, design: .monospaced))
                            .minimumScaleFactor(0.82)
                            .truncationMode(.middle)
                            .layoutPriority(1)
                            .foregroundStyle(accent)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(accent.opacity(0.18)))
                    }
                } else {
                    HStack(spacing: 5) {
                        Image(systemName: slide.kindSymbol)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(slide.cardHeading)
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.84))
                            .lineLimit(1)
                    }
                }

                Spacer(minLength: 6)

                let statusText = slide.cardStatus(stale: isStale)
                let pillFg = slide.urgent ? urgentColor : accent
                let pillBg = slide.urgent ? urgentColor.opacity(0.22) : accent.opacity(0.16)
                Text(statusText)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(pillFg)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2.5)
                    .background(Capsule().fill(pillBg))
                    .layoutPriority(1)

                if state.totalSlides > 1 {
                    HStack(spacing: 2.5) {
                        Button(intent: PrevLiveCardIntent()) {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 9, weight: .bold))
                                .frame(width: 22, height: 22)
                                .background(Circle().fill(.white.opacity(0.12)))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        Text("\(state.safeIndex + 1)/\(state.totalSlides)")
                            .font(.system(size: 10, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.75))

                        Button(intent: NextLiveCardIntent()) {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9, weight: .bold))
                                .frame(width: 22, height: 22)
                                .background(Circle().fill(.white.opacity(0.12)))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            ActivityCardBody(slide: slide, accent: accent, expanded: false, dense: dense)

            // 3. 统一 Footer 操作栏
            HStack(spacing: 7) {
                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Label("导航", systemImage: "location.north.fill")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 10)
                            .frame(minHeight: dense ? 23 : 27)
                            .background(Capsule().fill(.white.opacity(0.12)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        HStack(spacing: 3.5) {
                            Text(slide.compactAppLabel)
                                .minimumScaleFactor(0.8)
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 9.5, weight: .bold))
                        }
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(.black)
                        .lineLimit(1)
                        .padding(.horizontal, 10)
                        .frame(minHeight: dense ? 23 : 27)
                        .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 4)
                if slide.isBundle {
                    Text("点取件码查看详情")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.white.opacity(0.68))
                        .frame(minHeight: dense ? 23 : 27)
                }

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .minimumScaleFactor(0.85)
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 10)
                            .frame(minHeight: dense ? 23 : 27)
                            .background(
                                Capsule()
                                    .fill(doneFill)
                                    .overlay(Capsule().stroke(islandAccentColor("#10B981", opacity: 0.34), lineWidth: 0.8))
                            )
                    }
                    .buttonStyle(.plain)
                } else if !slide.isBundle {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 12, weight: .bold))
                            .minimumScaleFactor(0.85)
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 10)
                            .frame(minHeight: dense ? 23 : 27)
                            .background(
                                Capsule()
                                    .fill(doneFill)
                                    .overlay(Capsule().stroke(islandAccentColor("#10B981", opacity: 0.34), lineWidth: 0.8))
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 15)
        .padding(.vertical, dense ? 10 : 13)
    }
}
