---
name: new-e2e-test
description: Create a new Playwright E2E test file for the Electron media viewer app, following project test patterns, helper utilities, and fixture conventions
---

# E2E Test Authoring

Create a new Playwright E2E test file in `tests/e2e/` following project conventions.

## Test File Template

Every E2E test file follows this structure:

```js
import { test, expect } from '@playwright/test';
import {
    launchApp,
    closeApp,
    loadFolder,
    seedLocalStorage,
    mockFolderDialog,
    createTempFixtureDir,
    waitForMedia,
    waitForNotification,
} from './helpers/electron-app.js';

test.describe('<Feature Name>', () => {
    let electronApp, page, tmpFixtures;

    test.beforeEach(async () => {
        tmpFixtures = await createTempFixtureDir(['red-1x1.png', 'green-1x1.png', 'blue-1x1.png']);
        ({ electronApp, page } = await launchApp());
        // Optional: seed localStorage for rating/folder config
        // await seedLocalStorage(page, { customLikeFolder: tmpFixtures.likeDir });
        await loadFolder(page, tmpFixtures.dir);
        await waitForMedia(page);
    });

    test.afterEach(async () => {
        // Null guards: a beforeEach that threw leaves these undefined, and a TypeError here
        // would mask the real failure (CLAUDE.md § Testing (E2E)).
        if (electronApp) {
            await closeApp(electronApp);
        }
        if (tmpFixtures) {
            await tmpFixtures.cleanup();
        }
    });

    test('description of behavior', async () => {
        // test body
    });
});
```

## Required Conventions

### Imports
- Always import from `'./helpers/electron-app.js'` — never create custom launch logic.
- Only import helpers you actually use.

### Lifecycle
- `launchApp()` in beforeEach — returns `{ electronApp, page }`. The window is hidden (G2): nothing appears on the user's screens, and the page still behaves as visible. Pass `launchApp({ showWindow: true })` only for a test shown to need a real window, with a comment naming what needs it and the run that showed it. To watch a run, set `MV_E2E_SHOW_WINDOWS=1` in the shell.
- `closeApp(electronApp)` in afterEach — handles Windows process tree cleanup. Never `.catch` it: it throws when main hit an uncaught error during the test (a hidden launch records Electron's error box instead of showing it), and that must fail the test. Cleanup that must still run goes in a `finally`.
- Every launch runs on its own empty temp profile, which `closeApp` removes unless the test failed (then it stays in `%TEMP%\mv-e2e-launch-*` for its session log). A test whose later launch must see what an earlier one saved passes `launchApp({ profileDir })`, a folder it made with `mkdtemp`, to every launch, and removes it with `removeProfileDir(profileDir)` in `afterEach`, after `closeApp`: like `closeApp`'s own profile, it is kept when the test failed. Close and remove in `afterEach`, not in the test's `finally`: in the body Playwright has not recorded a failure yet, so the folder and its log would go. Read a launch's log with `sessionLogPath(electronApp)`.
- `tmpFixtures.cleanup()` in afterEach — removes temp dirs.
- **Guard every cleanup** (`if (electronApp)`, `if (tmpFixtures)`, `if (page)`): when `beforeEach` throws, these are undefined, and an unguarded call throws a TypeError that hides the original failure. A test that needs no fixtures sets `tmpFixtures = null` and relies on the same guard.

### Fixtures
- Available in `tests/e2e/fixtures/`: `red-1x1.png`, `green-1x1.png`, `blue-1x1.png`, `normal-320x240.png`, `wide-short-64x4.png`, `static.jxl`, `tiny.mp4` (`generate.js` rebuilds the images). Note: `tiny.mp4` currently fails to load in the Playwright runs — see WEEKLY G3 before relying on video playback.
- `createTempFixtureDir(names)` copies to a temp dir with `liked/`, `disliked/`, `special/` subdirs.
- Always use temp fixtures — never reference fixture dir directly.

### Accessing MediaViewer State
- Read state: `await page.evaluate(() => window.mediaViewer.propertyName)`
- Call methods: `await page.evaluate(() => window.mediaViewer.methodName())`
- Get current file: `await page.evaluate(() => { const mv = window.mediaViewer; return mv.mediaFiles[mv.currentIndex].name; })`

### DOM Interaction Gotchas
- **Overlay interception**: `.media-container` overlay blocks pointer events on nav/rating buttons. Use `{ force: true }` on clicks or call methods via `page.evaluate()`.
- **Keyboard shortcuts**: Use `page.keyboard.press('Key')` — works without overlay issues. A main-process shortcut (`before-input-event`, e.g. F12 for DevTools) never sees it: send the key with `webContents.sendInputEvent` from `electronApp.evaluate` instead.
- **Settings panel**: Open with `page.keyboard.press('F1')`, wait for `#helpOverlay.show`.
- **Folder dialogs**: Mock with `mockFolderDialog(electronApp, path)` before clicking browse buttons.
- **localStorage sync**: Use `seedLocalStorage(page, kvMap)` — it syncs both localStorage AND live MediaViewer instance properties.
- **Lucide**: vendored in `vendor/lucide/` and served same-origin — no stub needed.
- **Settings move**: `launchApp()` skips the one-time `localStorage` move by default; pass `{ migrationMarker }` only in a test of the move itself.

### Waits and Timing
- `waitForMedia(page)` — wait for `.media-display` to be visible after loading.
- `waitForNotification(page, 'text')` — wait for notification with specific text.
- `page.waitForTimeout(500)` — use after file operations (move/copy) that need filesystem sync.
- `page.waitForSelector('#selector')` — wait for DOM elements.
- `page.waitForFunction(() => condition)` — wait for arbitrary JS conditions.

### Assertions
- DOM visibility: `await expect(locator).toBeVisible()` / `.toBeHidden()`
- File existence: `await expect(access(join(dir, name))).resolves.toBeUndefined()`
- State values: `expect(await page.evaluate(() => expr)).toBe(expected)`

## File Naming
- Name: `tests/e2e/<feature-name>.test.js`
- Match existing pattern: `app-launch.test.js`, `navigation.test.js`, `rating.test.js`, `compare-mode.test.js`, `fullscreen.test.js`, `zoom.test.js`

## Running
```bash
npm run test:e2e                           # all E2E tests
npx playwright test tests/e2e/file.test.js # single file
```

## Checklist Before Finalizing
- [ ] Uses `launchApp()`/`closeApp()` from helpers (never custom Electron launch); no `showWindow: true` without a comment saying why
- [ ] Cleans up temp fixtures in afterEach
- [ ] Uses `{ force: true }` for button clicks blocked by overlay
- [ ] No network dependencies (CDN already stubbed)
- [ ] Test file is in `tests/e2e/` with `.test.js` extension
- [ ] Runs side by side with other files: its own temp folders, no fixed path it writes, nothing it relies on from another test (every launch starts on an empty profile)
