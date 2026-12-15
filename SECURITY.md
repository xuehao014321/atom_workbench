# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.x` (`master`) | Yes |
| `< 2.0.0` | No |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

If you discover a security vulnerability in Atom Workbench:

1. Use **GitHub Private Vulnerability Reporting** (`Security` tab -> `Report a vulnerability`) on `xuehao014321/atom_workbench`.
2. Include steps to reproduce, affected routes or files, and potential impact.

Maintainers will acknowledge receipt promptly, investigate, and coordinate disclosure once a fix is ready.

## Security Architecture Highlights

- **Per-Tenant Database Isolation**: Authenticated accounts are isolated via `AsyncLocalStorage` (`dbContext`) into separate SQLite databases under `ATOM_USER_DB_DIR`.
- **Authentication**: Passwords are hashed using Node.js `crypto.scrypt` with random salts and verified in constant time; sessions are HTTP-only token records.
- **Shortcut & Automation Gate**: `/api/shortcut/*` endpoints require a configured `FINANCE_INGEST_TOKEN` Bearer token and fail closed (`503`) if unconfigured.
- **Secret Hygiene**: Local AI session sync (`scripts/sync-antigravity-daily.js`) redacts tokens and API keys before upload, and `npm run check` scans source files for accidentally hardcoded credentials.
