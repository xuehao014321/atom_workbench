# Changelog

All notable changes to **Atom Workbench** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Open-source governance files: MIT `LICENSE`, English/Chinese READMEs (`README.md`, `README.zh-CN.md`), `AGENTS.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, and issue/PR templates.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) testing Node.js 20 and 22, plus Dependabot automation (`.github/dependabot.yml`).
- Zero-dependency syntax & OSS hygiene checker (`npm run check` -> `scripts/check.js`).
- Containerized self-hosting support via `Dockerfile`, `docker-compose.yml`, and `.dockerignore`.
- Configurable `ATOM_USER_DB_DIR` and `FINANCE_EMAIL_USER` environment variables with automatic database parent directory creation.
- Multi-line expandable notes across cards and drawers, slide-up mobile finance entry drawer, mobile horizontal overflow lock, and hidden card scrollbars.

### Changed
- Removed hardcoded personal domains, email addresses, and personal website links in favor of environment-driven configuration (`ATOM_PUBLIC_URL`, `ATOM_ICS_DOMAIN`, `FINANCE_EMAIL_USER`).
- Bumped Service Worker cache version (`atom-v106`).

## [2.0.0] - 2026-11-29

### Added
- Multi-tenant authentication with `scrypt`, invite-code gate, per-user SQLite isolation (`AsyncLocalStorage`), and local guest sandbox.
- Multi-currency finance workbench (`amount_minor` integer-cent precision), CSV/XLSX import with cross-source deduplication, IMAP email statement auto-sync with pending ZIP unlock queue, notification-first rules + AI fallback, manual-edit protection, and AA split / income breakdown views.
- Recurring planner engine with 4-state task lifecycle, 1900–2100 Chinese Lunar calendar converter, `.ics` Apple Calendar subscription feed, daily/weekly reviews, and AI Daily Brief sync.
- Fitness & workout tri-page interlock and multimodal Vision AI calorie scanner with offline nutrition database fallback.
- Native SwiftUI + WidgetKit iOS app (`ios_app/`) with GitHub Actions IPA build workflow and interactive Scriptable widget.
- Automated SQLite cold backups and scheduled push notifications (Bark, PushPlus, ServerChan, Webhook).
