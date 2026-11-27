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
