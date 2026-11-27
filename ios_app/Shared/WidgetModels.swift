import Foundation

struct WidgetSnapshot: Codable, Equatable {
    let success: Bool
    let date: String
    let generatedAt: String?
    let tasks: [WidgetTaskItem]
    let habits: [WidgetHabitItem]
    let fitness: WidgetFitnessSummary

    enum CodingKeys: String, CodingKey {
        case success
        case date
        case generatedAt = "generated_at"
        case tasks
        case habits
        case fitness
    }

    var waterHabit: WidgetHabitItem? {
        habits.first { $0.name.contains("水") }
    }

    var normalHabits: [WidgetHabitItem] {
        guard let waterId = waterHabit?.id else { return habits }
        return habits.filter { $0.id != waterId }
    }

    static let placeholder = WidgetSnapshot(
        success: true,
        date: "2026-11-27",
        generatedAt: nil,
        tasks: [
            WidgetTaskItem(
                id: "demo-1",
                title: "英语听力与精读",
                date: "2026-11-27",
                startTime: "09:30",
                endTime: "10:15",
                time: "09:30",
                duration: 45,
                priority: "high",
                category: "学习",
                done: false,
                status: "pending"
            ),
            WidgetTaskItem(
                id: "demo-2",
                title: "健身房有氧训练",
                date: "2026-11-27",
                startTime: "19:00",
                endTime: "20:30",
                time: "19:00",
                duration: 90,
                priority: "medium",
                category: "运动",
                done: true,
                status: "done"
            )
        ],
        habits: [
            WidgetHabitItem(id: "h-water", name: "喝水", mode: "counter", target: 8, unit: "杯", icon: "sky", value: 6, done: false),
            WidgetHabitItem(id: "h-sport", name: "运动", mode: "check", target: 1, unit: "次", icon: "sage", value: 1, done: true),
            WidgetHabitItem(id: "h-eng", name: "英语", mode: "check", target: 1, unit: "次", icon: "coral", value: 1, done: true),
            WidgetHabitItem(id: "h-fin", name: "金融小故事", mode: "check", target: 1, unit: "次", icon: "amber", value: 0, done: false),
            WidgetHabitItem(id: "h-sleep", name: "睡觉", mode: "check", target: 1, unit: "次", icon: "lavender", value: 0, done: false)
        ],
        fitness: WidgetFitnessSummary(steps: 6420, burnCalories: 380, intakeCalories: 0, duration: 45, weight: nil, bodyFat: nil, synced: true)
    )
}

struct WidgetTaskItem: Codable, Identifiable, Equatable {
    let id: String
    let title: String
    let date: String?
    let startTime: String?
    let endTime: String?
    let time: String?
    let duration: Int?
    let priority: String?
    let category: String?
    let done: Bool
    let status: String?

    enum CodingKeys: String, CodingKey {
        case id, title, date, time, duration, priority, category, done, status
        case startTime = "start_time"
        case endTime = "end_time"
    }

    var displayTime: String {
        if let s = startTime, !s.isEmpty, let e = endTime, !e.isEmpty {
            return "\(s)–\(e)"
        }
        if let s = startTime, !s.isEmpty { return s }
        if let t = time, !t.isEmpty { return t }
        return "全天"
    }
}

struct WidgetHabitItem: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let mode: String?
    let target: Double
    let unit: String?
    let icon: String?
    let value: Double
    let done: Bool

    var formattedValue: String {
        value.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(value)) : String(format: "%.1f", value)
    }

    var formattedTarget: String {
        target.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(target)) : String(format: "%.1f", target)
    }
}

struct WidgetFitnessSummary: Codable, Equatable {
    let steps: Int
    let burnCalories: Int
    let intakeCalories: Int
    let duration: Int
    let weight: Double?
    let bodyFat: Double?
    let synced: Bool

    enum CodingKeys: String, CodingKey {
        case steps, duration, weight, synced
        case burnCalories = "burn_calories"
        case intakeCalories = "intake_calories"
        case bodyFat = "body_fat"
    }

    var stepsLabel: String {
        if steps >= 1000 {
            return String(format: "%.1fk", Double(steps) / 1000.0)
        }
        return "\(steps)"
    }
}
