# Contributing to Atom Workbench

Thank you for your interest in contributing to **Atom Workbench**!

## Getting Started

1. Fork the repository and clone your fork locally:
   ```bash
   git clone https://github.com/<your-username>/atom_workbench.git
   cd atom_workbench
   npm ci
   cp .env.example .env
   ```
2. Check [`ARCHITECTURE.md`](ARCHITECTURE.md) and [`AGENTS.md`](AGENTS.md) before making changes so new code matches the project's modular structure.

## Development Workflow

1. Create a focused branch from `master` (e.g., `feat/finance-export` or `fix/ics-timezone`).
2. Keep pull requests small and scoped to one feature or bug fix.
3. Follow [Conventional Commits](https://www.conventionalcommits.org/) for commit messages (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
4. If you change any file under `public/`, bump `CACHE_NAME` in [`public/sw.js`](public/sw.js) and the asset query version in [`public/index.html`](public/index.html).
5. Add or update unit/integration tests under [`test/`](test/) using Node's built-in `node:test` runner and `:memory:` SQLite.

## Verification Checklist

Run the full CI check locally before opening a pull request:

```bash
npm run test:ci
```

This runs:
- `npm run check` — JavaScript syntax checks and a hygiene scan ensuring no secrets or personal identifiers are hardcoded.
- `npm test` — All 148+ unit and HTTP integration tests.

## Pull Request Expectations

- Ensure CI passes on Node.js 20 and 22.
- Fill out the [Pull Request template](.github/PULL_REQUEST_TEMPLATE.md).
- Never commit personal databases (`*.sqlite`), `.env` files, or build artifacts (`*.ipa`).
