# Atom Workbench Progress

## Completed Milestones
- [x] **Multi-Tenant Auth & DB Isolation** (`src/routes/auth.js`, `src/services/auth.js`, `src/config/db.js`, `public/auth.{js,css}`): Invite-code registration, scrypt password hashing, 90-day session cookies/tokens, owner vs. per-user isolated SQLite DB via `AsyncLocalStorage` (`auth-multiuser.test.cjs`).
- [x] **Finance Workbench & Statement Deduplication** (`src/routes/finance.js`, `src/services/finance*.js`, `public/finance.{js,css}`): Multi-currency `amount_minor` ledger, accounts/transfers, CSV/XLSX/ZIP import deduplication, merchant rules, transaction deconstruction, notification capture + DeepSeek verification (`finance.test.cjs`, `finance-http.test.cjs`, `finance-capture.test.cjs`, `finance-deconstruct.test.cjs`, `finance-notification-ai.test.cjs`, `finance-notification-formats.test.cjs`, `statement-deduplication.test.cjs`).
- [x] **Email Bill Ingestion & Pending ZIP Unlock** (`18d2570`, `src/services/finance-email.js`, `src/services/scheduler.js`): IMAP polling (`2h` cron + manual sync), auto password extraction from email text, and `finance_pending_zips` manual unlock UI (`finance-email.test.cjs`).
- [x] **AI Calorie Scanner & Heuristic Fallback** (`f598f66`..`64a7382`, `src/routes/calorie.js`, `src/services/food-calorie.js`, `public/calorie-scanner.{js,css}`): DeepSeek-Flash multimodal `image_url` vision recognition (30s timeout, engine origin badge), fallback Vision API / `NUTRITION_DB` heuristic, and macro recalculation (`calorie-scanner.test.cjs`).
- [x] **Apple Health Sync & Workout Tri-Linkage** (`64a7382`, `src/routes/shortcut.js`): `/api/shortcut/health` merge logic preserving meals and workout notes, plus workout tri-page linkage (`fitness-health-integration.test.cjs`, `sync-and-fitness.test.cjs`, `workout-tri-linkage.test.cjs`).
- [x] **Soft-Delete Trash Recycle Bin** (`64a7382`, `src/routes/crud.js`, `src/config/db.js`): `deleted_at` soft-delete across core tables, restore endpoints, and `/api/trash/empty` (`trash-recycle-bin.test.cjs`).
- [x] **Planner Recurrence & Lunar Anniversaries** (`src/routes/planner.js`, `src/services/planner*.js`, `src/services/lunar.js`, `public/planner-recurrence.js`, `public/lunar.js`): Recurring task series preview/creation (`planner.test.cjs`, `planner-http.test.cjs`) and Gregorian/lunar anniversary calculations (`lunar-calendar.test.cjs`).
- [x] **PWA Service Worker Cache Management** (`public/sw.js`): Bumped to `atom-v72` with network-first HTML/core-module strategy and legacy cache cleanup.
- [x] **Verified Test Suite**: All **17** `.test.cjs` files / **124** tests passing (`npm test`).

## Memory Update Protocol for Future Iterations
After every feature implementation or bugfix batch (before final handoff/commit):
1. Update `activeContext.md`: record the new git HEAD commit, summary of modified modules, current `public/sw.js` `CACHE_NAME`, and latest `npm test` result.
2. Update `progress.md`: append completed milestones with commit hash and test file/count changes.
3. Update `systemPatterns.md` / `projectbrief.md` whenever database schemas, `/api/*` routes, auth middleware rules, AI fallback pipelines, or project redlines change.
