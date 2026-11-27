import WidgetKit
import SwiftUI
import AppIntents

struct AtomicLifeEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
    let isConfigured: Bool
}

struct AtomicLifeProvider: TimelineProvider {
    func placeholder(in context: Context) -> AtomicLifeEntry {
        AtomicLifeEntry(date: Date(), snapshot: .placeholder, isConfigured: true)
    }

    func getSnapshot(in context: Context, completion: @escaping (AtomicLifeEntry) -> Void) {
        if context.isPreview {
            completion(AtomicLifeEntry(date: Date(), snapshot: .placeholder, isConfigured: true))
            return
        }
        Task {
            let snap = await WidgetAPI.fetchSnapshot() ?? .placeholder
            completion(AtomicLifeEntry(date: Date(), snapshot: snap, isConfigured: WidgetConfig.isTokenConfigured))
        }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<AtomicLifeEntry>) -> Void) {
        Task {
            let snap = await WidgetAPI.fetchSnapshot() ?? .placeholder
            let entry = AtomicLifeEntry(date: Date(), snapshot: snap, isConfigured: WidgetConfig.isTokenConfigured)
            let nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date().addingTimeInterval(900)
            completion(Timeline(entries: [entry], policy: .after(nextRefresh)))
        }
    }
}

// MARK: - 温润陶瓷白 / 深空磨砂双色板
private struct WidgetPalette {
    let isDark: Bool

    var bgTop: Color { isDark ? Color(hex: 0x121318) : Color(hex: 0xFBF9F5) }
    var bgBottom: Color { isDark ? Color(hex: 0x0C0D11) : Color(hex: 0xF4F0E8) }
    var surface: Color { isDark ? Color(hex: 0x1B1D25, opacity: 0.94) : Color(hex: 0xFFFFFF, opacity: 0.94) }
    var surfaceSoft: Color { isDark ? Color(hex: 0x161820, opacity: 0.80) : Color(hex: 0xF2EEE6, opacity: 0.80) }
    var border: Color { isDark ? Color(hex: 0x2B2E3B, opacity: 0.85) : Color(hex: 0xE6DFD3, opacity: 0.90) }
    var divider: Color { isDark ? Color(hex: 0x262936, opacity: 0.85) : Color(hex: 0xDED6C8, opacity: 0.75) }

    var ink: Color { isDark ? Color(hex: 0xF6F5F1) : Color(hex: 0x191816) }
    var inkSub: Color { isDark ? Color(hex: 0x9A9DA9) : Color(hex: 0x6E6A63) }
    var inkMute: Color { isDark ? Color(hex: 0x5E6270) : Color(hex: 0xA49F96) }

    var coral: Color { isDark ? Color(hex: 0xFF7A5C) : Color(hex: 0xF26444) }
    var coralTint: Color { coral.opacity(isDark ? 0.16 : 0.12) }
    var aqua: Color { isDark ? Color(hex: 0x38BDF8) : Color(hex: 0x0EA5E9) }
    var aquaTint: Color { aqua.opacity(isDark ? 0.16 : 0.12) }
    var mint: Color { isDark ? Color(hex: 0x34D399) : Color(hex: 0x10B981) }
    var mintTint: Color { mint.opacity(isDark ? 0.16 : 0.13) }
    var amber: Color { isDark ? Color(hex: 0xFBBF24) : Color(hex: 0xD97706) }
    var amberTint: Color { amber.opacity(isDark ? 0.16 : 0.12) }
    var lavender: Color { isDark ? Color(hex: 0xA78BFA) : Color(hex: 0x8B5CF6) }
    var rose: Color { isDark ? Color(hex: 0xFB7185) : Color(hex: 0xF43F5E) }
    var track: Color { isDark ? Color(hex: 0x272A36) : Color(hex: 0xE8E3D9) }

    func habitColor(_ token: String?, done: Bool) -> Color {
        if done { return mint }
        switch (token ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "sage", "mint", "green": return mint
        case "sky", "blue", "aqua": return aqua
        case "coral", "orange": return coral
        case "amber", "gold", "yellow": return amber
        case "lavender", "purple": return lavender
        case "rose", "pink", "red": return rose
        default: return amber
        }
    }
}

private extension Color {
    init(hex: UInt32, opacity: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(.sRGB, red: r, green: g, blue: b, opacity: opacity)
    }
}

// MARK: - 主视图
struct AtomicLifeWidgetEntryView: View {
    @Environment(\.widgetFamily) private var family
    @Environment(\.colorScheme) private var colorScheme
    let entry: AtomicLifeEntry

    private var isDark: Bool {
        if WidgetConfig.themePreference == "light" { return false }
        if WidgetConfig.themePreference == "dark" { return true }
        return colorScheme == .dark
    }

    private var palette: WidgetPalette { WidgetPalette(isDark: isDark) }
    private var openAppURL: URL { URL(string: WidgetConfig.appURLScheme)! }

    var body: some View {
        Group {
            if !entry.isConfigured {
                noticeView
            } else if family == .systemMedium {
                mediumView
            } else {
                largeView
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .widgetURL(openAppURL)
        .containerBackground(for: .widget) {
            LinearGradient(
                colors: [palette.bgTop, palette.bgBottom],
                startPoint: .top,
                endPoint: .bottom
            )
        }
    }

    // MARK: - 顶部日期 + 健康活力胶囊（点击直接打开本地日常集 App）
    private var headerView: some View {
        let now = entry.date
        let cal = Calendar.current
        let day = String(format: "%02d", cal.component(.day, from: now))
        let month = cal.component(.month, from: now)
        let weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]
        let weekday = weekdays[max(0, min(6, cal.component(.weekday, from: now) - 1))]
        let pendingCount = entry.snapshot.tasks.filter { !$0.done }.count

        return Link(destination: openAppURL) {
            HStack(alignment: .center, spacing: 7) {
                Text(day)
                    .font(.system(size: 27, weight: .heavy, design: .rounded))
                    .foregroundStyle(palette.ink)

                VStack(alignment: .leading, spacing: 1.5) {
                    HStack(spacing: 5) {
                        Text(weekday)
                            .font(.system(size: 12, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.ink)
                        Text("日常集 ↗")
                            .font(.system(size: 8.5, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.coral)
                            .padding(.horizontal, 5)
                            .padding(.vertical, 1.5)
                            .background(palette.coralTint, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                    }
                    Text("\(month)月 · \(pendingCount) 待办")
                        .font(.system(size: 9.5, weight: .medium, design: .rounded))
                        .foregroundStyle(palette.inkSub)
                }

                Spacer(minLength: 4)

                HStack(spacing: 6) {
                    Text("🔥\(entry.snapshot.fitness.burnCalories)")
                        .font(.system(size: 10.5, weight: .bold, design: .rounded))
                        .foregroundStyle(entry.snapshot.fitness.burnCalories > 0 ? palette.coral : palette.inkMute)
                    Text("👟\(entry.snapshot.fitness.stepsLabel)")
                        .font(.system(size: 10.5, weight: .bold, design: .rounded))
                        .foregroundStyle(entry.snapshot.fitness.steps > 0 ? palette.ink : palette.inkMute)
                }
                .padding(.horizontal, 9)
                .padding(.vertical, 5)
                .background(palette.surface, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 13, style: .continuous)
                        .stroke(palette.border, lineWidth: 1)
                )
            }
        }
    }

    // MARK: - Large 4×4 布局（左日程原地打勾 + 右喝水 + 完整 4 个常规习惯 = 5 习惯全显示）
    private var largeView: some View {
        let tasks = entry.snapshot.tasks
        let doneTasks = tasks.filter { $0.done }.count
        let nextPendingIdx = tasks.firstIndex { !$0.done }

        let allHabits = entry.snapshot.habits
        let doneHabits = allHabits.filter { $0.done }.count
        let water = entry.snapshot.waterHabit
        let normalHabits = Array(entry.snapshot.normalHabits.prefix(4))

        return VStack(spacing: 9) {
            headerView

            HStack(alignment: .top, spacing: 9) {
                // 左栏：今日日程
                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text("TODAY · 日程")
                            .font(.system(size: 9.5, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.inkMute)
                        Spacer()
                        Text(tasks.isEmpty ? "留白" : "\(doneTasks)/\(tasks.count)")
                            .font(.system(size: 9.5, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.coral)
                    }

                    if tasks.isEmpty {
                        emptyTaskCard
                    } else {
                        ForEach(Array(tasks.prefix(4).enumerated()), id: \.element.id) { idx, task in
                            taskRowButton(task: task, isCurrentFocus: idx == nextPendingIdx)
                        }
                        if tasks.count <= 2 {
                            Spacer(minLength: 4)
                            calmFooterCard(allDone: tasks.allSatisfy { $0.done })
                        }
                    }
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)

                Rectangle()
                    .fill(palette.divider)
                    .frame(width: 1)
                    .padding(.vertical, 2)

                // 右栏：喝水胶囊 + 4 个常规习惯（共 5 习惯全显）+ 底部打开 App 条
                VStack(alignment: .leading, spacing: 5.5) {
                    HStack {
                        Text("PULSE · 习惯")
                            .font(.system(size: 9.5, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.inkMute)
                        Spacer()
                        Text("\(doneHabits)/\(allHabits.count)")
                            .font(.system(size: 9.5, weight: .bold, design: .rounded))
                            .foregroundStyle(palette.mint)
                    }

                    waterCapsuleButton(water: water)

                    ForEach(normalHabits) { habit in
                        habitPillButton(habit: habit)
                    }

                    Spacer(minLength: 2)
                    footerOpenAppBar
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            }
        }
    }

    // MARK: - Medium 4×2 紧凑布局
    private var mediumView: some View {
        let pendingTasks = Array(entry.snapshot.tasks.filter { !$0.done }.prefix(2))
        let water = entry.snapshot.waterHabit
        let firstHabit = entry.snapshot.normalHabits.first

        return VStack(spacing: 7) {
            headerView
            HStack(alignment: .top, spacing: 9) {
                VStack(spacing: 5) {
                    if pendingTasks.isEmpty {
                        calmFooterCard(allDone: true)
                    } else {
                        ForEach(Array(pendingTasks.enumerated()), id: \.element.id) { idx, task in
                            taskRowButton(task: task, isCurrentFocus: idx == 0)
                        }
                    }
                }
                .frame(maxWidth: .infinity)

                VStack(spacing: 5) {
                    waterCapsuleButton(water: water)
                    if let firstHabit {
                        habitPillButton(habit: firstHabit)
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
    }

    // MARK: - 原地交互组件（AppIntent Button）
    private func taskRowButton(task: WidgetTaskItem, isCurrentFocus: Bool) -> some View {
        Button(intent: ToggleTaskIntent(taskId: task.id)) {
            HStack(spacing: 6.5) {
                Circle()
                    .fill(task.done ? palette.mint : (isCurrentFocus ? palette.coral : palette.inkMute))
                    .frame(width: 6.5, height: 6.5)

                VStack(alignment: .leading, spacing: 1.5) {
                    Text(task.title)
                        .font(.system(size: 11, weight: .bold, design: .rounded))
                        .foregroundStyle(task.done ? palette.inkMute : palette.ink)
                        .strikethrough(task.done, color: palette.inkMute)
                        .lineLimit(1)
                    Text(task.duration != nil ? "\(task.displayTime) · \(task.duration!)m" : task.displayTime)
                        .font(.system(size: 8.5, weight: .medium, design: .rounded))
                        .foregroundStyle(isCurrentFocus ? palette.coral : palette.inkSub)
                        .lineLimit(1)
                }

                Spacer(minLength: 2)

                Text(task.done ? "✓" : "○")
                    .font(.system(size: 11, weight: .bold, design: .rounded))
                    .foregroundStyle(task.done ? palette.mint : (isCurrentFocus ? palette.coral : palette.inkMute))
            }
            .padding(.horizontal, 8.5)
            .padding(.vertical, 6.5)
            .background(task.done ? palette.surfaceSoft : palette.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(isCurrentFocus ? palette.coral : palette.border, lineWidth: isCurrentFocus ? 1.2 : 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func waterCapsuleButton(water: WidgetHabitItem?) -> some View {
        let cur = water?.value ?? 0
        let tgt = max(1, water?.target ?? 8)
        let pct = min(1.0, max(0.0, cur / tgt))
        let label = water != nil ? "\(water!.formattedValue)/\(water!.formattedTarget) +" : "0/8 +"

        return Button(intent: AddWaterIntent(habitId: water?.id ?? "water")) {
            VStack(spacing: 5.5) {
                HStack {
                    Text("💧 喝水")
                        .font(.system(size: 10.5, weight: .bold, design: .rounded))
                        .foregroundStyle(palette.ink)
                    Spacer()
                    Text(label)
                        .font(.system(size: 8.5, weight: .bold, design: .rounded))
                        .foregroundStyle(palette.aqua)
                        .padding(.horizontal, 5.5)
                        .padding(.vertical, 1.5)
                        .background(palette.aquaTint, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
                }

                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(palette.track)
                        Capsule()
                            .fill(pct >= 1.0 ? palette.mint : palette.aqua)
                            .frame(width: max(pct > 0 ? 7 : 0, geo.size.width * pct))
                    }
                }
                .frame(height: 6.5)
            }
            .padding(.horizontal, 9)
            .padding(.vertical, 7)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .stroke(palette.border, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private func habitPillButton(habit: WidgetHabitItem) -> some View {
        let rawIcon = (habit.icon ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let isColorToken = rawIcon.isEmpty || rawIcon.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil

        return Button(intent: ToggleHabitIntent(habitId: habit.id)) {
            HStack(spacing: 6) {
                if isColorToken {
                    Circle()
                        .fill(palette.habitColor(rawIcon, done: habit.done))
                        .frame(width: 6.5, height: 6.5)
                } else {
                    Text(rawIcon)
                        .font(.system(size: 10.5))
                }

                Text(habit.name)
                    .font(.system(size: 10.5, weight: .bold, design: .rounded))
                    .foregroundStyle(habit.done ? palette.inkMute : palette.ink)
                    .lineLimit(1)

                Spacer(minLength: 2)

                Text(habit.done ? "✓" : "\(habit.formattedValue)/\(habit.formattedTarget)")
                    .font(.system(size: 8.5, weight: .bold, design: .rounded))
                    .foregroundStyle(habit.done ? palette.mint : palette.amber)
                    .padding(.horizontal, 5.5)
                    .padding(.vertical, 1.5)
                    .background(habit.done ? palette.mintTint : palette.amberTint, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
            }
            .padding(.horizontal, 8.5)
            .padding(.vertical, 5)
            .background(habit.done ? palette.surfaceSoft : palette.surface, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .stroke(palette.border, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
    }

    private var emptyTaskCard: some View {
        Link(destination: openAppURL) {
            VStack(alignment: .leading, spacing: 4) {
                Text("🫧")
                    .font(.system(size: 18))
                Text("今日留白")
                    .font(.system(size: 12, weight: .bold, design: .rounded))
                    .foregroundStyle(palette.ink)
                Text("轻点打开日常集添加日程 ↗")
                    .font(.system(size: 9.5, weight: .medium, design: .rounded))
                    .foregroundStyle(palette.inkSub)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(palette.surface, in: RoundedRectangle(cornerRadius: 13, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 13, style: .continuous)
                    .stroke(palette.border, lineWidth: 1)
            )
        }
    }

    private func calmFooterCard(allDone: Bool) -> some View {
        Link(destination: openAppURL) {
            VStack(alignment: .leading, spacing: 2.5) {
                Text(allDone ? "✨ 今日日程已完成" : "🫧 留白时段")
                    .font(.system(size: 10.5, weight: .bold, design: .rounded))
                    .foregroundStyle(allDone ? palette.mint : palette.inkSub)
                Text(allDone ? "轻点打开日常集规划明日 ↗" : "轻点这里添加新日程 ↗")
                    .font(.system(size: 8.5, weight: .medium, design: .rounded))
                    .foregroundStyle(palette.inkMute)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 9.5)
            .padding(.vertical, 8.5)
            .background(palette.surfaceSoft, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(palette.border, lineWidth: 1)
            )
        }
    }

    private var footerOpenAppBar: some View {
        let hour = Calendar.current.component(.hour, from: entry.date)
        let isNight = hour >= 22 || hour < 5
        let emoji = isNight ? "🌙" : (entry.snapshot.fitness.synced ? "🍏" : "✨")
        let text: String = {
            if isNight { return "23:30 前入睡 · 打开" }
            if entry.snapshot.fitness.duration > 0 { return "运动 \(entry.snapshot.fitness.duration)m · 打开" }
            return "打开日常集"
        }()

        return Link(destination: openAppURL) {
            HStack(spacing: 5) {
                Text(emoji).font(.system(size: 10.5))
                Text(text)
                    .font(.system(size: 9, weight: .medium, design: .rounded))
                    .foregroundStyle(palette.inkSub)
                    .lineLimit(1)
                Spacer(minLength: 2)
                Text("↗")
                    .font(.system(size: 9.5, weight: .bold, design: .rounded))
                    .foregroundStyle(palette.inkMute)
            }
            .padding(.horizontal, 8.5)
            .padding(.vertical, 5)
            .background(palette.surfaceSoft, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 11, style: .continuous)
                    .stroke(palette.border, lineWidth: 1)
            )
        }
    }

    private var noticeView: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("🫧 请先填写 Token")
                .font(.system(size: 15, weight: .bold, design: .rounded))
                .foregroundStyle(palette.ink)
            Text("在 Xcode 的 Shared/WidgetConfig.swift 中将 ingestToken 替换为你的 FINANCE_INGEST_TOKEN 后重新运行即可。")
                .font(.system(size: 11, design: .rounded))
                .foregroundStyle(palette.inkSub)
        }
        .padding(14)
        .background(palette.surface, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

struct AtomicLifeWidget: Widget {
    let kind: String = "AtomicLifeWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: AtomicLifeProvider()) { entry in
            AtomicLifeWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("日常集 · 今日看板")
        .description("在桌面直接勾选日程、喝水与习惯打卡，不跳转 App。")
        .supportedFamilies([.systemLarge, .systemMedium])
        .contentMarginsDisabled()
    }
}
