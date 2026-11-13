# Atom Workbench Active Context

## Current Snapshot
- **Git HEAD**: `64a7382` (`feat(workbench): add Apple Health sync, trash recycle bin, calorie scanner and finance parser enhancements`) inside nested repository `atom_workbench/`.
- **Test Baseline**: `npm test` (`node --test test`) passes **124 / 124** assertions across **17** `.test.cjs` files (`0` failures, `0` skipped).
- **PWA Cache Version**: `CACHE_NAME = 'atom-v72'` in `public/sw.js`.

## Active Work Focus
- Setting up the `.agents/` multi-agent collaboration framework for `atom_workbench`:
  - `.agents/memory/` (`projectbrief.md`, `systemPatterns.md`, `activeContext.md`, `progress.md`)
  - `.agents/skills/atom-workbench-teamwork/SKILL.md`
  - `TEAMWORK_GUIDE.md`
  - Updated `ARCHITECTURE.md` reflecting current routes, services, frontend modules, tests, and `.agents/` workflow.

## Workspace & Git Notes
- **Nested Git Repo**: `atom_workbench/` is its own git repository inside the non-git parent workspace `UCCD2063 ARTIFICIAL INTELLIGENCE TECHNIQUES/`. Always run git commands with `git -C atom_workbench ...`.
- **Untracked `outputs/`**: `git -C atom_workbench status -s` currently reports `?? outputs/` (contains `portrait-previews`). Leave `outputs/` untracked and never stage or commit it (alongside `.env`, `*.sqlite`, `data/`, `node_modules/`).
