# Atom Workbench (日常集)

English | [简体中文](README.zh-CN.md)

[![CI](https://github.com/xuehao014321/atom_workbench/actions/workflows/ci.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/ci.yml)
[![CodeQL](https://github.com/xuehao014321/atom_workbench/actions/workflows/codeql.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/codeql.yml)
[![Docker](https://github.com/xuehao014321/atom_workbench/actions/workflows/docker.yml/badge.svg)](https://github.com/xuehao014321/atom_workbench/actions/workflows/docker.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >=20](https://img.shields.io/badge/Node.js-%3E%3D20.0.0-339933.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-148%20passing-brightgreen.svg)](test/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**Atom Workbench** is a self-hosted, multi-tenant **Personal Life OS** built with Node.js, Express 5, SQLite, and vanilla web technologies (PWA), paired with a native SwiftUI + WidgetKit iOS companion. It combines multi-currency personal finance, AI bill ingestion, recurring task planning with a 1900–2100 Chinese Lunar calendar, fitness & vision-based calorie tracking, and automated backups in a single lightweight codebase with zero external database dependencies.

---

## Interface Preview

<table>
  <tr>
    <td align="center">
      <img src="artifacts/finance-mobile-2026-10-16.jpg" alt="Multi-Currency Finance Mobile UI" width="260" /><br />
      <sub><b>Multi-Currency Finance &amp; Bill Capture</b></sub>
    </td>
    <td align="center">
      <img src="artifacts/voice-recurrence-2026-10-16.jpg" alt="AI Voice & Recurring Planner Sheet" width="260" /><br />
      <sub><b>AI Voice Parsing &amp; Recurring Planner</b></sub>
    </td>
  </tr>
</table>

---

## Key Features

### Multi-Currency Finance & AI Bill Capture
- **Integer-Cent Precision (`amount_minor`)**: Multi-currency ledger across `CNY`, `SGD`, `MYR`, `USD`, `HKD`, and `JPY` with configurable FX rates, budgets, multi-account transfers, refunds, AA cost-split classification, and income/transfer/refund summaries.
- **CSV / XLSX Statement Import & Deduplication**: Native parsing and preview/commit import for Alipay (`.csv`), WeChat Pay (`.xlsx`), and custom bank spreadsheets with cross-source duplicate detection.
- **IMAP Email Statement Auto-Sync**: Periodic IMAP polling (`imapflow` / `mailparser`) for bill attachments, automatic extraction of ZIP passwords from email text, and an interactive pending-ZIP unlock queue (`@zip.js/zip.js`).
- **Notification-First Ingestion**: `/api/shortcut/bill` accepts iOS Shortcut captures with `Idempotency-Key` support, matching deterministic rules for WeChat Pay, Alipay, and TNG first (`src/services/finance-notification-rules.js`) before falling back to AI (`finance-notification-ai.js`) with evidence verification and manual-edit protection.

### Planner, Habits & Chinese Lunar Calendar
- **Recurring Task Engine**: Batch preview and atomic series creation (`src/services/planner.js`, `public/planner-recurrence.js`) plus a 4-state task lifecycle (pending, completed, objective skip, subjective skip).
- **Chinese Lunar Calendar (1900–2100)**: Exact lunar-to-solar conversion including leap months (`src/services/lunar.js`) for birthdays and anniversaries.
- **Native Calendar Subscription (`.ics`)**: RFC 5545 feed at `/api/calendar.ics` for Apple Calendar / macOS Calendar with reminders (`VALARM`) and lunar anniversary expansion.
- **Daily / Weekly Reviews & AI Daily Briefs**: Automated weekly retrospectives (`src/services/weekly-review.js`) and `/api/shortcut/ai-sync` ingestion for summarizing local AI coding sessions (`scripts/sync-antigravity-daily.js`).

### Fitness & Vision AI Calorie Scanner
- **Tri-Page Interlock**: Workout completion, fitness logs, and habit check-ins stay synchronized across Fitness, Habits, and Planner views.
- **Multimodal Food Calorie Estimation**: Supports OpenAI-compatible Vision APIs (`VISION_API_URL` / `VISION_MODEL`) for meal photo analysis, with a zero-cost offline nutrition heuristic database (`src/services/food-calorie.js`) when no API key is configured.

### Multi-Tenant Security & Self-Hosting
- **Per-User SQLite Isolation**: `AsyncLocalStorage` (`dbContext` in `src/config/db.js`) isolates each account into its own SQLite database under `ATOM_USER_DB_DIR`, with `scrypt` password hashing, 90-day sessions, invite-code registration, and a browser-only guest sandbox.
- **Scheduled Push & Cold Backups**: `node-cron` scheduler for morning briefs, task reminders, habit check-ins (Bark iOS, PushPlus, ServerChan, custom webhooks), and automated SQLite cold backups (`src/services/backup.js`).

### PWA & Native iOS Companion
- **Mobile-First PWA**: Adaptive iOS-inspired glass themes (light/dark/auto), offline Service Worker caching (`public/sw.js`), and slide-up mobile drawers.
- **iOS WidgetKit & Scriptable**: Native SwiftUI + WidgetKit XcodeGen project under [`ios_app/`](ios_app/) (plus a [GitHub Actions IPA workflow](.github/workflows/build-ios-ipa.yml)) and interactive Scriptable widget ([`public/ios_widget_large.js`](public/ios_widget_large.js)).

---

## Architecture Overview

See [`ARCHITECTURE.md`](ARCHITECTURE.md) for a full module map.

```text
atom_workbench/
├── server.js               # Express 5 entry point, .env loader, auth & API route mounting
├── src/
│   ├── config/db.js        # SQLite connection, AsyncLocalStorage dbContext Proxy, schema init
│   ├── routes/             # auth, shortcut, calorie, review, finance, planner, crud, calendar, voice, notify
│   └── services/           # auth, finance*, planner*, food-calorie, lunar, notifier, scheduler, backup, weekly-review
├── public/                 # Vanilla HTML/CSS/JS PWA frontend, iOS themes, Scriptable widget
├── ios_app/                # Native SwiftUI iOS App + WidgetKit extension (XcodeGen project.yml)
├── scripts/                # Hygiene/syntax check (check.js), AI brief sync daemon, remote deploy helper
└── test/                   # Node built-in test runner suite (148 tests using in-memory SQLite)
```

---

## Quick Start

### Option A: Local Node.js (Node >= 20)

```bash
git clone https://github.com/xuehao014321/atom_workbench.git
cd atom_workbench
npm ci
cp .env.example .env
npm start
```

Open `http://localhost:3000` in your browser. On first boot, create the owner account via the UI (or use Guest Mode to explore locally).

### Option B: Docker Compose

```bash
cp .env.example .env
docker compose up -d --build
```

Persistent SQLite databases, per-user tenant DBs, and cold backups are stored on the host in `./data`.

---

## Configuration

All optional integrations degrade gracefully when left unset. Configure them in `.env` (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP listen port |
| `ATOM_PUBLIC_URL` | `http://localhost:3000` | Public base URL used in `.ics` feeds, push links, and sync scripts |
| `ATOM_DB_PATH` | `./database.sqlite` | Primary SQLite file path (use `:memory:` for isolated tests) |
| `ATOM_USER_DB_DIR` | `./data/users` | Directory for isolated per-user SQLite tenant databases |
| `ATOM_BACKUP_DIR` | `./backups` | Directory for automated SQLite cold backups |
| `ATOM_BACKUP_RETENTION_DAYS` | `14` | Days to retain cold backups |
| `ATOM_TIMEZONE` | `Asia/Shanghai` | Timezone for scheduled briefs and reminders |
| `FINANCE_INGEST_TOKEN` | _(empty)_ | Bearer token required by `/api/shortcut/*` endpoints (`503` if unset) |
| `DEEPSEEK_API_KEY` | _(empty)_ | Enables LLM voice parsing and smart bill fallback |
| `VISION_API_KEY` | _(empty)_ | Enables Vision API meal scanning (falls back to offline DB if empty) |
| `FINANCE_EMAIL_USER` / `GMAIL_APP_PASSWORD` | _(empty)_ | Credentials for optional IMAP email statement syncing |

---

## Testing & Verification

Tests run with Node's built-in `node:test` runner and `:memory:` SQLite databases—no external services or production files are touched:

```bash
npm run check      # JS syntax verification across all files + OSS secret/privacy hygiene scan
npm test           # Run full unit & HTTP integration suite (148 tests)
npm run test:ci    # Run check + test sequentially
```

---

## Roadmap

Planned enhancements open for community contributions:

- [#9](https://github.com/xuehao014321/atom_workbench/issues/9) — OpenAPI 3.0 specification and API endpoint reference (`good first issue`)
- [#10](https://github.com/xuehao014321/atom_workbench/issues/10) — Full English i18n coverage across finance and settings views (`good first issue`)
- [#11](https://github.com/xuehao014321/atom_workbench/issues/11) — Optional PostgreSQL / libSQL storage adapter alongside SQLite (`help wanted`)

---

## Documentation & Governance

- **Agent Handbook**: [`AGENTS.md`](AGENTS.md)
- **Architecture Map**: [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Contributing Guide**: [`CONTRIBUTING.md`](CONTRIBUTING.md)
- **Security Policy**: [`SECURITY.md`](SECURITY.md)
- **Code of Conduct**: [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)
- **Changelog**: [`CHANGELOG.md`](CHANGELOG.md)
- **License**: [MIT](LICENSE)
