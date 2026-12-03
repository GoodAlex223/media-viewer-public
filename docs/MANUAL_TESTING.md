# Manual Testing Scenarios

Manual testing checklists and scenarios for Media Viewer.

---

## Pre-Release Testing Checklist

Before any release, verify the following scenarios work correctly.

### Core Navigation

- [ ] Open folder via button
- [ ] Open folder via drag-and-drop
- [ ] Navigate with arrow keys (Left/Right)
- [ ] Navigate with A/D keys
- [ ] View media counter updates correctly
- [ ] Folder info displays correctly

### Single Mode

- [ ] Images display correctly
- [ ] Videos play with controls
- [ ] Video sound works
- [ ] Video skip buttons work (<<, >>)
- [ ] Zoom with mouse wheel
- [ ] Zoom with double-click (1x → 2x → 4x → 1x)
- [ ] Pan when zoomed (drag)
- [ ] ESC resets zoom

### Compare Mode

- [ ] Toggle to compare mode
- [ ] Both images display
- [ ] Click image → enters fullscreen
- [ ] Click again → exits fullscreen
- [ ] ESC exits fullscreen
- [ ] Zoom works independently per image
- [ ] Navigation shows pairs correctly

### Rating Workflow

- [ ] Like button works (Enter/F)
- [ ] Dislike button works (Space/J)
- [ ] Special button works
- [ ] Files move to correct folders
- [ ] Undo restores file (Backspace/Z)
- [ ] Rating notifications appear
- [ ] Rating notifications can be disabled

### Sorting

- [ ] Original order works
- [ ] Random shuffle works
- [ ] Similarity sort works (all 3 algorithms)
- [ ] AI sort works
- [ ] Sorting progress displays
- [ ] Sorting can be cancelled
- [ ] Sorting results cached

### Settings (F1)

- [ ] Help overlay opens
- [ ] Folder configuration works
- [ ] Settings persist after restart
- [ ] Toggle rating notifications
- [ ] Toggle auto-close errors

### Error Handling

- [ ] Invalid files show error notification
- [ ] Remove button removes failed file
- [ ] Errors can be dismissed
- [ ] Multiple errors stack correctly
- [ ] Auto-close setting works

---

## Feature-Specific Testing

### Video Fullscreen Toggle (2025-12-29)

- [ ] Compare mode: click image → enters fullscreen
- [ ] Compare mode: click image again → exits fullscreen
- [ ] Compare mode: click video → enters fullscreen
- [ ] Compare mode: click video again → exits fullscreen
- [ ] Compare mode: double-click video in fullscreen → exits (no zoom)
- [ ] Compare mode: overlay buttons work in fullscreen
- [ ] Compare mode: ESC key → exits fullscreen
- [ ] Normal mode: zoom still works

---

### Rating Data Safety (2026-11-02, G3)

A bulk label has no on-screen sign: read it in the folder's `.bulk_rated.json` (`good` and `bad` list file names). The badge is the AI score, shown while the AI order is on.

- [ ] Bulk-rate a pair (Both good), reopen the folder: both names are still under `good`. The first pair can differ, since a reopened folder has lost the AI order
- [ ] Move a bulk-rated file with Like: its name leaves `good`. Undo it: the file is back in its original folder, with its name in `good` and the same badge
- [ ] The same with a special move and with a compare-pair move
- [ ] Press a rating key repeatedly while a large folder opens: no file moves until the first file is on screen
- [ ] Close the window during background extraction: it closes, and on reopening the folder the extracted features are not recomputed
- [ ] With a very large cache and unsaved entries (close during extraction; a clean visit has nothing to save and shows no note), close the window: a "Saving before closing" note appears after a moment, and closing again quits at once
- [ ] Lock `.bulk_rated.json` in another program, or give it a UTF-8 BOM, and open the folder: a warning says ratings cannot be read; bulk-rate a pair and check the file on disk is unchanged
- [ ] Press Tournament mode so a prompt opens, then press a rating key: nothing moves. Then Tab or Shift+Tab to the Like button behind the prompt and press Enter: nothing moves
- [ ] With a tournament prompt open, Tab to change-folder and pick another folder: the prompt closes, and that folder's saved tournament is untouched
- [ ] Ctrl+R and Ctrl+Shift+R do nothing, and the View menu has no Reload; F12 still opens developer tools

### The Rating-Data Tail (2026-11-19, G2)

- [ ] Bulk-rate a pair (Both good), then break one file of it (replace its bytes with text, keeping the name). Open it so its load fails, press **Remove** on the "Failed to load image" toast, and close and reopen the folder: its name is still under `good` in `.bulk_rated.json`, and the file is listed again
- [ ] In compare mode, rate a pair (Like one, Dislike the other). Delete the disliked file from the dislike folder in Explorer, then press Ctrl+A: the liked file is back in the source folder and on screen, and a toast says "Could not restore … Press Undo to try it again". Press Ctrl+A again: the same toast, and the restored file is listed once
- [ ] Start a tournament, pick a winner, and within half a second open another folder from ▾: the first folder's `.tournament_state.json` has `gamesPlayed` one higher than before the pick
- [ ] In a folder whose first file is a large JXL, open another folder from ▾ while the JXL is still loading: the new folder's first file is shown alone, and Like moves that file

---

## Platform-Specific Testing

### Windows

- [ ] Alt+F4 closes application
- [ ] File paths with spaces work
- [ ] Long file paths work

### macOS

- [ ] Cmd+Q closes application
- [ ] Retina display renders correctly

### Linux

- [ ] Standard keyboard shortcuts work
- [ ] Various file systems supported

---

## Performance Testing

### Large Folders

- [ ] 100+ files loads smoothly
- [ ] 1000+ files loads (may take time)
- [ ] Navigation remains responsive

### Sorting Performance

- [ ] Similarity sort completes for 100 images
- [ ] Progress indicator updates smoothly
- [ ] Sorting doesn't freeze UI

### Memory Usage

- [ ] Memory stable after extended use
- [ ] No memory leaks when navigating

---

## Regression Testing

After any code change, verify:

1. Core navigation still works
2. Rating workflow still works
3. Both view modes work
4. Settings persist correctly

---

*Last Updated: 2026-11-19*
