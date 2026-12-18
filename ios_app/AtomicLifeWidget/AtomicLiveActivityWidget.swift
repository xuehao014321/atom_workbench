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
    if slide.kind == "food" || slide.kind == "queue" { return "AstroHeadWink" }
    return "AstroHead"
}

struct AtomicLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AtomicLiveActivityAttributes.self) { context in
            Group {
                if context.state.currentSlide.kind == "flight" {
                    FlightLockScreen(state: context.state)
                } else {
                    LiveActivityLockScreenView(state: context.state)
                }
            }
                .activityBackgroundTint(islandAccentColor("#0B101B", opacity: 0.92))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let slide = context.state.currentSlide
            let accent = islandAccentColor(slide.accentHex)
            let astroName = astroAssetName(for: slide)

            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        AstroIslandAvatar(assetName: astroName, size: 24)
                        if slide.kind == "flight" {
                            VStack(alignment: .leading, spacing: 0) {
                                Text(slide.airline.isEmpty ? "航班出行" : slide.airline)
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.72))
                                    .lineLimit(1)
                                Text(slide.flightNo)
                                    .font(.system(size: 13, weight: .bold, design: .rounded))
                                    .foregroundStyle(islandAccentColor("#7DD3FC"))
                                    .lineLimit(1)
                            }
                        } else if slide.kind == "train" {
                            VStack(alignment: .leading, spacing: 0) {
                                Text("铁路行程")
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.72))
                                Text(slide.flightNo)
                                    .font(.system(size: 13, weight: .bold, design: .rounded))
                                    .foregroundStyle(accent)
                                    .lineLimit(1)
                            }
                        } else {
                            VStack(alignment: .leading, spacing: 1) {
                                HStack(spacing: 4) {
                                    Image(systemName: slide.kindSymbol)
                                        .font(.system(size: 10.5, weight: .semibold))
                                        .foregroundStyle(accent)
                                    let leadLabel = (slide.kind == "food" || slide.kind == "queue") && !slide.title.isEmpty
                                        ? slide.title
                                        : slide.kindDisplayName
                                    Text(leadLabel)
                                        .font(.system(size: 11.5, weight: .bold))
                                        .foregroundStyle(.white.opacity(0.95))
                                        .lineLimit(1)
                                }
                                if slide.isBundle {
                                    Text("共 \(slide.count) 件待处理")
                                        .font(.system(size: 10, weight: .medium))
                                        .foregroundStyle(accent)
                                }
                            }
                        }
                    }
                    .padding(.leading, 2)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    HStack(spacing: 5) {
                        if slide.hasFutureCountdown, let target = slide.countdownDate {
                            Text(target, style: .timer)
                                .font(.system(size: 12, weight: .bold, design: .monospaced))
                                .foregroundStyle(accent)
                                .monospacedDigit()
                                .frame(minWidth: 42, alignment: .trailing)
                        } else if slide.kind == "flight" || slide.kind == "train" {
                            VStack(alignment: .trailing, spacing: 0) {
                                if !slide.eventDateLabel.isEmpty {
                                    Text(slide.eventDateLabel)
                                        .font(.system(size: 10.5, weight: .semibold))
                                        .foregroundStyle(.white.opacity(0.88))
                                        .lineLimit(1)
                                }
                                let rightBadge = !slide.ticketStatus.isEmpty ? slide.ticketStatus : slide.badgeText
                                if !rightBadge.isEmpty {
                                    Text(rightBadge)
                                        .font(.system(size: 9.5, weight: .bold))
                                        .foregroundStyle(islandAccentColor("#7DD3FC"))
                                        .lineLimit(1)
                                }
                            }
                        } else if slide.urgent {
                            Text("加急")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(islandAccentColor("#EF4444")))
                        } else if !slide.badgeText.isEmpty {
                            Text(slide.badgeText)
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(accent)
                                .lineLimit(1)
                        }

                        if context.state.totalSlides > 1 {
                            HStack(spacing: 3) {
                                Button(intent: PrevLiveCardIntent()) {
                                    Image(systemName: "chevron.up")
                                        .font(.system(size: 9.5, weight: .bold))
                                        .frame(width: 20, height: 20)
                                        .background(Circle().fill(.white.opacity(0.14)))
                                }
                                .buttonStyle(.plain)

                                Text("\(context.state.safeIndex + 1)/\(context.state.totalSlides)")
                                    .font(.system(size: 9.5, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(.white.opacity(0.78))

                                Button(intent: NextLiveCardIntent()) {
                                    Image(systemName: "chevron.down")
                                        .font(.system(size: 9.5, weight: .bold))
                                        .frame(width: 20, height: 20)
                                        .background(Circle().fill(.white.opacity(0.14)))
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    .padding(.trailing, 2)
                }

                DynamicIslandExpandedRegion(.bottom) {
                    IslandExpandedBottomView(slide: slide, accent: accent)
                }
            } compactLeading: {
                HStack(spacing: 3) {
                    AstroIslandAvatar(assetName: astroName, size: 22)
                    if slide.urgent {
                        Circle()
                            .fill(islandAccentColor("#FB7185"))
                            .frame(width: 5, height: 5)
                    }
                }
            } compactTrailing: {
                if slide.hasFutureCountdown, let target = slide.countdownDate,
                   target.timeIntervalSinceNow <= 90 * 60,
                   let gate = slide.nonEmptyMetrics.first(where: { $0.label == "登机口" || $0.label == "检票口" }),
                   gate.value.count <= 5 {
                    Text((gate.label == "登机口" ? "登" : "检") + gate.value)
                        .font(.system(size: 11.5, weight: .bold, design: .rounded))
                        .foregroundStyle(accent)
                        .lineLimit(1).minimumScaleFactor(0.7)
                        .frame(maxWidth: 48, alignment: .trailing)
                } else if slide.hasFutureCountdown, let target = slide.countdownDate {
                    Text(target, style: .timer)
                        .font(.system(size: 11.5, weight: .bold, design: .rounded))
                        .foregroundStyle(accent)
                        .monospacedDigit()
                        .frame(maxWidth: 48, alignment: .trailing)
                } else {
                    let routeCode = (slide.kind == "flight" || slide.kind == "train") && !slide.flightNo.isEmpty
                        ? slide.flightNo
                        : slide.primaryCode
                    let compactText = !routeCode.isEmpty
                        ? routeCode
                        : (!slide.badgeText.isEmpty ? slide.badgeText : slide.kindDisplayName)
                    let compactColor = (slide.kind == "flight" || slide.kind == "train")
                        ? islandAccentColor("#7DD3FC")
                        : accent
                    Text(compactText)
                        .font(.system(size: 12, weight: .bold, design: .rounded))
                        .foregroundStyle(compactColor)
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .frame(maxWidth: 62, alignment: .trailing)
                }
            } minimal: {
                ZStack(alignment: .bottomTrailing) {
                    AstroIslandAvatar(assetName: astroName, size: 22)
                    if slide.urgent {
                        Circle()
                            .fill(islandAccentColor("#FB7185"))
                            .frame(width: 5, height: 5)
                    }
                }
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

private struct IslandExpandedBottomView: View {
    let slide: LiveDeckSlide
    let accent: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            if slide.hasRoute {
                // 航旅 / 携程登机牌两层紧凑排版：上层航线起落时刻，下层预订号+胶囊按钮（绝不超高度被裁切）
                HStack(alignment: .center, spacing: 8) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(slide.departTimeText.isEmpty ? "--:--" : slide.departTimeText)
                            .font(.system(size: 20, weight: .bold, design: .rounded))
                            .foregroundStyle(.white)
                            .monospacedDigit()
                        Text(slide.routeFrom.isEmpty ? "出发" : slide.routeFrom)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.86))
                            .lineLimit(1)
                            .minimumScaleFactor(0.76)
                    }

                    VStack(spacing: 3) {
                        HStack(spacing: 4) {
                            Circle()
                                .fill(accent)
                                .frame(width: 4, height: 4)
                            Capsule()
                                .fill(accent.opacity(0.45))
                                .frame(height: 1.5)
                            Image(systemName: slide.kind == "flight" ? "airplane" : "tram.fill")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(islandAccentColor("#7DD3FC"))
                            Capsule()
                                .fill(accent.opacity(0.45))
                                .frame(height: 1.5)
                            Circle()
                                .fill(accent)
                                .frame(width: 4, height: 4)
                        }
                        Text(slide.durationText.isEmpty ? slide.flightNo : slide.durationText)
                            .font(.system(size: 10, weight: .medium))
                            .foregroundStyle(.white.opacity(0.72))
                            .lineLimit(1)
                    }
                    .frame(maxWidth: .infinity)

                    VStack(alignment: .trailing, spacing: 1) {
                        Text(slide.arriveTimeText.isEmpty ? "--:--" : slide.arriveTimeText)
                            .font(.system(size: 20, weight: .bold, design: .rounded))
                            .foregroundStyle(.white)
                            .monospacedDigit()
                        Text(slide.routeTo.isEmpty ? "到达" : slide.routeTo)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.86))
                            .lineLimit(1)
                            .minimumScaleFactor(0.76)
                    }
                }

                HStack(spacing: 6) {
                    if let first = slide.nonEmptyMetrics.first, first.label == "登机口" || first.label == "检票口" {
                        HStack(spacing: 3) {
                            Text(first.label)
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(.white.opacity(0.68))
                            Text(first.value)
                                .font(.system(size: 11.5, weight: .heavy, design: .monospaced))
                                .foregroundStyle(islandAccentColor("#7DD3FC"))
                        }
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(.white.opacity(0.10)))
                        ForEach(Array(slide.nonEmptyMetrics.dropFirst().prefix(slide.kind == "train" ? 2 : 1).enumerated()), id: \.offset) { _, extra in
                            Text(extra.label == "席位" ? extra.value : "\(extra.label) \(extra.value)")
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.80))
                                .lineLimit(1)
                        }
                    } else if let seatM = slide.nonEmptyMetrics.first(where: { $0.label == "席位" || $0.label == "座位" }) {
                        Text(seatM.label == "席位" ? seatM.value : "座位 \(seatM.value)")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.88))
                            .lineLimit(1)
                        if let trackM = slide.nonEmptyMetrics.first(where: { $0.label == "上车点" || $0.label == "候车室" }) {
                            Text("· \(trackM.value)")
                                .font(.system(size: 10.5, weight: .medium))
                                .foregroundStyle(.white.opacity(0.70))
                                .lineLimit(1)
                        }
                    } else if !slide.bookingRef.isEmpty {
                        HStack(spacing: 3) {
                            Text("预订号")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(.white.opacity(0.58))
                            Text(slide.bookingRef)
                                .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                                .foregroundStyle(.white.opacity(0.95))
                        }
                        .lineLimit(1)
                    } else if let first = slide.nonEmptyMetrics.first {
                        Text("\(first.label) \(first.value)")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.82))
                            .lineLimit(1)
                    }

                    if !slide.passenger.isEmpty {
                        Text("· \(slide.passenger)")
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(.white.opacity(0.62))
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }

                    Spacer(minLength: 4)

                    if let openURL = slide.openAppURL {
                        Link(destination: openURL) {
                            HStack(spacing: 3) {
                                Text(slide.compactAppLabel)
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 9.5, weight: .bold))
                            }
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(accent))
                        }
                    }

                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Image(systemName: "checkmark")
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 24, height: 24)
                            .background(Circle().fill(islandAccentColor("#10B981", opacity: 0.42)))
                    }
                    .buttonStyle(.plain)
                }
            } else {
                // 非航旅场景紧凑两层排版（确保底部操作栏完整露白不裁切）
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(slide.title)
                            .font(.system(size: 13.5, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        let islandSub = slide.cleanDetailLine.isEmpty ? slide.subtitle : slide.cleanDetailLine
                        if !islandSub.isEmpty && islandSub != slide.title {
                            Text(islandSub)
                                .font(.system(size: 11, weight: .medium))
                                .foregroundStyle(.white.opacity(0.68))
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 6)
                    if !slide.primaryCode.isEmpty {
                        Text(slide.primaryCode)
                            .font(.system(size: 15, weight: .heavy, design: .monospaced))
                            .foregroundStyle(accent)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(
                                RoundedRectangle(cornerRadius: 8, style: .continuous)
                                    .fill(accent.opacity(0.16))
                            )
                            .lineLimit(1)
                    }
                }

                HStack(spacing: 6) {
                    if let navURL = slide.navAppURL {
                        Link(destination: navURL) {
                            Label("导航", systemImage: "location.north.fill")
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(Capsule().fill(.white.opacity(0.14)))
                        }
                    }

                    if let openURL = slide.openAppURL {
                        Link(destination: openURL) {
                            HStack(spacing: 3) {
                                Text(slide.compactAppLabel)
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 9.5, weight: .bold))
                            }
                            .font(.system(size: 10.5, weight: .bold))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(Capsule().fill(accent))
                        }
                    }

                    Spacer(minLength: 2)

                    if slide.kind == "food" || slide.kind == "queue" {
                        Button(intent: RefreshLiveQueueIntent(cardId: slide.representativeId)) {
                            Image(systemName: "arrow.clockwise")
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 24, height: 24)
                                .background(Circle().fill(.white.opacity(0.14)))
                        }
                        .buttonStyle(.plain)
                    }

                    if slide.kind == "companion" {
                        Button(intent: DismissCompanionIntent()) {
                            Text("收起")
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.85))
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(Capsule().fill(.white.opacity(0.14)))
                        }
                        .buttonStyle(.plain)
                    } else {
                        Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                            Label("完成", systemImage: "checkmark")
                                .font(.system(size: 10.5, weight: .semibold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 9)
                                .padding(.vertical, 4)
                                .background(Capsule().fill(islandAccentColor("#10B981", opacity: 0.38)))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
        .padding(.horizontal, 4)
        .padding(.top, 2)
        .padding(.bottom, 4)
    }
}

private struct IslandMetricChip: View {
    let label: String
    let value: String

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label)
                .font(.system(size: 9, weight: .medium))
                .foregroundStyle(.white.opacity(0.55))
            Text(value)
                .font(.system(size: 11, weight: .bold, design: .monospaced))
                .foregroundStyle(.white.opacity(0.95))
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 7)
        .padding(.vertical, 4)
        .background(
            RoundedRectangle(cornerRadius: 7, style: .continuous)
                .fill(.white.opacity(0.08))
        )
    }
}

private struct LiveActivityLockScreenView: View {
    let state: AtomicLiveActivityAttributes.ContentState

    var body: some View {
        let slide = state.currentSlide
        let accent = islandAccentColor(slide.accentHex)

        VStack(alignment: .leading, spacing: 12) {
            // Top bar: Astro Boy mascot + Lightweight Scenario Title + Date / Timer / Pager
            HStack(spacing: 8) {
                AstroIslandAvatar(assetName: astroAssetName(for: slide), size: 24)

                if slide.kind == "flight" || slide.kind == "train" {
                    HStack(spacing: 6) {
                        Text(slide.airline.isEmpty ? slide.kindDisplayName : slide.airline)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white)
                            .lineLimit(1)
                        Text(slide.flightNo)
                            .font(.system(size: 11.5, weight: .bold, design: .monospaced))
                            .foregroundStyle(islandAccentColor("#7DD3FC"))
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(Capsule().fill(accent.opacity(0.18)))
                    }
                } else {
                    HStack(spacing: 5) {
                        Image(systemName: slide.kindSymbol)
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(accent)
                        Text(slide.kindDisplayName)
                            .font(.system(size: 12.5, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.76))
                    }
                }

                Spacer(minLength: 4)

                if slide.hasFutureCountdown, let target = slide.countdownDate {
                    HStack(spacing: 3) {
                        Image(systemName: "timer")
                            .font(.system(size: 10, weight: .semibold))
                        Text(target, style: .timer)
                            .font(.system(size: 12, weight: .bold, design: .monospaced))
                            .monospacedDigit()
                    }
                    .foregroundStyle(accent)
                } else if slide.kind == "flight" || slide.kind == "train" {
                    HStack(spacing: 5) {
                        if !slide.eventDateLabel.isEmpty {
                            Text(slide.eventDateLabel)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.82))
                        }
                        let statusTag = !slide.ticketStatus.isEmpty ? slide.ticketStatus : slide.badgeText
                        if !statusTag.isEmpty {
                            Text(statusTag)
                                .font(.system(size: 10.5, weight: .bold))
                                .foregroundStyle(islandAccentColor("#7DD3FC"))
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(.white.opacity(0.10)))
                        }
                    }
                } else if !slide.badgeText.isEmpty {
                    Text(slide.badgeText)
                        .font(.system(size: 11, weight: .bold))
                        .foregroundStyle(accent)
                }

                if state.totalSlides > 1 {
                    HStack(spacing: 4) {
                        Button(intent: PrevLiveCardIntent()) {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 10, weight: .bold))
                                .frame(width: 22, height: 22)
                                .background(Circle().fill(.white.opacity(0.12)))
                        }
                        .buttonStyle(.plain)

                        Text("\(state.safeIndex + 1)/\(state.totalSlides)")
                            .font(.system(size: 10, weight: .semibold, design: .monospaced))
                            .foregroundStyle(.white.opacity(0.75))

                        Button(intent: NextLiveCardIntent()) {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 10, weight: .bold))
                                .frame(width: 22, height: 22)
                                .background(Circle().fill(.white.opacity(0.12)))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }

            // Middle content by domain
            if slide.hasRoute {
                VStack(alignment: .leading, spacing: 9) {
                    HStack(alignment: .center, spacing: 8) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(slide.departTimeText.isEmpty ? "--:--" : slide.departTimeText)
                                .font(.system(size: 24, weight: .bold, design: .rounded))
                                .foregroundStyle(.white)
                                .monospacedDigit()
                            Text(slide.routeFrom.isEmpty ? "出发地" : slide.routeFrom)
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.88))
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                        }

                        Spacer(minLength: 4)

                        VStack(spacing: 4) {
                            HStack(spacing: 4) {
                                Circle()
                                    .fill(accent)
                                    .frame(width: 4, height: 4)
                                Capsule()
                                    .fill(accent.opacity(0.45))
                                    .frame(height: 1.5)
                                Image(systemName: slide.kind == "flight" ? "airplane" : "tram.fill")
                                    .font(.system(size: 13, weight: .bold))
                                    .foregroundStyle(islandAccentColor("#7DD3FC"))
                                Capsule()
                                    .fill(accent.opacity(0.45))
                                    .frame(height: 1.5)
                                Circle()
                                    .fill(accent)
                                    .frame(width: 4, height: 4)
                            }
                            .frame(minWidth: 68, maxWidth: 96)

                            Text(slide.durationText.isEmpty ? slide.flightNo : slide.durationText)
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(islandAccentColor("#7DD3FC"))
                                .lineLimit(1)
                        }

                        Spacer(minLength: 4)

                        VStack(alignment: .trailing, spacing: 2) {
                            Text(slide.arriveTimeText.isEmpty ? "--:--" : slide.arriveTimeText)
                                .font(.system(size: 24, weight: .bold, design: .rounded))
                                .foregroundStyle(.white)
                                .monospacedDigit()
                            Text(slide.routeTo.isEmpty ? "目的地" : slide.routeTo)
                                .font(.system(size: 12.5, weight: .semibold))
                                .foregroundStyle(.white.opacity(0.88))
                                .lineLimit(1)
                                .minimumScaleFactor(0.82)
                        }
                    }

                    // 零空横杠动态信息条：4项显示2x2核心宫格（火车含检票口/席位/站台/席别），3项显示三宫格，1-2项同步展示具体指标与预订号
                    let metrics = slide.nonEmptyMetrics
                    if metrics.count >= 4 {
                        VStack(spacing: 6) {
                            HStack(spacing: 6) {
                                IslandMetricChip(label: metrics[0].label, value: metrics[0].value)
                                IslandMetricChip(label: metrics[1].label, value: metrics[1].value)
                            }
                            HStack(spacing: 6) {
                                IslandMetricChip(label: metrics[2].label, value: metrics[2].value)
                                IslandMetricChip(label: metrics[3].label, value: metrics[3].value)
                            }
                        }
                    } else if metrics.count == 3 {
                        HStack(spacing: 6) {
                            ForEach(Array(metrics.enumerated()), id: \.offset) { _, m in
                                IslandMetricChip(label: m.label, value: m.value)
                            }
                        }
                    } else if !metrics.isEmpty {
                        HStack(spacing: 8) {
                            ForEach(Array(metrics.prefix(2).enumerated()), id: \.offset) { _, m in
                                IslandMetricChip(label: m.label, value: m.value)
                            }
                            if metrics.count == 1 && !slide.passenger.isEmpty {
                                IslandMetricChip(label: slide.kind == "train" ? "乘车人" : "出行人", value: slide.passenger)
                            }
                        }
                    } else if !slide.passenger.isEmpty || !slide.bookingRef.isEmpty {
                        HStack(spacing: 10) {
                            if !slide.passenger.isEmpty {
                                HStack(spacing: 4) {
                                    Text(slide.kind == "train" ? "乘车人" : "出行人")
                                        .font(.system(size: 10.5, weight: .medium))
                                        .foregroundStyle(.white.opacity(0.56))
                                    Text(slide.passenger)
                                        .font(.system(size: 12, weight: .bold))
                                        .foregroundStyle(.white.opacity(0.95))
                                }
                                .lineLimit(1)
                            }
                            Spacer(minLength: 4)
                            if !slide.bookingRef.isEmpty {
                                HStack(spacing: 4) {
                                    Text(slide.kind == "train" ? "取票号" : "预订号")
                                        .font(.system(size: 10.5, weight: .medium))
                                        .foregroundStyle(.white.opacity(0.56))
                                    Text(slide.bookingRef)
                                        .font(.system(size: 12, weight: .heavy, design: .monospaced))
                                        .foregroundStyle(islandAccentColor("#7DD3FC"))
                                }
                                .lineLimit(1)
                            }
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(
                            RoundedRectangle(cornerRadius: 9, style: .continuous)
                                .fill(.white.opacity(0.08))
                        )
                    }
                }
            } else if slide.isBundle && !slide.bundleItems.isEmpty {
                VStack(alignment: .leading, spacing: 7) {
                    Text(slide.title)
                        .font(.system(size: 15.5, weight: .bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)

                    ForEach(slide.bundleItems.prefix(4)) { sub in
                        HStack(spacing: 9) {
                            Text(sub.primaryCode)
                                .font(.system(size: 13, weight: .heavy, design: .monospaced))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3.5)
                                .background(
                                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                                        .fill(accent.opacity(0.15))
                                )

                            VStack(alignment: .leading, spacing: 1.5) {
                                Text(sub.title)
                                    .font(.system(size: 12.5, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .lineLimit(1)
                                if !sub.stationLabel.isEmpty {
                                    Text(sub.stationLabel)
                                        .font(.system(size: 10.5, weight: .medium))
                                        .foregroundStyle(.white.opacity(0.64))
                                        .lineLimit(1)
                                }
                            }

                            Spacer(minLength: 6)

                            Button(intent: CompleteLiveCardIntent(cardId: sub.id)) {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 17))
                                    .foregroundStyle(islandAccentColor("#10B981"))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6.5)
                        .background(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(.white.opacity(0.06))
                        )
                    }
                }
            } else {
                // 清爽苹果原生三层聚焦区：左标题(+去重单行补充)，右柔光大码，按场景补充高优指标芯片
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .center, spacing: 12) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(slide.title)
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(.white)
                                .lineLimit(2)
                                .minimumScaleFactor(0.88)
                            let detailLine = slide.cleanDetailLine
                            if !detailLine.isEmpty {
                                Text(detailLine)
                                    .font(.system(size: 12.5, weight: .regular))
                                    .foregroundStyle(.white.opacity(0.65))
                                    .lineLimit(1)
                            }
                        }

                        Spacer(minLength: 12)

                        if !slide.primaryCode.isEmpty {
                            Text(slide.primaryCode)
                                .font(.system(size: 20, weight: .heavy, design: .monospaced))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(
                                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                                        .fill(accent.opacity(0.14))
                                )
                                .lineLimit(1)
                                .minimumScaleFactor(0.75)
                        }
                    }

                    let subMetrics = slide.nonEmptyMetrics
                    if !subMetrics.isEmpty && slide.kind != "companion" {
                        HStack(spacing: 6) {
                            ForEach(Array(subMetrics.prefix(3).enumerated()), id: \.offset) { _, m in
                                IslandMetricChip(label: m.label, value: m.value)
                            }
                        }
                    }
                }
            }

            // Bottom Action Bar
            HStack(spacing: 8) {
                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Label("导航", systemImage: "location.north.fill")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.92))
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6.5)
                            .background(Capsule().fill(.white.opacity(0.11)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        HStack(spacing: 4) {
                            Text(slide.deepLinkLabel)
                            Image(systemName: "arrow.up.right")
                                .font(.system(size: 9.5, weight: .bold))
                        }
                        .font(.system(size: 11.5, weight: .bold))
                        .foregroundStyle(.black)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6.5)
                        .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 10)

                if slide.kind == "food" || slide.kind == "queue" {
                    Button(intent: RefreshLiveQueueIntent(cardId: slide.representativeId)) {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.9))
                            .frame(width: 28, height: 28)
                            .background(Circle().fill(.white.opacity(0.11)))
                    }
                    .buttonStyle(.plain)
                }

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Text("收起")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.85))
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6.5)
                            .background(Capsule().fill(.white.opacity(0.11)))
                    }
                    .buttonStyle(.plain)
                } else {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label("完成", systemImage: "checkmark")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(islandAccentColor("#6EE7B7"))
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6.5)
                            .background(Capsule().fill(islandAccentColor("#10B981", opacity: 0.20)))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 14)
    }
}

private struct FlightLockScreen: View {
    let state: AtomicLiveActivityAttributes.ContentState

    private func endpoint(_ time: String, _ airport: String, _ edge: HorizontalAlignment) -> some View {
        VStack(alignment: edge, spacing: 2) {
            Text(time.isEmpty ? "--:--" : time)
                .font(.system(size: 24, weight: .semibold, design: .rounded))
                .monospacedDigit()
            Text(airport.isEmpty ? "—" : airport)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.white.opacity(0.82))
        }
        .frame(maxWidth: .infinity, alignment: edge == .leading ? .leading : .trailing)
    }

    private func field(_ label: String, _ value: String) -> some View {
        HStack(spacing: 5) {
            Text(label).foregroundStyle(.white.opacity(0.64))
            Text(value.isEmpty ? "—" : value).fontWeight(.semibold)
        }
    }

    var body: some View {
        let slide = state.currentSlide
        let accent = islandAccentColor("#9CD5FF")
        let gate = slide.nonEmptyMetrics.first { $0.label == "登机口" }?.value ?? ""
        let seat = slide.nonEmptyMetrics.first { $0.label == "座位" }?.value ?? ""
        let boarding = slide.nonEmptyMetrics.first { $0.label == "登机时间" }?.value ?? ""
        let counter = slide.nonEmptyMetrics.first { $0.label == "值机" }?.value ?? ""
        let firstInfo = slide.nonEmptyMetrics.first { $0.label == "值机" || $0.label == "登机时间" }
        let showBoarding = firstInfo?.label == "登机时间" && !boarding.isEmpty
        VStack(spacing: 8) {
            HStack(spacing: 6) {
                AstroIslandAvatar(assetName: astroAssetName(for: slide), size: 17)
                Text(slide.airline.isEmpty ? "航班" : slide.airline)
                Text(slide.flightNo).foregroundStyle(accent).fontWeight(.bold)
                Spacer(minLength: 4)
                Text(slide.eventDateLabel).foregroundStyle(.white.opacity(0.8))
                if state.totalSlides > 1 {
                    Button(intent: PrevLiveCardIntent()) { Image(systemName: "chevron.left").frame(width: 20, height: 20) }
                        .accessibilityLabel("上一张")
                    Text("\(state.safeIndex + 1)/\(state.totalSlides)")
                    Button(intent: NextLiveCardIntent()) { Image(systemName: "chevron.right").frame(width: 20, height: 20) }
                        .accessibilityLabel("下一张")
                } else if slide.hasFutureCountdown, let target = slide.countdownDate {
                    Text(target, style: .timer).monospacedDigit().frame(maxWidth: 56).foregroundStyle(accent)
                } else {
                    Text(slide.ticketStatus.isEmpty ? slide.badgeText : slide.ticketStatus).foregroundStyle(accent)
                }
            }
            .font(.system(size: 12, weight: .medium))
            .buttonStyle(.plain)
            .frame(height: 20)

            HStack(spacing: 6) {
                endpoint(slide.departTimeText, slide.routeFrom, .leading)
                VStack(spacing: 4) {
                    HStack(spacing: 5) {
                        Capsule().frame(height: 1).opacity(0.4)
                        Image(systemName: "airplane").font(.system(size: 13))
                        Capsule().frame(height: 1).opacity(0.4)
                    }
                    if !slide.durationText.isEmpty {
                        Text(slide.durationText).font(.system(size: 10))
                    }
                }
                .foregroundStyle(accent)
                .frame(width: 76)
                endpoint(slide.arriveTimeText, slide.routeTo, .trailing)
            }

            HStack(spacing: 6) {
                field(showBoarding ? "登机时间" : "值机柜台", showBoarding ? boarding : counter)
                    .frame(maxWidth: .infinity, alignment: .leading)
                field("登机口", gate).frame(maxWidth: .infinity)
                field("座位", seat).frame(maxWidth: .infinity, alignment: .trailing)
            }
            .font(.system(size: 12))

            HStack(spacing: 10) {
                if let url = slide.navAppURL {
                    Link(destination: url) { Label("导航", systemImage: "location.fill").frame(height: 28) }
                }
                Spacer(minLength: 0)
                if let url = slide.openAppURL {
                    Link(destination: url) {
                        Text(slide.deepLinkLabel.isEmpty ? "打开行程" : slide.deepLinkLabel)
                            .padding(.horizontal, 14).frame(height: 28)
                            .background(Capsule().fill(accent)).foregroundStyle(.black)
                    }
                }
                Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                    Label("完成", systemImage: "checkmark").frame(height: 28)
                }
                .buttonStyle(.plain)
            }
            .font(.system(size: 12, weight: .semibold))
        }
        .lineLimit(1)
        .minimumScaleFactor(0.78)
        .foregroundStyle(.white)
        .padding(.horizontal, 18)
        .padding(.vertical, 11)
    }
}

