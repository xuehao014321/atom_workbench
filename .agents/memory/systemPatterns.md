# Atom Workbench System Patterns

## Multi-Tenant Auth & DB Isolation (`src/config/db.js`, `src/services/auth.js`, `src/routes/auth.js`)
- **Context Proxy**: `src/config/db.js` opens `rawDb` (`process.env.ATOM_DB_PATH` or `database.sqlite`), creates an `AsyncLocalStorage` instance `dbContext`, and exports a `Proxy` named `db` that delegates every method/property (except `close`) to `dbContext.getStore().db` when active, falling back to `rawDb`.
- **Auth Tables (on `rawDb`)**: `auth_users` (`id`, `username`, `display_name`, `password_hash` via `crypto.scryptSync`, `is_owner`, `calendar_token`), `auth_sessions` (`token_hash` via SHA-256, `user_id`, `expires_at` 90 days), `auth_meta` (`invite_code`, default `process.env.ATOM_INVITE_CODE || 'ATOM-8888'`).
- **Tenant Routing**:
  - Owner (`is_owner = 1`) uses `rawDb` with `defaultFinance` (`src/services/finance-store.js`) and `defaultPlanner` (`src/services/planner-store.js`).
  - Sub-tenants lazily open and cache (`userContextCache`) `data/users/user_<safeId>.sqlite` (or `:memory:` when `ATOM_DB_PATH=:memory:`), run `initDb(userDb)`, and instantiate isolated `createFinanceService(userDb)` and `createPlannerService(userDb)`.
- **Middleware Gate**: `authMiddleware` extracts tokens from `Authorization: Bearer ...`, `x-atom-token`, or `atom_session` cookie (plus `?token=` for `/calendar.ics`), attaches `req.user`, and runs downstream handlers inside `dbContext.run(context, () => next())`. Paths starting with `/auth`, `/shortcut`, or `/fitness` bypass `authMiddleware`.

## `/api/*` Routing Layout (`server.js`)
- **Public / Token-Gated Mounts** (before `authMiddleware`):
  - `/api/auth` (`authRouter`)
  - `/api/shortcut` (`shortcutRouter` — protected by `FINANCE_INGEST_TOKEN`)
  - `/api/fitness`, `/api`, `/fitness`, `/` (`calorieRouter` — `/ai-calorie-scan`, `/calculate-macros`, `/food-presets` and `/fitness/*` aliases)
- **Session-Protected Mounts** (after `app.use('/api', authMiddleware)`):
  - `/api` -> `financeRouter`, `plannerRouter`, `crudRouter`, `calendarRouter`, `voiceRouter`, `notifyRouter`.

## Finance, Parser & AI Fallback Pattern
- **Finance Core (`src/services/finance.js`, `finance-parser.js`)**: Stores monetary amounts as integer minor units (`amount_minor`), tracks `status` (`confirmed`, `needs_review`, `pending`, `excluded`), deduplicates imports via `finance_import_keys`, learns categories in `finance_merchant_rules`, and stores settings in `finance_preferences`.
- **Notification Capture (`src/services/finance-capture.js`, `finance-notification-rules.js`, `finance-notification-ai.js`)**:
  1. Filters empty, OTP/security, failed, and promotional messages.
  2. Runs deterministic `matchNotificationFormat` + `finance.preview(..., { no_ai: true })`.
  3. Only invokes `interpretNotification` (DeepSeek) when fields remain unresolved (`!completed || !row.amount || !row.currency || warnings`) and not in `:memory:` / `NODE_TEST_CONTEXT` test mode.
  4. `verifyInterpretation()` rejects hallucinated AI outputs unless `transaction_text` and a unique `amount_text` appear verbatim in the normalized notification text, and currency matches either verbatim `currency_text` or `context.currency_hint`.
- **Email Statement Sync (`src/services/finance-email.js`)**: Polls IMAP (`finance_email_config`), tracks processed messages (`finance_synced_emails`), extracts `.csv`/`.xlsx`/`.xls` from password-protected ZIPs (auto-detecting passwords in email body or storing encrypted archives in `finance_pending_zips` for manual `/api/finance/email/unlock`).
- **Calorie Recognition (`src/services/food-calorie.js`)**: Attempts `DEEPSEEK_API_KEY` (DeepSeek-Flash multimodal `image_url`, 30s timeout) -> optional `VISION_API_KEY`/`OPENAI_API_KEY`/`GEMINI_API_KEY` -> deterministic `heuristicAnalyze` fallback against `NUTRITION_DB` & `PRESET_MEALS`.

## PWA Service Worker Cache Busting (`public/sw.js`)
- Defines `CACHE_NAME = 'atom-v72'` and precaches `ASSETS_TO_CACHE` (`/`, `/index.html`, `/style.css`, `/calorie-scanner.{css,js}`, `/auth.{css,js}`, `/app.js`, `/finance.{js,css}`, `/planner-recurrence.js`, `/lunar.js`, `/manifest.json`, `/favicon.svg`).
- `install` calls `self.skipWaiting()`; `activate` calls `self.clients.claim()` and deletes all caches not matching `CACHE_NAME`.
- `fetch` ignores `/api/` and non-`GET` requests, uses network-first (with cache fallback) for HTML and core app JS/CSS modules, and cache-first for remaining static assets.

## Soft-Delete Trash Lifecycle (`src/config/db.js`, `src/routes/crud.js`)
- `initDb()` ensures `deleted_at TEXT` exists on `habits`, `habit_logs`, `fitness_logs`, `planner_tasks`, `shopping_items`, `media_records`, and `anniversaries` (and `money_records` in `finance.js`).
- `GET /api/<table>` excludes rows with `deleted_at` unless `?include_deleted=1|true`.
- `DELETE /api/<table>/:id` sets `deleted_at = CURRENT_TIMESTAMP` by default (`?hard=1|true` performs physical `DELETE`).
- `POST /api/<table>/:id/restore` resets `deleted_at = NULL`; `POST /api/trash/empty` physically removes all soft-deleted rows (for a target table or all 8 CRUD tables).

## iOS Shortcuts Integration (`src/routes/shortcut.js`)
- Validates `FINANCE_INGEST_TOKEN` (timing-safe match, fallback `'my_secret_token_888'`) from `Authorization`, `query.token`, `body.token`, or `x-token`.
- `POST /api/shortcut/bill`: Supports `source: 'notification'`, `text` preview, or structured JSON; supports `Idempotency-Key` and automatically unbinds `finance_import_keys` if a matching prior transaction is in the trash (`deleted_at` set).
- `GET` / `POST /api/shortcut/health`: Merges Apple Health / Watch metrics (`steps`, `active_calories`/`calories`, `duration`/`exercise_minutes`, `weight`, `body_fat`, `resting_heart_rate`, `sleep_hours`) into `fitness_logs` (`fit_<UTC+8 YYYY-MM-DD>`), preserving existing `meals`, `intake_calories`, workout notes, and calories.
