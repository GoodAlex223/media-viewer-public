# PROJECT.md

Project-specific configuration. Universal rules are in [CLAUDE.md](CLAUDE.md).

**Last Updated**: 2026-12-03

---

## Project Overview

**Media Viewer** is an Electron-based desktop application for browsing, rating, and managing media files (images and videos) with visual similarity sorting and ML-based prediction features.

### Tech Stack

| Component | Technology |
|-----------|------------|
| Language | JavaScript (ES6+) |
| Framework | Electron 39.x |
| UI | HTML/CSS (no framework) |
| Testing | Vitest (unit) + Playwright (E2E) — for current counts run `npm test` / `npm run test:e2e` |
| CI/CD | No CI service; gates are local Husky hooks (pre-commit + pre-push) |

---

## Project Structure

| Component | Location | Purpose |
|-----------|----------|---------|
| Entry Point | `main.js` | Electron main process |
| Security Bridge | `preload.js` | IPC context bridge |
| Core UI | `media-viewer.js` | Renderer process, most UI logic |
| Core renderer code (v2) | `core/` | Module host, host API types, F1's Modules section, notifications; the sort run, progress card, order commit, hash JXL queue and features service (P1b) |
| Main code in folders (v2) | `main/` | Module registry, per-folder module files, module IPC |
| Modules (v2) | `modules/<id>/` | First-party modules: `similarity/`, the similarity sort (P1b) |
| Sorting | `modules/similarity/workers/sorting-worker.js` | Web Worker for the similarity sort's algorithms |
| ML Features | `ml-worker.js`, `ml-model.js` | ML prediction |
| Feature Extraction | `feature-worker.js`, `feature-extractor.js` | Image feature extraction |
| Face Detection | `face-detector.js` | Face detection features |
| Config | `package.json` | Dependencies and scripts |

---

## Commands

### Development

```bash
# Install dependencies
npm install

# Run application
npm start

# Run unit tests (Vitest)
npm test

# Run E2E tests (Playwright + Electron)
npm run test:e2e
```

### Code Quality

```bash
npm run lint          # ESLint (lint:fix to auto-fix)
npm run format        # Prettier (format:check to verify only)
# No type checking (plain JavaScript)
# Husky pre-commit: secret scan -> docs-index guard -> CLAUDE.md size warning (never blocks) -> lint-staged -> unit tests
# Husky pre-push: line ratchet (refuses a merge over scripts/renderer-line-ceiling.txt, or with core/ and the root-level renderer files over scripts/renderer-core-line-ceiling.txt) -> conditional E2E, hidden windows (skipped when a push changes only paths the app never loads)
# Per-check bypass: SKIP=<check> git commit|push — secrets, docs-index, lint-staged, vitest | ratchet, e2e (see CLAUDE.md)
```

---

## Critical Systems (Tier Classification)

| Tier | Description | Examples | Modification Rules |
|------|-------------|----------|-------------------|
| 1 | Critical | `preload.js` (security bridge), file move handlers in `main.js` | Requires explicit user approval |
| 2 | Important | `ml-worker.js`, `modules/similarity/workers/sorting-worker.js` (performance-critical) | Requires plan review |
| 3 | Standard | `media-viewer.js` (UI logic) | Standard workflow |
| 4 | Low-risk | Documentation, styles.css | Proceed with normal care |

---

## Project-Specific Conventions

### Naming Conventions

| Element | Convention | Example |
|---------|------------|---------|
| Functions | camelCase, verb-first | `loadMedia`, `showNotification` |
| Classes | PascalCase | `MinHeap`, `VPTree`, `MediaViewer` |
| Constants | UPPER_SNAKE_CASE | `MAX_NOTIFICATIONS` |
| DOM IDs | kebab-case | `media-container`, `folder-info` |
| CSS Classes | kebab-case | `file-info-panel`, `zoom-indicator` |

### Code Patterns

- **Renderer under modularization**: most UI logic in `media-viewer.js` (class-based); subsystems move into ES modules on the v2.0 pattern (FullscreenManager, TournamentManager, MlTrainingManager, FeatureCacheStore, ZoomManager done), and [v2](docs/superpowers/specs/2026-10-22-v2-modules-design.md) carries the rest into `core/` and `modules/` (the similarity sort was the first module, P1b)
- **IPC Communication**: Main process handles file operations, renderer handles UI
- **Event-driven**: DOM events trigger state changes and UI updates
- **Web Workers**: CPU-intensive operations (sorting, ML) run in workers

### Error Handling

- User-facing errors shown via notification system (bottom-right corner)
- Console logging for debugging
- Graceful degradation when features unavailable
- Error notifications can be configured to auto-close or persist

---

## External Dependencies

### APIs

| Service | Purpose | Docs Location |
|---------|---------|---------------|
| Electron | Desktop app framework | [electronjs.org](https://electronjs.org) |
| perceptual hash | Image similarity | the app's own block-mean hash, modules/similarity/ui/perceptual-hash.js |
| @vladmandic/face-api | Face detection | npm package |
| ffprobe-static | Video metadata | npm package |

### Configuration

| Variable | Purpose | Location |
|----------|---------|----------|
| likeFolder | Destination for liked files | localStorage |
| dislikeFolder | Destination for disliked files | localStorage |
| specialFolder | Destination for special files | localStorage |
| showRatingNotifications | Toggle rating confirmations | localStorage |
| autoCloseErrors | Toggle error auto-close | localStorage |

---

## Domain-Specific Documentation

| Document | Purpose |
|----------|---------|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, data flows |
| [docs/PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Decisions, patterns, lessons learned |
| [docs/planning/TODO.md](docs/planning/TODO.md) | Active tasks |
| [docs/planning/DONE.md](docs/planning/DONE.md) | Completed tasks |
| [docs/planning/BACKLOG.md](docs/planning/BACKLOG.md) | Unprioritized ideas |

---

## Known Limitations

1. **Large renderer file**: `media-viewer.js` is 9,911 lines (2026-12-05, after v2 P1b) - v2 shrinks it phase by phase, and no phase may grow it ([GOALS.md](docs/planning/GOALS.md) Objective 2)
2. **No TypeScript**: Plain JavaScript with no type checking
3. **No CI service**: all gates are local Husky hooks; a bypassed hook has no server-side backstop
4. **Sandbox disabled**: Required for file operations but reduces security

---

## Repository

- **Code and pull requests**: `GoodAlex223/media-viewer-public`. Its first commit holds the whole project and no
  earlier history.
- **Earlier history**: `GoodAlex223/media-viewer`, the archive repository. It is private for good and gets no new
  commits (the owner's decision, 2026-12-03). A commit ID from before that first commit, and PR #1 to #104, belong
  there. IDs from before the 2026-11-19 rewrite translate through
  [docs/archive/commit-id-map-2026-11-19.txt](docs/archive/commit-id-map-2026-11-19.txt).
- **Reading the earlier history**: this repository's `git log` and `git blame` stop at its root commit, `5b677c93`,
  which has the same files as the archive's last commit. Look in the archive whenever a question reaches back past
  2026-12-03: why a line exists, when a bug came in, what a review said, or a commit or PR an older doc cites.
  - The main checkout has the archive as the remote `archive`. In another clone, add it first, with the owner's
    GitHub access: `git remote add archive https://github.com/GoodAlex223/media-viewer.git && git fetch archive`.
  - `git log archive/main -- <path>` and `git blame archive/main -- <path>` continue a file's history. Here, a line
    unchanged since 2026-12-03 blames to the root commit; blame it on `archive/main` to see where it came from.
  - `git show <id>` shows a commit an older doc cites.
  - PR #1–#104: `gh pr view <N> --repo GoodAlex223/media-viewer --json title,body,state,mergeCommit` for the PR,
    and `gh api repos/GoodAlex223/media-viewer/issues/<N>/comments --jq '.[].body'` for its review rounds
    (inline ones: `…/pulls/<N>/comments`). `gh pr view --comments` fails here on a GitHub deprecation error.
  - Never push to `archive`, and never make it public. Its history still holds what the public repository was
    cleaned of.
- **Citing a pull request**: by its merge commit (`✅ <merge-SHA>`), never a bare "PR #N". Numbering restarted at #1
  and collides with the earlier repository's #1–#104. Use the full URL where a link is needed.

---

## Contact / Ownership

| Role | Contact |
|------|---------|
| Maintainer | goodalex223 |

---

*For universal Claude Code rules, see [CLAUDE.md](CLAUDE.md).*
*For documentation index, see [docs/README.md](docs/README.md).*
