# AGENTS.md — Contributor & AI Agent Handbook

This file provides repository-specific guidance for OpenAI Codex and human contributors working on **Atom Workbench**.

## Project Snapshot
- **Stack**: Node.js (`>=20`), Express 5, SQLite (`sqlite3`), vanilla HTML/CSS/JS PWA (`public/`), SwiftUI + WidgetKit (`ios_app/`).
- **Entry Point**: [`server.js`](server.js)
- **Detailed Architecture Map**: [`ARCHITECTURE.md`](ARCHITECTURE.md)

## Setup & Verification Commands
```bash
npm ci
npm run check      # Syntax check across server/src/public/scripts/test + OSS hygiene scan
npm test           # Runs node --test test (uses ATOM_DB_PATH=:memory:, ~2s)
npm run test:ci    # Recommended pre-PR check
```

To run the local server safely without touching production files:
```bash
ATOM_DB_PATH=:memory: PORT=3000 node server.js
```

## Critical Invariants (Do Not Break)
1. **Route Mounting Order (`server.js`)**:
   - `/api/auth` and `/api/shortcut` MUST be mounted **before** `app.use('/api', authMiddleware)`.
   - `/api/shortcut/*` uses `FINANCE_INGEST_TOKEN` Bearer auth and rejects all calls with `503` when unset or `401` on mismatch. Never introduce hardcoded fallback tokens.
2. **Multi-Tenant Isolation (`src/config/db.js`, `src/services/auth.js`)**:
   - Never bypass `dbContext` (`AsyncLocalStorage`) or instantiate ad-hoc `sqlite3.Database` handles inside request handlers.
   - Always route finance/planner calls through `finance-store.js` and `planner-store.js` proxies so tenant databases under `ATOM_USER_DB_DIR` remain isolated.
3. **No Hardcoded Secrets or Personal Identifiers**:
   - Never hardcode API keys, tokens, personal domains, or personal email addresses. Read configuration from `process.env` (`ATOM_PUBLIC_URL`, `FINANCE_EMAIL_USER`, `FINANCE_INGEST_TOKEN`, etc.). `npm run check` enforces this rule.
4. **Frontend PWA Cache Busting**:
   - Whenever you modify any file in `public/`, bump `CACHE_NAME` in [`public/sw.js`](public/sw.js) and increment the corresponding `?v=...` query parameter in [`public/index.html`](public/index.html).
5. **Zero External DB Dependencies & Test Isolation**:
   - Keep `npm test` self-contained using Node's built-in `node:test` runner and `:memory:` SQLite. Never make tests depend on external network APIs or `database.sqlite` on disk.
6. **File Hygiene**:
   - Never commit `.env`, `*.sqlite*`, `data/`, `backups/`, `outputs/`, or `*.ipa`.
