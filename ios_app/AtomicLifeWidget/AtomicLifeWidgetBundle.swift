import WidgetKit
import SwiftUI

@main
struct AtomicLifeWidgetBundle: WidgetBundle {
    var body: some Widget {
        AtomicLifeWidget()
        AtomicLiveActivityWidget()
        AtomicLockScreenWidget()
    }
}
