import Foundation

struct WidgetSnapshot: Codable, Equatable {
    let success: Bool
    let date: String
    let generatedAt: String?
    let tasks: [WidgetTaskItem]
    let habits: [WidgetHabitItem]
    let fitness: WidgetFitnessSummary
    let liveCards: [WidgetLiveCard]
    let liveDeck: [WidgetLiveDeckItem]
    let lockScreenSummary: [String]

    enum CodingKeys: String, CodingKey {
        case success
        case date
        case generatedAt = "generated_at"
        case tasks
        case habits
        case fitness
        case liveCards = "live_cards"
        case liveDeck = "live_deck"
        case lockScreenSummary = "lock_screen_summary"
    }

    init(
        success: Bool,
        date: String,
        generatedAt: String?,
        tasks: [WidgetTaskItem],
        habits: [WidgetHabitItem],
        fitness: WidgetFitnessSummary,
        liveCards: [WidgetLiveCard] = [],
        liveDeck: [WidgetLiveDeckItem] = [],
        lockScreenSummary: [String] = []
    ) {
        self.success = success
        self.date = date
        self.generatedAt = generatedAt
        self.tasks = tasks
        self.habits = habits
        self.fitness = fitness
        self.liveCards = liveCards
        self.liveDeck = liveDeck
        self.lockScreenSummary = lockScreenSummary
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        success = try c.decode(Bool.self, forKey: .success)
        date = try c.decode(String.self, forKey: .date)
        generatedAt = try c.decodeIfPresent(String.self, forKey: .generatedAt)
        tasks = try c.decodeIfPresent([WidgetTaskItem].self, forKey: .tasks) ?? []
        habits = try c.decodeIfPresent([WidgetHabitItem].self, forKey: .habits) ?? []
        fitness = try c.decodeIfPresent(WidgetFitnessSummary.self, forKey: .fitness)
            ?? WidgetFitnessSummary(steps: 0, burnCalories: 0, intakeCalories: 0, duration: 0, weight: nil, bodyFat: nil, synced: false)
        liveCards = try c.decodeIfPresent([WidgetLiveCard].self, forKey: .liveCards) ?? []
        liveDeck = try c.decodeIfPresent([WidgetLiveDeckItem].self, forKey: .liveDeck) ?? []
        lockScreenSummary = try c.decodeIfPresent([String].self, forKey: .lockScreenSummary) ?? []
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
        date: "2026-12-17",
        generatedAt: nil,
        tasks: [
            WidgetTaskItem(
                id: "demo-1",
                title: "英语听力与精读",
                date: "2026-12-17",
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
                date: "2026-12-17",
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
        fitness: WidgetFitnessSummary(steps: 6420, burnCalories: 380, intakeCalories: 0, duration: 45, weight: nil, bodyFat: nil, synced: true),
        liveCards: [],
        liveDeck: [
            WidgetLiveDeckItem(
                id: "demo-food",
                representativeId: "demo-food",
                kind: "food",
                isBundle: false,
                count: 1,
                title: "霸王茶姬(万达店)",
                subtitle: "伯牙绝弦(少冰) · 自取台",
                primaryCode: "A086",
                badgeText: "待取餐",
                stateLabel: "请凭码取餐",
                urgent: false,
                tier: "P1",
                eventTime: nil,
                countdownTarget: nil,
                deepLink: "weixin://",
                deepLinkLabel: "打开微信",
                navLink: "",
                navLabel: "",
                trackUrl: "",
                accentHex: "#FB923C",
                dataMode: "snapshot",
                phase: "active_code",
                countdownMode: "none",
                compactTrailingText: "A086",
                nextPhaseAt: nil,
                staleTrailingText: nil,
                refreshable: false,
                capturedAtLabel: nil,
                hideOnIsland: false,
                endTime: nil,
                details: nil,
                items: nil
            )
        ],
        lockScreenSummary: [
            "📦 菜鸟驿站(南门3号店) · 3-2-1048 (+1件)",
            "🧋 霸王茶姬(万达店) · A086 · 待取餐"
        ]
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

struct TravelMetric: Codable, Equatable, Hashable, Sendable {
    let label: String
    let value: String
}

struct WidgetLiveCardDetails: Codable, Equatable, Hashable, Sendable {
    let stationName: String?
    let location: String?
    let cabinetInfo: String?
    let courier: String?
    let pickupStatus: String?
    let packageCount: Int?
    let brand: String?
    let storeName: String?
    let pickupSpot: String?
    let items: String?
    let itemCount: Int?
    let cupsAhead: Int?
    let waitMinutes: Int?
    let estimatedPickupTime: String?
    let statusText: String?
    let orderNo: String?
    let restaurant: String?
    let queueNo: String?
    let currentCallingNo: String?
    let tableType: String?
    let tablesAhead: Int?
    let trainNo: String?
    let fromStation: String?
    let toStation: String?
    let departTime: String?
    let arriveTime: String?
    let duration: String?
    let checkInGate: String?
    let waitingRoom: String?
    let platformTrack: String?
    let carriage: String?
    let seat: String?
    let seatClass: String?
    let flightNo: String?
    let airline: String?
    let fromAirport: String?
    let fromTerminal: String?
    let toAirport: String?
    let toTerminal: String?
    let boardingTime: String?
    let boardingGate: String?
    let checkinCounter: String?
    let checkinCutoffTime: String?
    let baggageCarousel: String?
    let cabinClass: String?
    let bookingRef: String?
    let passenger: String?
    let ticketStatus: String?
    let flightMetrics: [TravelMetric]?
    let isCheckedIn: Bool?
    let islandVisibleAt: String?
    let venue: String?
    let hall: String?
    let validUntil: String?
    let subtype: String?
    let entryStatus: String?
    let ticketCount: Int?
    let usageRules: String?
    let voucherStatus: String?
    let remainingCount: Int?
    let dosage: String?
    let timingNote: String?
    let platform: String?
    let eventDate: String?
    let eventDateLabel: String?
    let startTime: String?
    let scheduleTime: String?
    let foodStatus: String?
    let codeType: String?
    let endTime: String?
    let ticketPrice: String?
    let discountLabel: String?

    enum CodingKeys: String, CodingKey {
        case location, courier, brand, items, restaurant, carriage, seat, airline, duration, passenger, venue, hall, subtype, dosage, platform
        case pickupStatus = "pickup_status"
        case packageCount = "package_count"
        case storeName = "store_name"
        case pickupSpot = "pickup_spot"
        case itemCount = "item_count"
        case seatClass = "seat_class"
        case stationName = "station_name"
        case cabinetInfo = "cabinet_info"
        case cupsAhead = "cups_ahead"
        case waitMinutes = "wait_minutes"
        case estimatedPickupTime = "estimated_pickup_time"
        case statusText = "status_text"
        case orderNo = "order_no"
        case queueNo = "queue_no"
        case currentCallingNo = "current_calling_no"
        case tableType = "table_type"
        case tablesAhead = "tables_ahead"
        case trainNo = "train_no"
        case fromStation = "from_station"
        case toStation = "to_station"
        case departTime = "depart_time"
        case arriveTime = "arrive_time"
        case checkInGate = "check_in_gate"
        case waitingRoom = "waiting_room"
        case platformTrack = "platform_track"
        case flightNo = "flight_no"
        case fromAirport = "from_airport"
        case fromTerminal = "from_terminal"
        case toAirport = "to_airport"
        case toTerminal = "to_terminal"
        case boardingTime = "boarding_time"
        case boardingGate = "boarding_gate"
        case checkinCounter = "checkin_counter"
        case checkinCutoffTime = "checkin_cutoff_time"
        case baggageCarousel = "baggage_carousel"
        case cabinClass = "cabin_class"
        case bookingRef = "booking_ref"
        case ticketStatus = "ticket_status"
        case flightMetrics = "flight_metrics"
        case isCheckedIn = "is_checked_in"
        case islandVisibleAt = "island_visible_at"
        case validUntil = "valid_until"
        case entryStatus = "entry_status"
        case ticketCount = "ticket_count"
        case usageRules = "usage_rules"
        case voucherStatus = "voucher_status"
        case remainingCount = "remaining_count"
        case timingNote = "timing_note"
        case eventDate = "event_date"
        case eventDateLabel = "event_date_label"
        case startTime = "start_time"
        case scheduleTime = "schedule_time"
        case foodStatus = "food_status"
        case codeType = "code_type"
        case endTime = "end_time"
        case ticketPrice = "ticket_price"
        case discountLabel = "discount_label"
    }
}

struct WidgetLiveBundleSubItem: Codable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let title: String
    let subtitle: String?
    let primaryCode: String
    let badgeText: String?
    let deepLink: String?
    let deepLinkLabel: String?
    let navLink: String?
    let details: WidgetLiveCardDetails?

    enum CodingKeys: String, CodingKey {
        case id, title, subtitle, details
        case primaryCode = "primary_code"
        case badgeText = "badge_text"
        case deepLink = "deep_link"
        case deepLinkLabel = "deep_link_label"
        case navLink = "nav_link"
    }
}

struct WidgetLiveDeckItem: Codable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let representativeId: String?
    let kind: String
    let isBundle: Bool?
    let count: Int?
    let title: String
    let subtitle: String?
    let primaryCode: String
    let badgeText: String?
    let stateLabel: String?
    let urgent: Bool?
    let tier: String?
    let eventTime: String?
    let countdownTarget: String?
    let deepLink: String?
    let deepLinkLabel: String?
    let navLink: String?
    let navLabel: String?
    let trackUrl: String?
    let accentHex: String?
    let dataMode: String?
    let phase: String?
    let countdownMode: String?
    let compactTrailingText: String?
    let nextPhaseAt: String?
    let staleTrailingText: String?
    let refreshable: Bool?
    let capturedAtLabel: String?
    let hideOnIsland: Bool?
    let endTime: String?
    let details: WidgetLiveCardDetails?
    let items: [WidgetLiveBundleSubItem]?

    init(
        id: String,
        representativeId: String?,
        kind: String,
        isBundle: Bool?,
        count: Int?,
        title: String,
        subtitle: String?,
        primaryCode: String,
        badgeText: String?,
        stateLabel: String?,
        urgent: Bool?,
        tier: String?,
        eventTime: String?,
        countdownTarget: String?,
        deepLink: String?,
        deepLinkLabel: String?,
        navLink: String?,
        navLabel: String?,
        trackUrl: String?,
        accentHex: String? = nil,
        dataMode: String? = nil,
        phase: String? = nil,
        countdownMode: String? = nil,
        compactTrailingText: String? = nil,
        nextPhaseAt: String? = nil,
        staleTrailingText: String? = nil,
        refreshable: Bool? = nil,
        capturedAtLabel: String? = nil,
        hideOnIsland: Bool? = nil,
        endTime: String? = nil,
        details: WidgetLiveCardDetails?,
        items: [WidgetLiveBundleSubItem]?
    ) {
        self.id = id
        self.representativeId = representativeId
        self.kind = kind
        self.isBundle = isBundle
        self.count = count
        self.title = title
        self.subtitle = subtitle
        self.primaryCode = primaryCode
        self.badgeText = badgeText
        self.stateLabel = stateLabel
        self.urgent = urgent
        self.tier = tier
        self.eventTime = eventTime
        self.countdownTarget = countdownTarget
        self.deepLink = deepLink
        self.deepLinkLabel = deepLinkLabel
        self.navLink = navLink
        self.navLabel = navLabel
        self.trackUrl = trackUrl
        self.accentHex = accentHex
        self.dataMode = dataMode
        self.phase = phase
        self.countdownMode = countdownMode
        self.compactTrailingText = compactTrailingText
        self.nextPhaseAt = nextPhaseAt
        self.staleTrailingText = staleTrailingText
        self.refreshable = refreshable
        self.capturedAtLabel = capturedAtLabel
        self.hideOnIsland = hideOnIsland
        self.endTime = endTime
        self.details = details
        self.items = items
    }

    enum CodingKeys: String, CodingKey {
        case id, kind, count, title, subtitle, urgent, tier, phase, refreshable, details, items
        case representativeId = "representative_id"
        case isBundle = "is_bundle"
        case primaryCode = "primary_code"
        case badgeText = "badge_text"
        case stateLabel = "state_label"
        case eventTime = "event_time"
        case endTime = "end_time"
        case countdownTarget = "countdown_target"
        case deepLink = "deep_link"
        case deepLinkLabel = "deep_link_label"
        case navLink = "nav_link"
        case navLabel = "nav_label"
        case trackUrl = "track_url"
        case accentHex = "accent_hex"
        case dataMode = "data_mode"
        case countdownMode = "countdown_mode"
        case compactTrailingText = "compact_trailing_text"
        case nextPhaseAt = "next_phase_at"
        case staleTrailingText = "stale_trailing_text"
        case capturedAtLabel = "captured_at_label"
        case hideOnIsland = "hide_on_island"
    }
}

struct WidgetLiveCard: Codable, Equatable, Hashable, Identifiable, Sendable {
    let id: String
    let kind: String
    let status: String?
    let title: String
    let subtitle: String?
    let primaryCode: String
    let badgeText: String?
    let stateLabel: String?
    let urgent: Bool?
    let eventTime: String?
    let deepLink: String?
    let deepLinkLabel: String?
    let navLink: String?
    let navLabel: String?
    let trackUrl: String?
    let details: WidgetLiveCardDetails?

    enum CodingKeys: String, CodingKey {
        case id, kind, status, title, subtitle, urgent, details
        case primaryCode = "primary_code"
        case badgeText = "badge_text"
        case stateLabel = "state_label"
        case eventTime = "event_time"
        case deepLink = "deep_link"
        case deepLinkLabel = "deep_link_label"
        case navLink = "nav_link"
        case navLabel = "nav_label"
        case trackUrl = "track_url"
    }
}

extension WidgetLiveDeckItem {
    var travelStart: Date? {
        guard kind == "flight" || kind == "train" else { return nil }
        if let start = AtomicDateParser.parseISO(details?.islandVisibleAt) { return start }
        // Old server snapshots don't contain the display threshold.
        guard let departure = AtomicDateParser.parseISO(eventTime) else { return nil }
        if kind == "flight" { return departure.addingTimeInterval(-86400) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 8 * 3600)!
        return calendar.startOfDay(for: departure)
    }

    var isVisibleNow: Bool {
        guard kind == "flight" || kind == "train" else { return !(hideOnIsland ?? false) }
        guard let start = travelStart, start <= Date() else { return false }
        if let end = AtomicDateParser.parseISO(endTime), end.timeIntervalSinceNow < -3600 { return false }
        return true
    }
}

enum AtomicDateParser {
    private static let lock = NSLock()
    private static let fractionalFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
    private static let standardFormatter: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func parseISO(_ raw: String?) -> Date? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return nil
        }
        lock.lock()
        defer { lock.unlock() }
        if let d = fractionalFormatter.date(from: raw) { return d }
        return standardFormatter.date(from: raw)
    }
}
