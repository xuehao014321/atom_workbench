# Atom Workbench (日常集) Project Brief

## Overview
- **Product**: 日常集 · ATOM LAB (`atom_workbench`, PWA title `日常集`, also referenced as Atom Workbench / Daily Atlas) — an integrated personal & multi-tenant life management workbench and Progressive Web App (`server.js`, `public/index.html`, `public/manifest.json`).
- **Tech Stack**:
  - **Backend**: Node.js + Express 5 (`express@^5.2.1`), SQLite3 (`sqlite3@5.1.7`), `node-cron@^4.6.0`, `cors@^2.8.6`.
  - **Ingestion & Parsing**: `imapflow@^2.10.0`, `mailparser@^3.14.1`, `@zip.js/zip.js@^2.24.0`, `xlsx@^0.18.5`.
  - **Frontend**: Vanilla HTML/CSS/JS PWA (`public/`) with Service Worker offline/network-first caching (`public/sw.js`).
  - **Testing**: Built-in Node test runner (`npm test` -> `node --test test`), covering `17` `.test.cjs` files and `124` test cases.

## Core Modules
- **Auth & Multi-Tenant Workspace** (`src/routes/auth.js`, `src/services/auth.js`, `public/auth.js`): Invite-code registration, scrypt-hashed credentials, 90-day session tokens, owner vs. isolated sub-tenant SQLite databases.
- **Finance & Bill Ingestion** (`src/routes/finance.js`, `src/services/finance.js`, `src/services/finance-store.js`, `src/services/finance-parser.js`, `src/services/finance-capture.js`, `src/services/finance-notification-rules.js`, `src/services/finance-notification-ai.js`, `src/services/finance-email.js`, `public/finance.js`): Multi-currency accounting (`amount_minor`), account transfers, budgets, CSV/XLSX/ZIP statement import with deduplication, IMAP email bill sync with pending ZIP password unlock, and notification rule + DeepSeek AI verification.
- **Planner & Recurrence** (`src/routes/planner.js`, `src/services/planner.js`, `src/services/planner-store.js`, `public/planner-recurrence.js`): Daily scheduling, recurring series preview/creation, task status/skip tracking.
- **Habits, Fitness & Calorie Scanner** (`src/routes/calorie.js`, `src/services/food-calorie.js`, `public/calorie-scanner.js`): Habit tracking, fitness logs (weight, body fat, intake/burn calories, steps, meals), DeepSeek-Flash multimodal food calorie scanning with nutrition-DB heuristic fallback and macro recalculation.
- **Calendar, Anniversaries & Lunar** (`src/routes/calendar.js`, `src/services/lunar.js`, `public/lunar.js`): Gregorian & lunar birthday/anniversary calculation and tokenized `.ics` calendar subscription (`/api/calendar.ics`).
- **Shopping, Media & Recycle Bin** (`src/routes/crud.js`, `src/config/db.js`): Generic table CRUD with `deleted_at` soft-delete, restore, and `/api/trash/empty`.
- **Voice, Notifications & iOS Shortcuts** (`src/routes/voice.js`, `src/services/voice-details.js`, `src/routes/notify.js`, `src/services/notifier.js`, `src/services/scheduler.js`, `src/routes/shortcut.js`): Voice quick-entry parsing/commit, cron-driven reminders (`1-min`, `09:00`, `20:00`, `2h` email sync), and iOS Shortcuts endpoints (`/api/shortcut/bill`, `/api/shortcut/health`).

## User-Facing Redlines
- **Strict Multi-Tenant Isolation**: Every authenticated `/api/*` request (except public auth/shortcut/fitness routes) must bind the caller's `AsyncLocalStorage` `dbContext`; sub-tenants must never read or mutate the owner's `database.sqlite` or another user's `data/users/user_<id>.sqlite`.
- **Zero Silent Data Loss**: Deletions on user tables (`habits`, `habit_logs`, `fitness_logs`, `planner_tasks`, `shopping_items`, `media_records`, `anniversaries`, `money_records`) must soft-delete via `deleted_at` unless `?hard=1` or `/api/trash/empty` is explicitly requested.
- **Offline & Deterministic Testing**: Automated tests (`npm test`) must run against `:memory:` (`ATOM_DB_PATH=:memory:`) without triggering live paid DeepSeek/Vision/IMAP calls.
- **PWA Freshness**: Frontend asset updates must bump `CACHE_NAME` in `public/sw.js` so installed PWAs do not serve stale JS/CSS.
- **Secret & Artifact Hygiene**: Never commit `.env`, `*.sqlite`, `data/`, `node_modules/`, or `outputs/`.
