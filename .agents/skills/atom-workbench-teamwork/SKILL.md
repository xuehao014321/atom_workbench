---
name: atom-workbench-teamwork
description: Reusable multi-agent (/teamwork Swarm) collaboration framework for Atom Workbench (日常集). Defines strict non-overlapping file ownership, nested-git workspace safeguards, cross-layer handoff protocol, verifier redlines, and ready-to-use swarm brief templates.
---

# Atom Workbench (`日常集`) Multi-Agent Teamwork Skill

Use this skill as the Coordinator playbook whenever developing features, upgrades, or fixes in `atom_workbench/` via `/teamwork` (native Swarm).

> **Companion files**:
> - Architecture map: [ARCHITECTURE.md](../../../ARCHITECTURE.md)
> - Project memory: [projectbrief.md](../../memory/projectbrief.md), [systemPatterns.md](../../memory/systemPatterns.md), [activeContext.md](../../memory/activeContext.md), [progress.md](../../memory/progress.md)
> - Human quickstart (CN): [TEAMWORK_GUIDE.md](../../../TEAMWORK_GUIDE.md)

---

## 1. Repository Layout & Strict File Ownership Matrix

Two workers editing the same file is the failure mode to design out before spawning. Every worker receives an explicit **Owns** list and **Must NOT touch** list in its brief.

| Role ID | Primary Responsibility | Exclusive File Ownership (`atom_workbench/...`) | Forbidden Scope |
| :--- | :--- | :--- | :--- |
| **`backend-api`** | DB schema, tenant proxy wiring, Express route mounting, request/response contracts, auth gates | `server.js`<br>`src/config/db.js`<br>`src/routes/*.js` (`auth.js`, `calendar.js`, `calorie.js`, `crud.js`, `finance.js`, `notify.js`, `planner.js`, `shortcut.js`, `voice.js`) | Must NOT edit `src/services/*.js`, `public/*`, `test/*.test.cjs`, or `.agents/` |
| **`core-services`** | Domain logic, parsers, AI/heuristic engines, SQLite stores, cron scheduler, lunar/calorie/finance engines | `src/services/*.js` (`auth.js`, `finance.js`, `finance-capture.js`, `finance-email.js`, `finance-notification-ai.js`, `finance-notification-rules.js`, `finance-parser.js`, `finance-store.js`, `food-calorie.js`, `lunar.js`, `notifier.js`, `planner.js`, `planner-store.js`, `scheduler.js`, `voice-details.js`) | Must NOT edit `server.js`, `src/config/db.js`, `src/routes/*.js`, `public/*`, or `test/*.test.cjs` |
| **`frontend-ui`** | Views, CSS, client state/fetch calls, PWA manifest & Service Worker cache busting | `public/index.html`, `public/widget_preview.html`<br>`public/*.js` (`app.js`, `auth.js`, `calorie-scanner.js`, `finance.js`, `ios_widget_large.js`, `lunar.js`, `planner-recurrence.js`, `sw.js`)<br>`public/*.css` (`style.css`, `auth.css`, `calorie-scanner.css`, `finance.css`)<br>`public/manifest.json` | Must NOT edit `server.js`, `src/*`, `test/*.test.cjs`, or `.agents/` |
| **`qa-verifier`** | Cross-layer contract audit, redline checks, deterministic offline tests (`node --test`), `npm test` execution | **Mode A (Pure Verifier)**: Read-only across entire repo.<br>**Mode B (Test Author + Verifier)**: Owns ONLY `test/*.test.cjs` (17 existing suites + new `*.test.cjs`); read-only on `server.js`, `src/*`, `public/*` | Must NEVER edit application code (`server.js`, `src/*`, `public/*`). Reports `REJECT: <file + issue>` to author rather than fixing app code itself |
| **`coordinator`** | Task decomposition, schema-freeze arbitration, final integration, git hygiene, docs/memory updates | `ARCHITECTURE.md`<br>`.agents/memory/*.md`<br>`TEAMWORK_GUIDE.md`<br>`.agents/skills/**` | Does NOT write app code while workers are active; updates docs/memory only after `qa-verifier` passes |

### Scaling Rules (Stay Lean)
- **Single-layer task** (e.g., UI-only tweak or parser-only fix): spawn **1 author + 1 `qa-verifier`**, not all 4 roles.
- **Sub-module sharding**: If two independent services or UI modules change in parallel (e.g., `finance.js` vs `calorie-scanner.js`), assign exact filenames per worker—never overlapping globs.
- **Root-level scripts**: Do NOT create ad-hoc `rebuild_v*.js`, `fix_*.js`, or `check_*.js` scripts in `atom_workbench/`. Keep temporary scripts out of git (use `.scratch/` if strictly needed and clean up before finishing).

---

## 2. Critical Workspace & Git Caveat (Nested Repository)

`atom_workbench/` is a **nested git repository** inside a non-git parent workspace (`UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/`).

1. **Default Isolation Strategy (`inherit` + Disjoint Ownership)**:
   - Because the parent workspace is not a git repository, Antigravity's `workspace:"share"` or `workspace:"branch"` may not automatically isolate `atom_workbench/.git` branches cleanly across workers.
   - **Recommended**: Keep workers on `workspace:"inherit"` and enforce **100% disjoint file ownership** from Section 1.
   - If true git isolation is ever required for risky refactors, Coordinator must explicitly manage `git -C atom_workbench worktree` or branches and merge/land them before killing workers.
2. **Never-Commit List** (verify against `atom_workbench/.gitignore` and `git -C atom_workbench status -s`):
   - `outputs/` (currently untracked in `atom_workbench/` — never `git add -A` blindly)
   - `data/`, `*.sqlite`, `*.sqlite-journal`, `*.sqlite-wal`, `*.sqlite-shm`, `*.sqlite.bak*`, `*.db`, `*.db-journal`
   - `.env`, `.env.*` (keep only `.env.example` tracked)
   - `node_modules/`, `.scratch/`, `*.log`, `*.zip`
3. **Command Prefixing**:
   - Always run commands targeting `atom_workbench` explicitly (e.g., `npm --prefix atom_workbench test`, `git -C atom_workbench status -s`).

---

## 3. Cross-Layer Handoff Protocol & Board Etiquette

```
[Phase 1: Schema & Contract Freeze]
  backend-api (src/config/db.js, src/routes/*.js, server.js)
        │  posts #seq with exact table/columns + endpoint payloads
        ├──────────────────────────┐
        ▼                          ▼
[Phase 2: Parallel Implementation]
  core-services              frontend-ui
  (src/services/*.js)        (public/* + public/sw.js bump)
        │                          │
        └──────────┬───────────────┘
                   ▼  both post #seq completion to @qa-verifier
[Phase 3: Verification & Redline Gate]
  qa-verifier
  (audits #seq contracts, runs `npm --prefix atom_workbench test`, checks redlines)
        │  REJECT -> @<author> (loop until fixed)
        │  VERIFIED PASS -> @coordinator
        ▼
[Phase 4: Coordinator Integration]
  Update .agents/memory/*.md (+ ARCHITECTURE.md if routes/services/tests changed)
  Verify `git -C atom_workbench status -s`, kill workers, post `[done] <summary>`
```

### Board Etiquette (Token & Quota Discipline)
- **No greetings / no empty acks**: Never post "ready", "acknowledged", or "working on it". First post is a result, contract, or concrete blocker.
- **Reference by `#seq`**: Point peers to earlier contracts via `#4` instead of copy-pasting payloads (`@frontend-ui build against API contract in #4`).
- **`@mention` is a wakeup doorbell, never a CC**:
  - Each `@name` wakes that worker and consumes a turn.
  - On peer handoffs, tag **only** the next acting peer (`@qa-verifier`, or `@backend-api` on a `REJECT`).
  - Tag `@coordinator` **only** when: (a) final `VERIFIED PASS` is ready, (b) a blocker/scope conflict requires arbitration, or (c) no next peer exists.
- **Sleep free**: When waiting on another peer, call `post_message` + `swarm_wait{since:<last_seen_seq>}` in the same turn.

---

## 4. Project Redlines Checklist (Mandatory `qa-verifier` Gate)

Before posting `VERIFIED PASS`, `qa-verifier` MUST verify all five redlines:

1. **Multi-Tenant DB Isolation (`auth-multiuser.test.cjs`)**
   - Every user-facing `/api/*` route in `server.js` is mounted **after** `app.use('/api', authMiddleware)` (only `/api/auth`, token-gated `/api/shortcut`, and `/api/fitness` / `calorieRouter` are mounted prior).
   - Services and routes query through the `db` Proxy in `src/config/db.js` (`dbContext` `AsyncLocalStorage`), never bypassing tenant isolation via `rawDb` in request handlers.
   - `test/auth-multiuser.test.cjs` passes without relaxation.
2. **Service Worker Cache Version Bump (`public/sw.js`)**
   - Any change to static assets listed in `ASSETS_TO_CACHE` or fetched by `public/sw.js` (`index.html`, `style.css`, `calorie-scanner.css`, `calorie-scanner.js`, `auth.css`, `auth.js`, `app.js`, `finance.js`, `finance.css`, `planner-recurrence.js`, `lunar.js`, `manifest.json`, `favicon.svg`) MUST increment `CACHE_NAME` in `public/sw.js` (e.g., `'atom-v72'` -> `'atom-v73'`).
   - Matching `?v=N` query params in `public/index.html` are updated consistently when modified.
3. **Offline & Deterministic Test Suite (`npm --prefix atom_workbench test`)**
   - All tests in `test/*.test.cjs` (currently 17 files) MUST pass via `npm --prefix atom_workbench test` (`node --test test`).
   - Tests MUST use `ATOM_DB_PATH=:memory:` or `new sqlite3.Database(':memory:')` and MUST NOT touch `database.sqlite` on disk.
   - Tests MUST NOT make live paid API calls (`DEEPSEEK_API_KEY`, `VISION_API_KEY`) or real IMAP connections; inject stubs/mocks (`requestAI`, mock `fetch`, or local HTTP fixtures) as demonstrated in `test/finance-notification-ai.test.cjs` and `test/calorie-scanner.test.cjs`.
   - Zero skipped or relaxed assertions.
4. **Zero Frontend / Backend Contract Drift**
   - Endpoint paths, HTTP methods, JSON field names, `amount_minor` integer cents handling, soft-delete semantics (`deleted_at`, `?include_deleted=1`, `/restore`, `?hard=1`), and error codes match between `public/*.js`, `src/routes/*.js`, and `src/services/*.js`.
5. **Repo & Secret Hygiene**
   - `git -C atom_workbench status -s` contains zero `.sqlite`, `.env`, `outputs/`, `node_modules/`, or unintended stray scripts.
   - No hardcoded API keys or user credentials added to tracked files.

---

## 5. Ready-to-Use `/teamwork` Brief Templates

Copy and fill `<placeholders>` when spawning workers via `swarm{action:"add"}`. Always add `monitor` if `swarm_monitor` is available, and set a short `swarm{action:"title"}`.

### Template A: Fullstack Feature (DB + Route + Service + UI/PWA + Tests)

- **Title**: `feat: <feature-name>`
- **`backend-api`** (`inherit`):
  > You own ONLY `atom_workbench/server.js`, `atom_workbench/src/config/db.js`, and `atom_workbench/src/routes/<route>.js`. Do NOT edit `src/services/`, `public/`, `test/`, or `.agents/`.
  > Task: Implement DB schema migration in `src/config/db.js` and protected Express route(s) behind `authMiddleware` in `server.js` for `<feature>`. Keep multi-tenant `db` Proxy isolation intact.
  > Done: Post `#seq` to `@core-services`, `@frontend-ui`, and `@qa-verifier` containing exact SQL table/columns, HTTP routes, request/response JSON shapes, and error codes. Then wait for review feedback.
- **`core-services`** (`inherit`):
  > You own ONLY `atom_workbench/src/services/<service>.js`. Do NOT edit `server.js`, `src/config/db.js`, `src/routes/`, `public/`, `test/`, or `.agents/`.
  > Task: Wait for `@backend-api` to post the frozen schema/API contract (or check board `#<seq>`), then implement `<business logic>` using the `db` Proxy from `src/config/db.js` with injectable external dependencies for offline testing.
  > Done: Post implemented function signatures and edge-case behavior to `@qa-verifier` (tag `@backend-api` if route wiring needs adjustment).
- **`frontend-ui`** (`inherit`):
  > You own ONLY `atom_workbench/public/<files>` and `atom_workbench/public/sw.js` (plus `public/index.html` script/style tags if needed). Do NOT edit `server.js`, `src/`, `test/`, or `.agents/`.
  > Task: Wait for `@backend-api`'s frozen API contract, then build the UI and client fetch integration in `public/` for `<feature>`. Bump `CACHE_NAME` in `public/sw.js` (e.g., `atom-v72` -> `atom-v73`) and matching `?v=` query strings in `public/index.html`.
  > Done: Post changed `public/` files, new `CACHE_NAME`, and API calls used to `@qa-verifier`.
- **`qa-verifier`** (`inherit`):
  > You own ONLY `atom_workbench/test/<feature>.test.cjs` (do NOT edit `server.js`, `src/`, `public/`, or `.agents/`).
  > Task: Wait for `@backend-api`, `@core-services`, and `@frontend-ui` completion posts. Audit frontend/backend contract alignment and all 5 Project Redlines (multi-tenant isolation, `sw.js` cache bump, `ATOM_DB_PATH=:memory:`, zero live paid API calls, clean `git -C atom_workbench status -s`). Add deterministic offline regression tests in `test/<feature>.test.cjs` and run `npm --prefix atom_workbench test`.
  > Done: If any check fails, reply `REJECT: <file + issue>` directly to the owning author. Once all tests pass and redlines hold, post `VERIFIED PASS` with exact test counts to `@coordinator`.

### Template B: Finance / AI Parser Upgrade

- **Title**: `finance: <upgrade-name>`
- **`core-services`** (`inherit`):
  > You own ONLY `atom_workbench/src/services/<finance-parser|finance-capture|finance-notification-ai|finance-notification-rules|finance-email|finance-store>.js`. Do NOT edit `src/routes/`, `public/`, or `test/`.
  > Task: Upgrade `<parsing/rule/AI fallback>` keeping `amount_minor` integer precision, idempotency/deduplication, and dependency injection (`requestAI` / mockable transport) intact.
  > Done: Post exact behavior & exported fields to `@backend-api` (if route contract changes) or directly to `@qa-verifier`.
- **`backend-api`** *(omit if route/schema unchanged)* (`inherit`):
  > You own ONLY `atom_workbench/src/routes/finance.js` (and `shortcut.js` / `db.js` if specified). Expose `<endpoint/fields>` behind `authMiddleware` (or token-verified `shortcut.js`). Post contract `#seq` to `@frontend-ui` and `@qa-verifier`.
- **`frontend-ui`** *(omit if backend-only)* (`inherit`):
  > You own ONLY `atom_workbench/public/finance.js`, `atom_workbench/public/finance.css`, `atom_workbench/public/index.html`, and `atom_workbench/public/sw.js`. Update UI for `<feature>` and bump `CACHE_NAME` in `public/sw.js`. Post summary to `@qa-verifier`.
- **`qa-verifier`** (`inherit`):
  > You own ONLY `atom_workbench/test/<finance-suite>.test.cjs`. Add offline test cases (mocking `requestAI` / IMAP, using `:memory:` SQLite), verify zero live API calls, check `sw.js` bump if `public/` changed, and run `npm --prefix atom_workbench test`. Post `REJECT` to author or `VERIFIED PASS` to `@coordinator`.

### Template C: UI + PWA Update

- **Title**: `ui: <view-or-pwa-change>`
- **`frontend-ui`** (`inherit`):
  > You own ONLY `atom_workbench/public/<target.html|css|js>` and `atom_workbench/public/sw.js`. Do NOT edit `server.js`, `src/`, or `test/`.
  > Task: Implement `<UI/PWA update>` against existing endpoints in `src/routes/`. Bump `CACHE_NAME` in `public/sw.js` and asset `?v=` tags in `public/index.html` (and update `ASSETS_TO_CACHE` if any new static asset is added).
  > Done: Post changed files, new `CACHE_NAME`, and endpoints consumed to `@qa-verifier`.
- **`qa-verifier`** (read-only, `inherit`):
  > Read-only verifier; do NOT edit any files. Verify `public/` calls match existing `src/routes/*.js` contracts, confirm `public/sw.js` `CACHE_NAME` was bumped and `ASSETS_TO_CACHE` covers any new files, verify `git -C atom_workbench status -s`, and run `npm --prefix atom_workbench test`. Post `REJECT` to `@frontend-ui` or `VERIFIED PASS` to `@coordinator`.

### Template D: Bugfix + Regression Test

- **Title**: `fix: <short-bug-name>`
- **`<layer-author>`** (`backend-api` or `core-services` or `frontend-ui`, `inherit`):
  > You own ONLY `atom_workbench/<exact-file(s)>`. Do NOT edit `test/` or unrelated modules.
  > Task: Fix `<repro + root cause>`. If touching `public/`, bump `CACHE_NAME` in `public/sw.js`.
  > Done: Post root cause + diff summary to `@qa-verifier`.
- **`qa-verifier`** (`inherit`):
  > You own ONLY `atom_workbench/test/<relevant>.test.cjs`. Write a minimal offline regression test reproducing `<bug>` using `:memory:` SQLite / mocked external calls, confirm the fix resolves it, run `npm --prefix atom_workbench test`, and verify redlines (`auth-multiuser.test.cjs`, `sw.js` if `public/` changed, clean `git status`). Post `REJECT` to `@<layer-author>` or `VERIFIED PASS` to `@coordinator`.
