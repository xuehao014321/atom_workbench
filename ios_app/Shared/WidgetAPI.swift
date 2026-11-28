import Foundation

enum WidgetAPI {
    private static let cacheKey = "atomic_life_widget_snapshot_v1"

    static func loadCachedSnapshot() -> WidgetSnapshot? {
        guard let data = UserDefaults.standard.data(forKey: cacheKey) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }

    private static func saveCache(_ data: Data) {
        UserDefaults.standard.set(data, forKey: cacheKey)
    }

    static func saveSnapshot(_ snapshot: WidgetSnapshot) {
        if let encoded = try? JSONEncoder().encode(snapshot) {
            saveCache(encoded)
        }
    }

    /// 桌面点击瞬间先乐观更新本地缓存，保证 WidgetKit 毫秒级弹簧动画反馈，随后再与云端对齐
    static func applyOptimisticAction(_ command: String) {
        guard let current = loadCachedSnapshot() else { return }
        let parts = command.split(separator: ":", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { return }
        let action = parts[0]
        let targetId = parts[1]

        var nextTasks = current.tasks
        var nextHabits = current.habits

        if action == "toggle_task" {
            nextTasks = current.tasks.map { t in
                guard t.id == targetId else { return t }
                let nextDone = !t.done
                return WidgetTaskItem(
                    id: t.id, title: t.title, date: t.date,
                    startTime: t.startTime, endTime: t.endTime, time: t.time,
                    duration: t.duration, priority: t.priority, category: t.category,
                    done: nextDone, status: nextDone ? "done" : "pending"
                )
            }
        } else if action == "add_water" {
            nextHabits = current.habits.map { h in
                guard h.id == targetId || (targetId == "water" && h.name.contains("水")) else { return h }
                let step: Double = h.target >= 100 ? 250 : 1
                let nextVal = h.value + step
                return WidgetHabitItem(
                    id: h.id, name: h.name, mode: h.mode, target: h.target,
                    unit: h.unit, icon: h.icon, value: nextVal, done: nextVal >= h.target
                )
            }
        } else if action == "toggle_habit" {
            nextHabits = current.habits.map { h in
                guard h.id == targetId else { return h }
                let isCounter = (h.mode == "counter") || h.target > 1
                let nextVal: Double
                let nextDone: Bool
                if isCounter {
                    if h.value >= h.target {
                        nextVal = 0; nextDone = false
                    } else {
                        nextVal = min(h.target, h.value + 1)
                        nextDone = nextVal >= h.target
                    }
                } else {
                    nextDone = !h.done
                    nextVal = nextDone ? h.target : 0
                }
                return WidgetHabitItem(
                    id: h.id, name: h.name, mode: h.mode, target: h.target,
                    unit: h.unit, icon: h.icon, value: nextVal, done: nextDone
                )
            }
        }

        let updated = WidgetSnapshot(
            success: current.success,
            date: current.date,
            generatedAt: current.generatedAt,
            tasks: nextTasks,
            habits: nextHabits,
            fitness: current.fitness
        )
        saveSnapshot(updated)
    }

    static func fetchSnapshot() async -> WidgetSnapshot? {
        guard WidgetConfig.isTokenConfigured,
              let url = URL(string: "\(WidgetConfig.serverURL)/api/shortcut/widget") else {
            return loadCachedSnapshot()
        }

        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "GET"
        request.setValue("Bearer \(WidgetConfig.ingestToken)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                return loadCachedSnapshot()
            }
            let decoded = try JSONDecoder().decode(WidgetSnapshot.self, from: data)
            if decoded.success {
                saveCache(data)
                return decoded
            }
        } catch {
            // 网络波动时优雅回退到最近一次本地缓存
        }
        return loadCachedSnapshot()
    }

    @discardableResult
    static func performAction(_ command: String) async -> Bool {
        guard WidgetConfig.isTokenConfigured,
              let url = URL(string: "\(WidgetConfig.serverURL)/api/shortcut/widget-action") else {
            return false
        }

        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.setValue("Bearer \(WidgetConfig.ingestToken)", forHTTPHeaderField: "Authorization")
        request.setValue("text/plain; charset=utf-8", forHTTPHeaderField: "Content-Type")
        request.httpBody = command.data(using: .utf8)

        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) {
                return true
            }
        } catch {
            return false
        }
        return false
    }
}
