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
                        AstroIslandAvatar(assetName: astroName, size: 22)
                        VStack(alignment: .leading, spacing: 1.5) {
                            HStack(spacing: 4) {
                                Image(systemName: slide.kindSymbol)
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(accent)
                                let upperLabel = (slide.kind == "flight" && !slide.airline.isEmpty)
                                    ? slide.airline
                                    : (isFocusedParcel ? "快递取件 · 单件详情" : (slide.isBundle ? "\(slide.kindDisplayName) · \(slide.count)件" : slide.kindDisplayName))
                                Text(upperLabel)
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.68))
                                    .lineLimit(1)
                            }
                            let mainLead: String = {
                                if (slide.kind == "flight" || slide.kind == "train"), !slide.flightNo.isEmpty {
                                    return slide.flightNo
                                }
                                return slide.title.isEmpty ? slide.kindDisplayName : slide.title
                            }()
                            Text(mainLead)
                                .font(.system(size: 12.5, weight: .bold, design: .rounded))
                                .foregroundStyle(accent)
                                .lineLimit(1)
                        }
                    }
                    .padding(.leading, 4)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    let pillText = slide.resolvedStatusPillText(isStale: context.isStale)
                    let pillFg = slide.urgent ? urgentColor : accent
                    let pillBg = slide.urgent ? urgentColor.opacity(0.22) : accent.opacity(0.16)
                    Text(pillText)
                        .font(.system(size: 10.5, weight: .bold))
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
        let urgentColor = islandAccentColor("#FB7185")
        let doneFill = islandAccentColor("#10B981", opacity: 0.20)
        let doneText = islandAccentColor("#6EE7B7")

        VStack(alignment: .leading, spacing: 5) {
            if slide.hasRoute {
                HStack(alignment: .center, spacing: 8) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(slide.departTimeText.isEmpty ? "--:--" : slide.departTimeText)
                            .font(.system(size: 16.5, weight: .bold, design: .rounded))
                            .foregroundStyle(.white)
                            .monospacedDigit()
                        Text(slide.routeFrom.isEmpty ? "出发地" : slide.routeFrom)
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.82))
                            .lineLimit(1)
                            .minimumScaleFactor(0.76)
                    }

                    VStack(spacing: 2) {
                        HStack(spacing: 3.5) {
                            Circle()
                                .fill(accent)
                                .frame(width: 3.5, height: 3.5)
                            Capsule()
                                .fill(accent.opacity(0.45))
                                .frame(height: 1.5)
                            Image(systemName: slide.kindSymbol)
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundStyle(accent)
                            Capsule()
                                .fill(accent.opacity(0.45))
                                .frame(height: 1.5)
                            Circle()
                                .fill(accent)
                                .frame(width: 3.5, height: 3.5)
                        }
                        if !slide.durationText.isEmpty {
                            Text(slide.durationText)
                                .font(.system(size: 9.5, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.68))
                                .lineLimit(1)
                        }
                    }
                    .frame(maxWidth: .infinity)

                    VStack(alignment: .trailing, spacing: 1) {
                        Text(slide.arriveTimeText.isEmpty ? "--:--" : slide.arriveTimeText)
                            .font(.system(size: 16.5, weight: .bold, design: .rounded))
                            .foregroundStyle(.white)
                            .monospacedDigit()
                        Text(slide.routeTo.isEmpty ? "目的地" : slide.routeTo)
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.82))
                            .lineLimit(1)
                            .minimumScaleFactor(0.76)
                    }
                }

                let metrics = Array(slide.nonEmptyMetrics.prefix(3))
                if !metrics.isEmpty {
                    HStack(spacing: 5) {
                        ForEach(Array(metrics.enumerated()), id: \.offset) { _, m in
                            HStack(spacing: 4) {
                                Text(m.label)
                                    .font(.system(size: 9, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.56))
                                Text(m.value)
                                    .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                                    .foregroundStyle(.white.opacity(0.95))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.80)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 3)
                            .background(RoundedRectangle(cornerRadius: 6, style: .continuous).fill(.white.opacity(0.08)))
                        }
                    }
                }
            } else if slide.isBundle && !slide.bundleItems.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    Text("共 \(slide.count) 件待取 · 点码看单件")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)

                    HStack(spacing: 5) {
                        ForEach(slide.bundleItems.prefix(3)) { sub in
                            Button(intent: FocusParcelIntent(parcelId: sub.id)) {
                                Text(sub.primaryCode)
                                    .font(.system(size: 11.5, weight: .heavy, design: .monospaced))
                                    .foregroundStyle(accent)
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.76)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 3)
                                    .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(accent.opacity(0.16)))
                            }
                            .buttonStyle(.plain)
                        }
                        if slide.count > 3 {
                            Text("+\(slide.count - 3)件")
                                .font(.system(size: 11, weight: .bold, design: .rounded))
                                .foregroundStyle(.white.opacity(0.84))
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(RoundedRectangle(cornerRadius: 7, style: .continuous).fill(.white.opacity(0.10)))
                        }
                        Spacer(minLength: 0)
                    }
                }
            } else {
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(slide.title)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        let islandSub = slide.cleanDetailLine.isEmpty ? slide.subtitle : slide.cleanDetailLine
                        if !islandSub.isEmpty && islandSub != slide.title {
                            Text(islandSub)
                                .font(.system(size: 10.5, weight: .medium))
                                .foregroundStyle(.white.opacity(0.68))
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 6)
                    if slide.kind == "companion", !slide.primaryCode.isEmpty {
                        Text(slide.primaryCode)
                            .font(.system(size: 11.5, weight: .bold))
                            .foregroundStyle(islandAccentColor("#CBD5E1"))
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(accent.opacity(0.18)))
                            .lineLimit(1)
                    } else if !slide.primaryCode.isEmpty {
                        let codeFg = slide.urgent ? urgentColor : accent
                        let codeBg = slide.urgent ? urgentColor.opacity(0.20) : accent.opacity(0.16)
                        Text(slide.primaryCode)
                            .font(.system(size: 15, weight: .heavy, design: .monospaced))
                            .foregroundStyle(codeFg)
                            .lineLimit(1)
                            .minimumScaleFactor(0.72)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill(codeBg))
                    }
                }
            }

            HStack(spacing: 5) {
                if isFocusedParcel {
                    Button(intent: UnfocusParcelIntent()) {
                        Label("全部\(bundleCount)件", systemImage: "chevron.left")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3.5)
                            .background(Capsule().fill(.white.opacity(0.16)))
                    }
                    .buttonStyle(.plain)
                }

                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Image(systemName: "location.north.fill")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 22, height: 22)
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
                        .font(.system(size: 10.5, weight: .bold))
                        .foregroundStyle(.black)
                        .lineLimit(1)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 3.5)
                        .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 4)

                if totalSlides > 1 {
                    HStack(spacing: 2) {
                        Button(intent: PrevLiveCardIntent()) {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 8.5, weight: .bold))
                                .frame(width: 20, height: 20)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        Text("\(safeIndex + 1)/\(totalSlides)")
                            .font(.system(size: 9, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.78))

                        Button(intent: NextLiveCardIntent()) {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 8.5, weight: .bold))
                                .frame(width: 20, height: 20)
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
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 3.5)
                            .background(Capsule().fill(doneFill))
                    }
                    .buttonStyle(.plain)
                } else {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 3.5)
                            .background(Capsule().fill(doneFill))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 4)
        .padding(.top, 0)
        .padding(.bottom, 2)
    }
}

private struct IslandMetricChip: View {
    let label: String
    let value: String

    var body: some View {
        HStack(spacing: 5) {
            Text(label)
                .font(.system(size: 9.5, weight: .medium))
                .foregroundStyle(.white.opacity(0.56))
                .lineLimit(1)
            Text(value)
                .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                .foregroundStyle(.white.opacity(0.95))
                .lineLimit(1)
                .minimumScaleFactor(0.78)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(
            RoundedRectangle(cornerRadius: 7, style: .continuous)
                .fill(.white.opacity(0.08))
        )
    }
}

private struct ParcelGridCellView: View {
    let sub: LiveParcelSubItem
    let accent: Color

    var body: some View {
        HStack(spacing: 6) {
            Button(intent: FocusParcelIntent(parcelId: sub.id)) {
                VStack(alignment: .leading, spacing: 1.5) {
                    HStack(spacing: 3.5) {
                        Text(sub.primaryCode)
                            .font(.system(size: 13, weight: .heavy, design: .monospaced))
                            .foregroundStyle(accent)
                            .lineLimit(1)
                            .minimumScaleFactor(0.74)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 8.5, weight: .bold))
                            .foregroundStyle(.white.opacity(0.42))
                    }
                    let placeText = sub.stationLabel.isEmpty ? sub.title : sub.stationLabel
                    Text(placeText)
                        .font(.system(size: 9.5, weight: .medium))
                        .foregroundStyle(.white.opacity(0.68))
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            Button(intent: CompleteLiveCardIntent(cardId: sub.id)) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 16))
                    .foregroundStyle(islandAccentColor("#6EE7B7"))
                    .frame(width: 22, height: 22)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 5)
        .background(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(.white.opacity(0.07))
        )
    }
}

private struct LiveActivityLockScreenView: View {
    let state: AtomicLiveActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        let slide = state.effectiveSlide
        let isFocusedParcel = state.isFocusingParcel
        let bundleCount = state.currentSlide.count
        let accent = islandAccentColor(slide.accentHex)
        let urgentColor = islandAccentColor("#FB7185")
        let doneFill = islandAccentColor("#10B981", opacity: 0.20)
        let doneText = islandAccentColor("#6EE7B7")

        VStack(alignment: .leading, spacing: 7.5) {
            // 1. 统一 Header：头像 + 图标/主标识（聚焦单件时附返回全部按钮） | 唯一语义状态胶囊 + 翻页器
            HStack(spacing: 7) {
                AstroIslandAvatar(assetName: astroAssetName(for: slide), size: 19)

                if isFocusedParcel {
                    Button(intent: UnfocusParcelIntent()) {
                        HStack(spacing: 3) {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 9, weight: .bold))
                            Text("全部\(bundleCount)件")
                                .font(.system(size: 10.5, weight: .bold))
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
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(slide.airline.isEmpty ? slide.kindDisplayName : slide.airline)
                            .font(.system(size: 12.5, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        Text(slide.flightNo)
                            .font(.system(size: 10.5, weight: .bold, design: .monospaced))
                            .foregroundStyle(accent)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(accent.opacity(0.18)))
                    }
                } else {
                    HStack(spacing: 5) {
                        Image(systemName: slide.kindSymbol)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(slide.kindDisplayName)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.84))
                            .lineLimit(1)
                    }
                }

                Spacer(minLength: 6)

                let statusText = slide.resolvedStatusPillText(isStale: isStale)
                let pillFg = slide.urgent ? urgentColor : accent
                let pillBg = slide.urgent ? urgentColor.opacity(0.22) : accent.opacity(0.16)
                Text(statusText)
                    .font(.system(size: 10, weight: .bold))
                    .foregroundStyle(pillFg)
                    .lineLimit(1)
                    .minimumScaleFactor(0.85)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2.5)
                    .background(Capsule().fill(pillBg))

                if state.totalSlides > 1 {
                    HStack(spacing: 2.5) {
                        Button(intent: PrevLiveCardIntent()) {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 9, weight: .bold))
                                .frame(width: 20, height: 20)
                                .background(Circle().fill(.white.opacity(0.12)))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)

                        Text("\(state.safeIndex + 1)/\(state.totalSlides)")
                            .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.75))

                        Button(intent: NextLiveCardIntent()) {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 9, weight: .bold))
                                .frame(width: 20, height: 20)
                                .background(Circle().fill(.white.opacity(0.12)))
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // 2. 统一 Body：控高在 iOS 160pt 硬边界安全区内（留白舒适、绝不上下裁切）
            if slide.hasRoute {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .center, spacing: 8) {
                        VStack(alignment: .leading, spacing: 1.5) {
                            Text(slide.departTimeText.isEmpty ? "--:--" : slide.departTimeText)
                                .font(.system(size: 19.5, weight: .bold, design: .rounded))
                                .foregroundStyle(.white)
                                .monospacedDigit()
                            Text(slide.routeFrom.isEmpty ? "出发地" : slide.routeFrom)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.84))
                                .lineLimit(1)
                                .minimumScaleFactor(0.78)
                        }

                        Spacer(minLength: 4)

                        VStack(spacing: 2.5) {
                            HStack(spacing: 4) {
                                Circle()
                                    .fill(accent)
                                    .frame(width: 3.5, height: 3.5)
                                Capsule()
                                    .fill(accent.opacity(0.45))
                                    .frame(height: 1.5)
                                Image(systemName: slide.kindSymbol)
                                    .font(.system(size: 12, weight: .bold))
                                    .foregroundStyle(accent)
                                Capsule()
                                    .fill(accent.opacity(0.45))
                                    .frame(height: 1.5)
                                Circle()
                                    .fill(accent)
                                    .frame(width: 3.5, height: 3.5)
                            }
                            .frame(minWidth: 64, maxWidth: 92)

                            if !slide.durationText.isEmpty {
                                Text(slide.durationText)
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(.white.opacity(0.68))
                                    .lineLimit(1)
                            }
                        }

                        Spacer(minLength: 4)

                        VStack(alignment: .trailing, spacing: 1.5) {
                            Text(slide.arriveTimeText.isEmpty ? "--:--" : slide.arriveTimeText)
                                .font(.system(size: 19.5, weight: .bold, design: .rounded))
                                .foregroundStyle(.white)
                                .monospacedDigit()
                            Text(slide.routeTo.isEmpty ? "目的地" : slide.routeTo)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.84))
                                .lineLimit(1)
                                .minimumScaleFactor(0.78)
                        }
                    }

                    let metrics = Array(slide.nonEmptyMetrics.prefix(3))
                    if !metrics.isEmpty {
                        HStack(spacing: 6) {
                            ForEach(Array(metrics.enumerated()), id: \.offset) { _, m in
                                IslandMetricChip(label: m.label, value: m.value)
                            }
                        }
                    } else if !slide.passenger.isEmpty || !slide.bookingRef.isEmpty {
                        HStack(spacing: 6) {
                            if !slide.passenger.isEmpty {
                                IslandMetricChip(label: slide.kind == "train" ? "乘车人" : "出行人", value: slide.passenger)
                            }
                            if !slide.bookingRef.isEmpty {
                                IslandMetricChip(label: slide.kind == "train" ? "取票号" : "预订号", value: slide.bookingRef)
                            }
                        }
                    }
                }
            } else if slide.isBundle && !slide.bundleItems.isEmpty {
                // 多件快递 2×2 紧凑呼吸网格：前 4 件完整显示且严格控制在 160pt 内
                let visibleItems = slide.count > 4 ? Array(slide.bundleItems.prefix(3)) : Array(slide.bundleItems.prefix(4))
                VStack(alignment: .leading, spacing: 6) {
                    if visibleItems.count <= 2 {
                        HStack(spacing: 7) {
                            ForEach(visibleItems) { sub in
                                ParcelGridCellView(sub: sub, accent: accent)
                            }
                        }
                    } else {
                        HStack(spacing: 7) {
                            ParcelGridCellView(sub: visibleItems[0], accent: accent)
                            ParcelGridCellView(sub: visibleItems[1], accent: accent)
                        }
                        HStack(spacing: 7) {
                            ParcelGridCellView(sub: visibleItems[2], accent: accent)
                            if visibleItems.count >= 4 {
                                ParcelGridCellView(sub: visibleItems[3], accent: accent)
                            } else {
                                HStack(spacing: 5) {
                                    Text("+\(slide.count - 3) 件")
                                        .font(.system(size: 13, weight: .heavy, design: .rounded))
                                        .foregroundStyle(.white.opacity(0.90))
                                    Text("在 App 查看")
                                        .font(.system(size: 9.5, weight: .medium))
                                        .foregroundStyle(.white.opacity(0.58))
                                        .lineLimit(1)
                                }
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 5)
                                .background(
                                    RoundedRectangle(cornerRadius: 9, style: .continuous)
                                        .fill(.white.opacity(0.05))
                                )
                            }
                        }
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 6.5) {
                    HStack(alignment: .center, spacing: 10) {
                        VStack(alignment: .leading, spacing: 2.5) {
                            Text(slide.title)
                                .font(.system(size: 14.5, weight: .bold))
                                .foregroundStyle(.white)
                                .lineLimit(1)
                                .minimumScaleFactor(0.85)
                            if !slide.cleanDetailLine.isEmpty {
                                Text(slide.cleanDetailLine)
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.68))
                                    .lineLimit(1)
                            }
                        }

                        Spacer(minLength: 8)

                        if slide.kind == "companion", !slide.primaryCode.isEmpty {
                            Text(slide.primaryCode)
                                .font(.system(size: 11.5, weight: .bold))
                                .foregroundStyle(islandAccentColor("#CBD5E1"))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(Capsule().fill(accent.opacity(0.18)))
                                .lineLimit(1)
                        } else if !slide.primaryCode.isEmpty {
                            let codeFg = slide.urgent ? urgentColor : accent
                            let codeBg = slide.urgent ? urgentColor.opacity(0.20) : accent.opacity(0.14)
                            Text(slide.primaryCode)
                                .font(.system(size: 17.5, weight: .heavy, design: .monospaced))
                                .foregroundStyle(codeFg)
                                .lineLimit(1)
                                .minimumScaleFactor(0.70)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(codeBg))
                        }
                    }

                    let subMetrics = Array(slide.nonEmptyMetrics.prefix(3))
                    if !subMetrics.isEmpty {
                        HStack(spacing: 6) {
                            ForEach(Array(subMetrics.enumerated()), id: \.offset) { _, m in
                                IslandMetricChip(label: m.label, value: m.value)
                            }
                        }
                    }
                }
            }

            // 3. 统一 Footer 操作栏
            HStack(spacing: 7) {
                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Label("导航", systemImage: "location.north.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4.5)
                            .background(Capsule().fill(.white.opacity(0.12)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        HStack(spacing: 3.5) {
                            Text(slide.compactAppLabel)
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 9.5, weight: .bold))
                        }
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(.black)
                        .lineLimit(1)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 4.5)
                        .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 4)

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Label(slide.doneButtonLabel, systemImage: "checkmark")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4.5)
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
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(doneText)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 4.5)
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
        .padding(.horizontal, 15)
        .padding(.vertical, 10)
    }
}
