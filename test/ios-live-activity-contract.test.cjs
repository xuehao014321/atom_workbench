const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const IOS_DIR = path.join(ROOT, 'ios_app');
const SHARED_DIR = path.join(IOS_DIR, 'Shared');
const WIDGET_DIR = path.join(IOS_DIR, 'AtomicLifeWidget');
const APP_DIR = path.join(IOS_DIR, 'AtomicLifeApp');

function walkFiles(dir, ext) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...walkFiles(full, ext));
        } else if (!ext || entry.name.endsWith(ext)) {
            out.push(full);
        }
    }
    return out;
}

function readPngDimensions(filePath) {
    const buf = fs.readFileSync(filePath);
    const sig = buf.subarray(0, 8);
    assert.deepEqual(
        sig,
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        `Invalid PNG signature: ${filePath}`
    );
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { width, height };
}

function stripSwiftCommentsAndStrings(src) {
    let out = '';
    let i = 0;
    let inLineComment = false;
    let inBlockComment = false;
    let inString = false;

    while (i < src.length) {
        const ch = src[i];
        const next = src[i + 1] || '';

        if (inLineComment) {
            if (ch === '\n') {
                inLineComment = false;
                out += '\n';
            }
            i++;
            continue;
        }
        if (inBlockComment) {
            if (ch === '*' && next === '/') {
                inBlockComment = false;
                i += 2;
            } else {
                i++;
            }
            continue;
        }
        if (inString) {
            if (ch === '\\') {
                i += 2;
                continue;
            }
            // Allow Swift string interpolation \(...) without tripping paren balance
            if (ch === '"') {
                inString = false;
            }
            i++;
            continue;
        }

        if (ch === '/' && next === '/') {
            inLineComment = true;
            i += 2;
            continue;
        }
        if (ch === '/' && next === '*') {
            inBlockComment = true;
            i += 2;
            continue;
        }
        if (ch === '"') {
            inString = true;
            i++;
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

test('AstroHead expression PNG asset catalogs exist at 120x120 for both App and Widget targets', () => {
    const assetNames = ['AstroHead', 'AstroHeadHappy', 'AstroHeadWink', 'AstroHeadFocused'];
    for (const name of assetNames) {
        for (const baseDir of [APP_DIR, WIDGET_DIR]) {
            const png = path.join(baseDir, 'Assets.xcassets', `${name}.imageset`, `${name}.png`);
            const jsonPath = path.join(baseDir, 'Assets.xcassets', `${name}.imageset`, 'Contents.json');
            assert.ok(fs.existsSync(png), `Missing PNG asset: ${png}`);
            const { width, height } = readPngDimensions(png);
            assert.equal(width, 120, `${png} width should be 120`);
            assert.equal(height, 120, `${png} height should be 120`);
            const meta = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
            assert.equal(meta.images[0].filename, `${name}.png`);
        }
    }

    for (const webPngName of ['astro-daozai.png', 'astro-daozai-happy.png', 'astro-daozai-wink.png', 'astro-daozai-focused.png']) {
        const webPng = path.join(ROOT, 'public', 'assets', webPngName);
        assert.ok(fs.existsSync(webPng), `Missing web Astro PNG: ${webPng}`);
        const { width, height } = readPngDimensions(webPng);
        assert.equal(width, 256, `${webPng} width should be 256`);
        assert.equal(height, 256, `${webPng} height should be 256`);
    }
});

test('project.yml, Info.plist, WidgetConfig placeholders, and CI checks remain valid', () => {
    const projectYml = fs.readFileSync(path.join(IOS_DIR, 'project.yml'), 'utf8');
    const activityKitMatches = projectYml.match(/sdk:\s*ActivityKit\.framework/g) || [];
    assert.equal(activityKitMatches.length, 2, 'ActivityKit.framework must be linked in both targets');

    const infoPlist = fs.readFileSync(path.join(APP_DIR, 'Info.plist'), 'utf8');
    assert.match(infoPlist, /<key>NSSupportsLiveActivities<\/key>\s*<true\/>/);
    assert.match(infoPlist, /<key>NSSupportsLiveActivitiesFrequentUpdates<\/key>\s*<true\/>/);
    for (const scheme of ['weixin', 'iosamap', 'baidumap', 'taobao', 'alipays', 'CtripWireless', 'pinduoduo', 'snssdk1128', 'openapp.jdmobile']) {
        assert.ok(infoPlist.includes(`<string>${scheme}</string>`), `Missing scheme ${scheme} in Info.plist`);
    }

    const widgetConfig = fs.readFileSync(path.join(SHARED_DIR, 'WidgetConfig.swift'), 'utf8');
    assert.ok(widgetConfig.includes('https://your-atom-server.example.com'), 'WidgetConfig serverURL placeholder missing');
    assert.ok(widgetConfig.includes('请填入你的FINANCE_INGEST_TOKEN'), 'WidgetConfig ingestToken placeholder missing');
    assert.ok(widgetConfig.includes('themePreference = "auto"'), 'WidgetConfig theme placeholder missing');

    const ciWorkflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'build-ios-ipa.yml'), 'utf8');
    assert.ok(ciWorkflow.includes('NSSupportsLiveActivities'), 'CI workflow should validate NSSupportsLiveActivities');
});

test('Shared and Widget targets stay strictly extension-safe (no UIApplication.shared / UIPasteboard / AppShortcutsProvider)', () => {
    const bannedPatterns = [
        { label: 'UIApplication.shared', re: /UIApplication\s*\.\s*shared/ },
        { label: 'UIPasteboard', re: /\bUIPasteboard\b/ },
        { label: 'AppShortcutsProvider', re: /\bAppShortcutsProvider\b/ },
    ];

    const extensionFiles = [
        ...walkFiles(SHARED_DIR, '.swift'),
        ...walkFiles(WIDGET_DIR, '.swift'),
    ];
    assert.ok(extensionFiles.length >= 6, 'Expected Shared and Widget Swift files');

    for (const file of extensionFiles) {
        const content = fs.readFileSync(file, 'utf8');
        for (const { label, re } of bannedPatterns) {
            assert.equal(re.test(content), false, `Extension-unsafe symbol "${label}" found in ${file}`);
        }
    }
});

test('LiveActivityManager enforces Free Apple ID compatibility (pushType: nil) and ContentState size guard', () => {
    const manager = fs.readFileSync(path.join(SHARED_DIR, 'LiveActivityManager.swift'), 'utf8');
    assert.ok(manager.includes('pushType: nil'), 'LiveActivityManager must request local activities with pushType: nil');
    assert.equal(/pushType:\s*\.token/.test(manager), false, 'Free Apple ID builds cannot use APNs pushType: .token');
    assert.ok(manager.includes('nextStaleDate(for:'), 'LiveActivityManager should schedule staleDate from nextPhaseAt');
    assert.ok(manager.includes('$0.kind != "queue"'), 'LiveActivityManager should filter out uncrawlable queue cards');

    const models = fs.readFileSync(path.join(SHARED_DIR, 'LiveActivityModels.swift'), 'utf8');
    assert.ok(models.includes('func trimmedToFitPayload('), 'ContentState payload trimmer must exist');
    assert.ok(models.includes('struct AtomicLiveActivityAttributes: ActivityAttributes'), 'Missing ActivityAttributes');
});

test('WidgetBundle registers all 3 widgets and App router handles live-open/live-nav/live-sync/live-pet', () => {
    const bundle = fs.readFileSync(path.join(WIDGET_DIR, 'AtomicLifeWidgetBundle.swift'), 'utf8');
    assert.ok(bundle.includes('AtomicLifeWidget()'));
    assert.ok(bundle.includes('AtomicLiveActivityWidget()'));
    assert.ok(bundle.includes('AtomicLockScreenWidget()'));

    const island = fs.readFileSync(path.join(WIDGET_DIR, 'AtomicLiveActivityWidget.swift'), 'utf8');
    assert.ok(island.includes('astroAssetName(for:'), 'Dynamic Island should switch Astro Boy expressions by scenario');
    assert.ok(island.includes('Image(assetName)'), 'Dynamic Island should render Astro Boy expression asset');
    assert.equal(island.includes('.clipShape(Circle())'), false, 'AstroIslandAvatar must stay unclipped so Astro Boy hair blends into Dynamic Island');
    assert.equal(island.includes('FlightLockScreen'), false, 'Unified Lock Screen must eliminate bespoke FlightLockScreen');
    assert.equal(island.includes('style: .timer'), false, 'Compact trailing and Lock Screen must avoid seconds-heavy .timer');
    assert.equal(island.includes('RefreshLiveQueueIntent'), false, 'Fake queue refresh buttons must be removed from iOS widget UI');
    assert.ok(island.includes('context.isStale'), 'Dynamic Island & Lock Screen should flip phases via context.isStale');
    assert.ok(island.includes('ParcelGridCellView'), 'Lock Screen parcel bundles should use 2x2 non-overflowing grid');
    assert.ok(island.includes('FocusParcelIntent'), 'Parcel bundle should support tapping a parcel to focus single-parcel view');
    assert.ok(island.includes('UnfocusParcelIntent'), 'Focused single-parcel view should support returning to full bundle');
    assert.ok(island.includes('slide.hasRoute'), 'Dynamic Island & Lock Screen should use boarding-pass slide.hasRoute layout');
    assert.ok(island.includes('Label("导航", systemImage: "location.north.fill")'), 'Lock Screen bottom bar must keep short crisp 导航 capsule');

    const intents = fs.readFileSync(path.join(SHARED_DIR, 'LiveActivityIntents.swift'), 'utf8');
    assert.equal(intents.includes('RefreshLiveQueueIntent'), false, 'Retired queue refresh intent should be removed');
    assert.ok(intents.includes('struct FocusParcelIntent: LiveActivityIntent'));
    assert.ok(intents.includes('struct UnfocusParcelIntent: LiveActivityIntent'));

    const manager = fs.readFileSync(path.join(SHARED_DIR, 'LiveActivityManager.swift'), 'utf8');
    assert.ok(manager.includes('static func focusParcel(id: String?)'), 'LiveActivityManager must support parcel focus toggling');

    const widgetModels = fs.readFileSync(path.join(SHARED_DIR, 'WidgetModels.swift'), 'utf8');
    for (const key of ['booking_ref', 'ticket_status', 'event_date_label', 'duration', 'start_time', 'schedule_time', 'waiting_room', 'platform_track', 'boarding_time', 'estimated_pickup_time', 'current_calling_no']) {
        assert.ok(widgetModels.includes(key), `WidgetModels should decode ${key}`);
    }
    const liveModels = fs.readFileSync(path.join(SHARED_DIR, 'LiveActivityModels.swift'), 'utf8');
    for (const sym of ['var hasRoute: Bool', 'var nonEmptyMetrics:', 'var cleanDetailLine: String', 'isGenericNotificationTitle', 'var compactAppLabel: String', 'let durationText:', 'let bookingRef:', 'isVoucherStyle', 'let metric4Label:', 'isNearBoarding', 'let focusedParcelId: String?', 'func focusedSubSlide(']) {
        assert.ok(liveModels.includes(sym), `LiveActivityModels should define ${sym}`);
    }

    const app = fs.readFileSync(path.join(APP_DIR, 'AtomicLifeApp.swift'), 'utf8');
    for (const route of ['live-open', 'live-nav', 'live-sync', 'live-pet']) {
        assert.ok(app.includes(`"${route}"`), `AtomicLifeApp should handle ${route}`);
    }
    assert.ok(app.includes('UIPasteboard.general'), 'AtomicLifeApp should copy code/#小程序 links before jump');

    const contentView = fs.readFileSync(path.join(APP_DIR, 'ContentView.swift'), 'utf8');
    assert.ok(contentView.includes('decidePolicyFor navigationAction'), 'WKNavigationDelegate should bridge non-http schemes');
    assert.ok(contentView.includes('WKUIDelegate'), 'ContentView should conform to WKUIDelegate so delete confirms work in iOS App');
    assert.ok(contentView.includes('runJavaScriptConfirmPanelWithMessage'), 'ContentView must implement native JS confirm dialog');
    assert.ok(contentView.includes('runJavaScriptAlertPanelWithMessage'), 'ContentView must implement native JS alert dialog');
    assert.ok(contentView.includes('runJavaScriptTextInputPanelWithPrompt'), 'ContentView must implement native JS prompt dialog');
    assert.ok(contentView.includes('createWebViewWith configuration'), 'ContentView should handle target=_blank links');
});

test('All Swift files under ios_app have balanced braces and parentheses', () => {
    const swiftFiles = walkFiles(IOS_DIR, '.swift');
    assert.ok(swiftFiles.length >= 10);

    for (const file of swiftFiles) {
        const cleaned = stripSwiftCommentsAndStrings(fs.readFileSync(file, 'utf8'));
        let braces = 0;
        let parens = 0;
        for (const ch of cleaned) {
            if (ch === '{') braces++;
            else if (ch === '}') braces--;
            else if (ch === '(') parens++;
            else if (ch === ')') parens--;
            assert.ok(braces >= 0, `Unmatched '}' in ${file}`);
            assert.ok(parens >= 0, `Unmatched ')' in ${file}`);
        }
        assert.equal(braces, 0, `Unbalanced '{}' in ${file}`);
        assert.equal(parens, 0, `Unbalanced '()' in ${file}`);
    }
});

test('Web mobile layout contracts: live-cards drawer, Astro Boy avatar, finance notif cards, overflow locks, and cache versions', () => {
    const publicDir = path.join(ROOT, 'public');
    const liveCardsJs = fs.readFileSync(path.join(publicDir, 'live-cards.js'), 'utf8');
    assert.ok(liveCardsJs.includes('id = \'lcIngestDrawer\''), 'live-cards.js should mount persistent lcIngestDrawer');
    assert.ok(liveCardsJs.includes('atom-form-drawer'), 'live-cards.js should use unified .atom-form-drawer');
    assert.ok(liveCardsJs.includes('atom-view-actionbar'), 'live-cards.js should render .atom-view-actionbar');
    assert.ok(liveCardsJs.includes('atom-drawer-trigger'), 'live-cards.js should render .atom-drawer-trigger');
    assert.ok(liveCardsJs.includes('renderFullCardFields'), 'live-cards.js should render full card details via renderFullCardFields');
    assert.ok(liveCardsJs.includes('/assets/astro-daozai'), 'live-cards.js should display Q-version daozai Astro Boy avatar on Dynamic Island preview');
    assert.equal(liveCardsJs.includes("queue: { label: '餐厅排队'"), false, 'live-cards.js should retire restaurant queue kind');
    assert.ok(liveCardsJs.includes("action === 'focus-parcel'"), 'live-cards.js should support focus-parcel drill-down');
    assert.ok(liveCardsJs.includes("action === 'unfocus-parcel'"), 'live-cards.js should support unfocus-parcel back navigation');

    const liveCardsCss = fs.readFileSync(path.join(publicDir, 'live-cards.css'), 'utf8');
    assert.ok(liveCardsCss.includes('.lc-metric-quad'), 'live-cards.css should define .lc-metric-quad');
    assert.ok(liveCardsCss.includes('.lc-detail-kv-grid'), 'live-cards.css should define .lc-detail-kv-grid');
    assert.ok(liveCardsCss.includes('.lc-parcel-grid'), 'live-cards.css should define .lc-parcel-grid');
    assert.ok(liveCardsCss.includes('.lc-lock-voucher-row'), 'live-cards.css should define .lc-lock-voucher-row');

    const iosThemesCss = fs.readFileSync(path.join(publicDir, 'ios-themes.css'), 'utf8');
    assert.ok(iosThemesCss.includes('#view-live'), 'ios-themes.css should lock #view-live against horizontal overflow');
    assert.ok(iosThemesCss.includes('#liveCardsWorkbench'), 'ios-themes.css should lock #liveCardsWorkbench against horizontal overflow');
    assert.ok(iosThemesCss.includes('.lc-ingest-drawer'), 'ios-themes.css should hide scrollbars on .lc-ingest-drawer');
    assert.ok(iosThemesCss.includes('#financeNotifLogsList'), 'ios-themes.css should hide scrollbars on #financeNotifLogsList');

    const financeJs = fs.readFileSync(path.join(publicDir, 'finance.js'), 'utf8');
    const financeCss = fs.readFileSync(path.join(publicDir, 'finance.css'), 'utf8');
    for (const cls of ['finance-notif-pillrow', 'finance-notif-controls', 'finance-notif-card']) {
        assert.ok(financeJs.includes(cls), `finance.js should use .${cls}`);
        assert.ok(financeCss.includes(`.${cls}`), `finance.css should define .${cls}`);
    }

    const trashJs = fs.readFileSync(path.join(publicDir, 'js', 'trash-modal.js'), 'utf8');
    assert.ok(trashJs.includes('window.AtomTrash = window.AtomTrashModal'), 'trash-modal.js must alias window.AtomTrash to window.AtomTrashModal');
    const voiceJs = fs.readFileSync(path.join(publicDir, 'js', 'voice-assistant.js'), 'utf8');
    assert.ok(voiceJs.includes('window.AtomVoice = window.AtomVoiceAssistant'), 'voice-assistant.js must alias window.AtomVoice to window.AtomVoiceAssistant');

    const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
    assert.ok(indexHtml.includes('/live-cards.css?v=7'), 'index.html should reference live-cards.css?v=7');
    assert.ok(indexHtml.includes('/live-cards.js?v=12'), 'index.html should reference live-cards.js?v=12');
    assert.ok(indexHtml.includes('/finance.css?v=7'), 'index.html should reference finance.css?v=7');
    assert.ok(indexHtml.includes('/finance.js?v=20'), 'index.html should reference finance.js?v=20');
    assert.ok(indexHtml.includes('/ios-themes.css?v=18'), 'index.html should reference ios-themes.css?v=18');
    assert.ok(indexHtml.includes('/app.js?v=84'), 'index.html should reference app.js?v=84');

    const swJs = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8');
    assert.ok(swJs.includes("CACHE_NAME = 'atom-v126'"), 'sw.js should bump CACHE_NAME to atom-v126');
    assert.ok(swJs.includes("'/assets/astro-daozai.png'"), 'sw.js should precache /assets/astro-daozai.png');
});

