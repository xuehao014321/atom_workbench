import Foundation
import ActivityKit

enum LiveActivityManager {
    private static let pageIndexKey = "atomic_live_activity_page_index_v1"
    private static let companionEnabledKey = "atomic_live_activity_companion_enabled_v1"
    private static let sessionKey = "atomic_primary_slot"

    // A future reservation must never be updated, paged or ended as the current deck.
    private static var visibleActivities: [Activity<AtomicLiveActivityAttributes>] {
        Activity<AtomicLiveActivityAttributes>.activities.filter {
            $0.activityState == .active || $0.activityState == .stale
        }
    }

    static var isCompanionEnabled: Bool {
        get { UserDefaults.standard.bool(forKey: companionEnabledKey) }
        set { UserDefaults.standard.set(newValue, forKey: companionEnabledKey) }
    }

    private static var savedPageIndex: Int {
        get { max(0, UserDefaults.standard.integer(forKey: pageIndexKey)) }
        set { UserDefaults.standard.set(max(0, newValue), forKey: pageIndexKey) }
    }

    @discardableResult
    static func syncFromServer(
        startIfMissing: Bool = true,
        allowCompanionFallback: Bool = false
    ) async -> Bool {
        guard let snapshot = await WidgetAPI.fetchSnapshot() else {
            if let cached = WidgetAPI.loadCachedSnapshot() {
                return await syncFromSnapshot(
                    cached,
                    preserveIndex: true,
                    startIfMissing: startIfMissing,
                    allowCompanionFallback: allowCompanionFallback
                )
            }
            return false
        }
        return await syncFromSnapshot(
            snapshot,
            preserveIndex: true,
            startIfMissing: startIfMissing,
            allowCompanionFallback: allowCompanionFallback
        )
    }

    @discardableResult
    static func startCompanionMode() async -> Bool {
        isCompanionEnabled = true
        if let snapshot = await WidgetAPI.fetchSnapshot() ?? WidgetAPI.loadCachedSnapshot() {
            return await syncFromSnapshot(
                snapshot,
                preserveIndex: true,
                startIfMissing: true,
                allowCompanionFallback: true
            )
        }
        let fallbackSlides = [LiveDeckSlide.companion(from: nil)]
        let rawState = AtomicLiveActivityAttributes.ContentState(
            slides: fallbackSlides,
            activeIndex: 0,
            updatedAtISO: isoNow()
        ).trimmedToFitPayload()
        return await upsertSingleActivity(state: rawState, startIfMissing: true)
    }

    @discardableResult
    static func syncFromSnapshot(
        _ snapshot: WidgetSnapshot,
        preserveIndex: Bool = true,
        startIfMissing: Bool = true,
        allowCompanionFallback: Bool = false
    ) async -> Bool {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            return false
        }

        let deckSlides = snapshot.liveDeck
            .filter { $0.kind != "queue" && $0.isVisibleNow }
            .prefix(6)
            .map { LiveDeckSlide.from($0) }
        let useCompanion = allowCompanionFallback || isCompanionEnabled

        if deckSlides.isEmpty {
            if useCompanion {
                let companionState = AtomicLiveActivityAttributes.ContentState(
                    slides: [LiveDeckSlide.companion(from: snapshot)],
                    activeIndex: 0,
                    updatedAtISO: isoNow()
                ).trimmedToFitPayload()
                savedPageIndex = 0
                return await upsertSingleActivity(state: companionState, startIfMissing: startIfMissing)
            } else {
                await endAllActivities(disableCompanion: false)
                return true
            }
        }

        let idx = preserveIndex ? min(savedPageIndex, max(0, deckSlides.count - 1)) : 0
        savedPageIndex = idx
        let existingFocus = visibleActivities.first?.content.state.focusedParcelId
        let keptFocus = deckSlides[idx].focusedSubSlide(for: existingFocus) != nil ? existingFocus : nil
        let nextState = AtomicLiveActivityAttributes.ContentState(
            slides: deckSlides,
            activeIndex: idx,
            updatedAtISO: isoNow(),
            focusedParcelId: keptFocus
        ).trimmedToFitPayload()
        return await upsertSingleActivity(state: nextState, startIfMissing: startIfMissing)
    }

    static func stepPage(delta: Int) async {
        let activities = visibleActivities
        guard let active = activities.first else {
            _ = await syncFromServer(startIfMissing: true, allowCompanionFallback: isCompanionEnabled)
            return
        }
        let current = active.content.state
        guard !current.slides.isEmpty else { return }
        let count = current.slides.count
        let rawNext = (current.safeIndex + delta) % count
        let nextIdx = rawNext >= 0 ? rawNext : rawNext + count
        savedPageIndex = nextIdx

        let updated = AtomicLiveActivityAttributes.ContentState(
            slides: current.slides,
            activeIndex: nextIdx,
            updatedAtISO: isoNow(),
            focusedParcelId: nil
        ).trimmedToFitPayload()
        await active.update(ActivityContent(state: updated, staleDate: nextStaleDate(for: updated)))
    }

    static func focusParcel(id: String?) async {
        guard let active = visibleActivities.first else { return }
        let current = active.content.state
        let nextFocus: String? = {
            guard let pid = id?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !pid.isEmpty,
                  current.currentSlide.focusedSubSlide(for: pid) != nil else {
                return nil
            }
            return pid
        }()
        let updated = AtomicLiveActivityAttributes.ContentState(
            slides: current.slides,
            activeIndex: current.safeIndex,
            updatedAtISO: isoNow(),
            focusedParcelId: nextFocus
        ).trimmedToFitPayload()
        await active.update(ActivityContent(state: updated, staleDate: nextStaleDate(for: updated)))
    }

    static func completeCard(cardId: String) async {
        isCompanionEnabled = isCompanionEnabled && cardId != "astro_companion"
        if cardId == "astro_companion" {
            await endAllActivities(disableCompanion: true)
            return
        }
        WidgetAPI.applyOptimisticAction("complete_live_card:\(cardId)")
        if let cached = WidgetAPI.loadCachedSnapshot() {
            _ = await syncFromSnapshot(
                cached,
                preserveIndex: true,
                startIfMissing: false,
                allowCompanionFallback: isCompanionEnabled
            )
        }
        _ = await WidgetAPI.performAction("complete_live_card:\(cardId)")
        _ = await syncFromServer(startIfMissing: false, allowCompanionFallback: isCompanionEnabled)
    }

    static func endAllActivities(disableCompanion: Bool = true) async {
        if disableCompanion {
            isCompanionEnabled = false
        }
        savedPageIndex = 0
        for activity in visibleActivities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }

    @discardableResult
    private static func upsertSingleActivity(
        state: AtomicLiveActivityAttributes.ContentState,
        startIfMissing: Bool
    ) async -> Bool {
        let activities = visibleActivities
        if let primary = activities.first {
            if activities.count > 1 {
                for extra in activities.dropFirst() {
                    await extra.end(nil, dismissalPolicy: .immediate)
                }
            }
            await primary.update(ActivityContent(state: state, staleDate: nextStaleDate(for: state)))
            return true
        }

        guard startIfMissing else { return false }
        let attributes = AtomicLiveActivityAttributes(sessionKey: sessionKey)
        do {
            // Free Apple ID + Sideloadly compatible: pushType MUST stay nil (no APNs entitlement).
            _ = try Activity<AtomicLiveActivityAttributes>.request(
                attributes: attributes,
                content: ActivityContent(state: state, staleDate: nextStaleDate(for: state)),
                pushType: nil
            )
            return true
        } catch {
            return false
        }
    }

    private static func nextStaleDate(for state: AtomicLiveActivityAttributes.ContentState) -> Date {
        let now = Date()
        if let nextAt = state.currentSlide.nextPhaseAtDate,
           nextAt.timeIntervalSince(now) > 15,
           nextAt.timeIntervalSince(now) < 12 * 3600 {
            return nextAt
        }
        return staleHorizon()
    }

    private static func staleHorizon() -> Date {
        Date().addingTimeInterval(4 * 3600)
    }

    private static func isoNow() -> String {
        ISO8601DateFormatter().string(from: Date())
    }
}
