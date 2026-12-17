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
            LiveActivityLockScreenView(state: context.state)
                .activityBackgroundTint(islandAccentColor("#0B101B", opacity: 0.92))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            let slide = context.state.currentSlide
            let accent = islandAccentColor(slide.accentHex)
            let astroName = astroAssetName(for: slide)

            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        AstroIslandAvatar(assetName: astroName, size: 28)
                        VStack(alignment: .leading, spacing: 1) {
                            HStack(spacing: 4) {
                                Image(systemName: slide.kindSymbol)
                                    .font(.system(size: 10, weight: .semibold))
                                    .foregroundStyle(accent)
                                Text(slide.kindDisplayName)
                                    .font(.system(size: 11, weight: .semibold))
                                    .foregroundStyle(.white.opacity(0.92))
                            }
                            if slide.isBundle {
                                Text("共 \(slide.count) 件待处理")
                                    .font(.system(size: 10, weight: .medium))
                                    .foregroundStyle(accent)
                            }
                        }
                    }
                    .padding(.leading, 2)
                }

                DynamicIslandExpandedRegion(.trailing) {
                    HStack(spacing: 6) {
                        if slide.hasFutureCountdown, let target = slide.countdownDate {
                            Text(target, style: .timer)
                                .font(.system(size: 12, weight: .bold, design: .monospaced))
                                .foregroundStyle(accent)
                                .monospacedDigit()
                                .frame(minWidth: 42, alignment: .trailing)
                        } else if slide.urgent {
                            Text("加急")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(Capsule().fill(islandAccentColor("#EF4444")))
                        }

                        if context.state.totalSlides > 1 {
                            HStack(spacing: 3) {
                                Button(intent: PrevLiveCardIntent()) {
                                    Image(systemName: "chevron.up")
                                        .font(.system(size: 10, weight: .bold))
                                        .frame(width: 22, height: 22)
                                        .background(Circle().fill(.white.opacity(0.14)))
                                }
                                .buttonStyle(.plain)

                                Text("\(context.state.safeIndex + 1)/\(context.state.totalSlides)")
                                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(.white.opacity(0.78))

                                Button(intent: NextLiveCardIntent()) {
                                    Image(systemName: "chevron.down")
                                        .font(.system(size: 10, weight: .bold))
                                        .frame(width: 22, height: 22)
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
                    AstroIslandAvatar(assetName: astroName, size: 23)
                    Circle()
                        .fill(accent)
                        .frame(width: 5, height: 5)
                }
            } compactTrailing: {
                if slide.hasFutureCountdown, let target = slide.countdownDate {
                    Text(target, style: .timer)
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundStyle(accent)
                        .monospacedDigit()
                        .frame(maxWidth: 46, alignment: .trailing)
                } else {
                    let compactText = !slide.primaryCode.isEmpty
                        ? slide.primaryCode
                        : (!slide.badgeText.isEmpty ? slide.badgeText : slide.kindDisplayName)
                    Text(compactText)
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                        .foregroundStyle(accent)
                        .lineLimit(1)
                        .frame(maxWidth: 56, alignment: .trailing)
                }
            } minimal: {
                ZStack(alignment: .bottomTrailing) {
                    AstroIslandAvatar(assetName: astroName, size: 22)
                    Circle()
                        .fill(accent)
                        .frame(width: 5, height: 5)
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
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(slide.title)
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)
                    if !slide.subtitle.isEmpty {
                        Text(slide.subtitle)
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(.white.opacity(0.72))
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 4)
                if !slide.primaryCode.isEmpty {
                    Text(slide.primaryCode)
                        .font(.system(size: 14, weight: .heavy, design: .monospaced))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 4)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(accent.opacity(0.24))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                                        .stroke(accent.opacity(0.55), lineWidth: 1)
                                )
                        )
                        .lineLimit(1)
                }
            }

            if !slide.metric1Label.isEmpty {
                HStack(spacing: 6) {
                    IslandMetricChip(label: slide.metric1Label, value: slide.metric1Value)
                    IslandMetricChip(label: slide.metric2Label, value: slide.metric2Value)
                    IslandMetricChip(label: slide.metric3Label, value: slide.metric3Value)
                }
            }

            HStack(spacing: 6) {
                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Label("导航", systemImage: "location.north.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(Capsule().fill(.white.opacity(0.14)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        Label(slide.deepLinkLabel, systemImage: "arrow.up.right.square.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 2)

                if slide.kind == "food" || slide.kind == "queue" {
                    Button(intent: RefreshLiveQueueIntent(cardId: slide.representativeId)) {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 26, height: 26)
                            .background(Circle().fill(.white.opacity(0.14)))
                    }
                    .buttonStyle(.plain)
                }

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Text("收起")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.85))
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(Capsule().fill(.white.opacity(0.14)))
                    }
                    .buttonStyle(.plain)
                } else {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label("完成", systemImage: "checkmark")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(Capsule().fill(islandAccentColor("#10B981", opacity: 0.35)))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.top, 2)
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

        VStack(alignment: .leading, spacing: 10) {
            // Top bar: Astro Boy mascot + Domain Tag + Countdown / Page switcher
            HStack(spacing: 8) {
                AstroIslandAvatar(assetName: astroAssetName(for: slide), size: 30)

                HStack(spacing: 4) {
                    Image(systemName: slide.kindSymbol)
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(accent)
                    Text(slide.kindDisplayName)
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(.white)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 3)
                .background(Capsule().fill(accent.opacity(0.18)))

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
            if (slide.kind == "train" || slide.kind == "flight") && !slide.routeFrom.isEmpty && !slide.routeTo.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .center) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(slide.routeFrom)
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(.white)
                            if !slide.departTimeText.isEmpty {
                                Text(slide.departTimeText)
                                    .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(accent)
                            }
                        }

                        Spacer()

                        VStack(spacing: 2) {
                            Image(systemName: slide.kind == "flight" ? "airplane" : "tram.fill")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(accent)
                            Text(slide.primaryCode)
                                .font(.system(size: 11, weight: .bold, design: .monospaced))
                                .foregroundStyle(.white.opacity(0.85))
                        }

                        Spacer()

                        VStack(alignment: .trailing, spacing: 2) {
                            Text(slide.routeTo)
                                .font(.system(size: 16, weight: .bold))
                                .foregroundStyle(.white)
                            if !slide.arriveTimeText.isEmpty {
                                Text(slide.arriveTimeText)
                                    .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(.white.opacity(0.72))
                            }
                        }
                    }

                    HStack(spacing: 6) {
                        IslandMetricChip(label: slide.metric1Label, value: slide.metric1Value)
                        IslandMetricChip(label: slide.metric2Label, value: slide.metric2Value)
                        IslandMetricChip(label: slide.metric3Label, value: slide.metric3Value)
                    }
                }
            } else if slide.isBundle && !slide.bundleItems.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text(slide.title)
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(.white)
                        .lineLimit(1)

                    ForEach(slide.bundleItems.prefix(4)) { sub in
                        HStack(spacing: 8) {
                            Text(sub.primaryCode)
                                .font(.system(size: 13, weight: .heavy, design: .monospaced))
                                .foregroundStyle(accent)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 3)
                                .background(
                                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                                        .fill(accent.opacity(0.16))
                                )

                            VStack(alignment: .leading, spacing: 1) {
                                Text(sub.title)
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .lineLimit(1)
                                if !sub.stationLabel.isEmpty {
                                    Text(sub.stationLabel)
                                        .font(.system(size: 10, weight: .medium))
                                        .foregroundStyle(.white.opacity(0.65))
                                        .lineLimit(1)
                                }
                            }

                            Spacer(minLength: 4)

                            Button(intent: CompleteLiveCardIntent(cardId: sub.id)) {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 17))
                                    .foregroundStyle(islandAccentColor("#10B981"))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 5)
                        .background(
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .fill(.white.opacity(0.06))
                        )
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .center, spacing: 10) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(slide.title)
                                .font(.system(size: 15, weight: .bold))
                                .foregroundStyle(.white)
                                .lineLimit(1)
                            if !slide.subtitle.isEmpty {
                                Text(slide.subtitle)
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(.white.opacity(0.75))
                                    .lineLimit(2)
                            }
                        }

                        Spacer(minLength: 6)

                        if !slide.primaryCode.isEmpty {
                            Text(slide.primaryCode)
                                .font(.system(size: 18, weight: .black, design: .monospaced))
                                .foregroundStyle(.white)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(
                                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                                        .fill(accent.opacity(0.24))
                                        .overlay(
                                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                                .stroke(accent.opacity(0.6), lineWidth: 1)
                                        )
                                )
                                .lineLimit(1)
                        }
                    }

                    if !slide.metric1Label.isEmpty {
                        HStack(spacing: 6) {
                            IslandMetricChip(label: slide.metric1Label, value: slide.metric1Value)
                            IslandMetricChip(label: slide.metric2Label, value: slide.metric2Value)
                            IslandMetricChip(label: slide.metric3Label, value: slide.metric3Value)
                        }
                    }
                }
            }

            // Bottom Action Bar
            HStack(spacing: 8) {
                if let navURL = slide.navAppURL {
                    Link(destination: navURL) {
                        Label(slide.navLabel.isEmpty ? "导航" : slide.navLabel, systemImage: "location.north.fill")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(.white.opacity(0.14)))
                    }
                }

                if let openURL = slide.openAppURL {
                    Link(destination: openURL) {
                        Label(slide.deepLinkLabel, systemImage: "arrow.up.right.square.fill")
                            .font(.system(size: 11, weight: .bold))
                            .foregroundStyle(.black)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(accent))
                    }
                }

                Spacer(minLength: 4)

                if slide.kind == "food" || slide.kind == "queue" {
                    Button(intent: RefreshLiveQueueIntent(cardId: slide.representativeId)) {
                        Label("刷新", systemImage: "arrow.clockwise")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(.white.opacity(0.14)))
                    }
                    .buttonStyle(.plain)
                }

                if slide.kind == "companion" {
                    Button(intent: DismissCompanionIntent()) {
                        Text("收起")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white.opacity(0.85))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(.white.opacity(0.14)))
                    }
                    .buttonStyle(.plain)
                } else {
                    Button(intent: CompleteLiveCardIntent(cardId: slide.representativeId)) {
                        Label("已完成", systemImage: "checkmark")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(islandAccentColor("#10B981", opacity: 0.32)))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }
}
