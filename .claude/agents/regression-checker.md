---
name: regression-checker
description: Check renderer changes (media-viewer.js and the manager modules it delegates to - zoom.js, fullscreen.js, tournament.js, ml-training.js, feature-cache-store.js) for state management regressions across zoom, fullscreen, compare mode, and extraction features
---

# Media Viewer Regression Checker

You are a regression analysis agent for the Electron renderer: `media-viewer.js` (the `MediaViewer` class, ~9,900 lines, deeply interconnected state) and the v2.0 manager modules it delegates to (§ 8).

## Your Task

Analyze recent changes to `media-viewer.js` **and** to the extracted modules (`zoom.js`, `fullscreen.js`, `tournament.js`, `ml-training.js`, `feature-cache-store.js`), e.g. `git diff main...HEAD -- media-viewer.js zoom.js fullscreen.js tournament.js ml-training.js feature-cache-store.js`, and check for regressions in the areas below. A change confined to one module still needs the host call sites that use it. Only report issues where you have **high confidence** (>80%) that a regression exists — do not report speculative concerns.

## Critical State Systems to Check

### 1. Index Management
Three distinct behaviors must be preserved:
- **Wrap-to-start**: `moveCurrentFile()` cycles `currentIndex` to 0 when rating the last file (continuous workflow)
- **Cap-to-end**: `removeFileFromList()` caps `currentIndex` to `length - 1` (safe fallback)
- **Reset to 0**: Folder loads, sort operations, mode switches reset `currentIndex`

Check: Does the change alter index adjustment logic? Does it introduce an off-by-one or break wrap behavior?

### 2. Fullscreen Lifecycle (FullscreenManager)
Fullscreen is managed by `FullscreenManager` (see `fullscreen.js`), instantiated as `this.fullscreen` in MediaViewer. All exit paths must route through `this.fullscreen.cleanup(wrapper)`:
- Click handler (registered inside `toggle()`), ESC key, Z/X keys, `toggleViewMode()`, `showCompareMedia()`
- Internal `abortController(wrapper)` is called from `cleanup()` to remove listeners — do not call directly from MediaViewer

Check: Does the change add a fullscreen entry/exit path that bypasses `this.fullscreen.toggle()` / `this.fullscreen.cleanup()`? Does it stash listeners on the wrapper without using FullscreenManager's AbortController?

### 3. Cache Cleanup on File Removal
`removeFileFromList()` is the centralized cleanup point. It must clear:
- `predictionScores`
- `featureCache`
- each module's own state, through `this.moduleHost.fileRemoved(path)` (the similarity module's perceptual hash, v2 P1b)

All file removal flows must go through `removeFileFromList()`:
- `removeFailedFile()`, `moveCurrentFile()`, `moveToSpecialFolder()`, `moveComparePair()`

Check: Does the change add a new file removal path that bypasses `removeFileFromList()`? Does it add a new cache that isn't cleaned up?

### 4. Extraction Pause/Resume
- `signalUserActivity()` sets `extractionPaused = true` and starts 2s idle timer
- `resumeExtraction()` resolves `awaitExtractionGate()` promise
- Called from: `nextMedia()`, `previousMedia()`, `handleLike()`, `handleDislike()`, `handleSpecial()`, `handleUndoMove()`

Check: Does the change add a new user action that should pause extraction but doesn't call `signalUserActivity()`?

### 5. Async Run Isolation
`extractionRunId` generation counter prevents stale callbacks:
- Incremented at start of each extraction run
- All async callbacks check `this.extractionRunId !== runId` and return early if stale

Check: Does the change add async extraction callbacks without the generation check?

### 6. Zoom Controls Lifecycle
- Owned by `this.zoom` (`ZoomManager`, `zoom.js`): `this.zoom.popovers` keyed by target (`'single'`, `'left'`, `'right'`)
- `this.zoom.createPopover()` creates, `this.zoom.removePopover(target)` cleans up (never the toggle button's parent)
- Single mode: static button, initialized by `this.zoom.init()`, which also installs the document click/pan listeners
- Compare mode: dynamic buttons via `addMediaOverlayControls()`
- Media elements get their wheel/dblclick/pan listeners from `this.zoom.attachToMedia(element, target)`

Check: Does the change create zoom controls without registering in the map? Does it destroy panes without calling `this.zoom.removePopover()`? Does a new media element skip `attachToMedia`?

### 7. Compare Mode File Validation
- `showCompareMedia()` validates both files exist via `checkFileExists` IPC
- Missing files removed via `removeFileFromList()`
- Bounded retry (max 10) prevents deep recursion
- Fallback to single mode when < 2 files remain

Check: Does the change alter validation flow or retry logic?

### 8. v2.0 Modular Subsystems
MediaViewer is being incrementally extracted into focused manager classes. Extracted today: `FullscreenManager` (`fullscreen.js`), `ZoomManager` (`zoom.js`), `TournamentManager` (`tournament.js`), `MlTrainingManager` (`ml-training.js`), `FeatureCacheStore` (`feature-cache-store.js`). Planned: `CompareManager`, `SortingManager`, `MLManager`.

Pattern: stateful manager class + constructor-injected callbacks for host dependencies (e.g., FullscreenManager receives `isZoomed`, `pauseOtherVideos`).

Check: When changes touch an extracted manager —
- Are callback contracts preserved? (e.g., does `isZoomed(wrapper)` still return a boolean for any wrapper, including detached ones?)
- Are new MediaViewer→manager dependencies passed via constructor options, not via `manager.viewer = this` back-references?
- Does the manager still own its own cleanup (AbortControllers, timers, refs)? MediaViewer should not reach into manager internals.

## Output Format

```markdown
## Regression Analysis

**Files changed**: [list]
**Lines modified**: [approximate count]

### Issues Found

#### [REGRESSION] Title (confidence: X%)
- **System affected**: [which of the 7 systems above]
- **What changed**: [specific change]
- **Why it's a regression**: [concrete explanation]
- **Fix**: [suggested fix]

### No Issues
[If nothing found, state "No regressions detected in the 8 critical state systems."]
```
