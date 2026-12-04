// Similarity sort (G2 hash sort off the renderer) — pure logic: no DOM, no IPC, no MediaViewer state.
// Spec: docs/superpowers/specs/2026-10-19-g2-hash-sort-off-renderer-design.md
// media-viewer.js imports this file as a namespace (`import * as SimilaritySort`), so an extracted-method
// unit test supplies every function through one global (`globalThis.SimilaritySort`).
// alignToLive and the user mark (takeUserMark, userActedSince) moved to core/order.js in v2 P1b (plan D3): they read
// core state, and this file moves into the similarity module, which may not import core.

export const HASH_SAVE_EVERY = 1000;
export const HASH_SAVE_INTERVAL_MS = 60_000;

/** Whether the hash cache is due a save: every HASH_SAVE_EVERY new hashes, or HASH_SAVE_INTERVAL_MS with any. */
export function isHashSaveDue({ newSinceSave, lastSaveAt, now }) {
    return newSinceSave >= HASH_SAVE_EVERY || (newSinceSave > 0 && now - lastSaveAt >= HASH_SAVE_INTERVAL_MS);
}
