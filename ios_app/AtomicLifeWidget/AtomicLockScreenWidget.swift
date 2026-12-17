import SwiftUI
import WidgetKit

struct AtomicLockScreenWidget: Widget {
    let kind: String = "AtomicLockScreenWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: AtomicLifeProvider()) { entry in
            AtomicLockScreenEntryView(entry: entry)
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("日常集锁屏摘要")
        .description("在锁屏时钟下方一目了然查看取件码、取餐号与今日待办进度")
        .supportedFamilies([
            .accessoryRectangular,
            .accessoryInline,
            .accessoryCircular
        ])
    }
}

private struct AtomicLockScreenEntryView: View {
    @Environment(\.widgetFamily) private var family
    let entry: AtomicLifeEntry

    var body: some View {
        let summaries = entry.snapshot.lockScreenSummary
        let pendingTasks = entry.snapshot.tasks.filter { !$0.done }
        let totalTasks = entry.snapshot.tasks.count
        let doneTasks = totalTasks - pendingTasks.count
        let water = entry.snapshot.waterHabit

        switch family {
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                if !summaries.isEmpty {
                    ForEach(Array(summaries.prefix(2).enumerated()), id: \.offset) { _, line in
                        Text(line)
                            .font(.system(size: 12, weight: .semibold))
                            .lineLimit(1)
                            .widgetAccentable()
                    }
                    if summaries.count == 1, let firstTask = pendingTasks.first {
                        Text("⏳ \(firstTask.displayTime) \(firstTask.title)")
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                } else if let firstTask = pendingTasks.first {
                    Text("日常集 · 今日待办 \(pendingTasks.count) 项")
                        .font(.system(size: 11, weight: .bold))
                        .widgetAccentable()
                    Text("⏳ \(firstTask.displayTime) \(firstTask.title)")
                        .font(.system(size: 12, weight: .semibold))
                        .lineLimit(1)
                    if let water {
                        Text("💧 喝水 \(water.formattedValue)/\(water.formattedTarget)\(water.unit ?? "杯")")
                            .font(.system(size: 10))
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                } else {
                    Text("日常集 · 今日任务已清零")
                        .font(.system(size: 12, weight: .bold))
                        .widgetAccentable()
                    Text("👣 步数 \(entry.snapshot.fitness.stepsLabel) · 保持节奏")
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)

        case .accessoryInline:
            if let first = summaries.first {
                Text(first)
            } else if let firstTask = pendingTasks.first {
                Text("⏳ \(firstTask.title)")
            } else {
                Text("日常集 · 已完成 \(doneTasks)/\(max(1, totalTasks))")
            }

        case .accessoryCircular:
            let totalHabits = entry.snapshot.habits.count
            let doneHabits = entry.snapshot.habits.filter { $0.done }.count
            let denom = max(1, totalTasks + totalHabits)
            let ratio = min(1.0, Double(doneTasks + doneHabits) / Double(denom))
            Gauge(value: ratio) {
                Text("日常")
                    .font(.system(size: 9, weight: .bold))
            } currentValueLabel: {
                if !entry.snapshot.liveDeck.isEmpty {
                    Text("\(entry.snapshot.liveDeck.count)岛")
                        .font(.system(size: 11, weight: .bold, design: .monospaced))
                } else {
                    Text("\(doneTasks + doneHabits)/\(denom)")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                }
            }
            .gaugeStyle(.accessoryCircular)
            .widgetAccentable()

        @unknown default:
            EmptyView()
        }
    }
}
