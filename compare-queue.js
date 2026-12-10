// compare-queue.js — the queue of compare mode with no sort: the pair on screen is the files at `cursor` and
// `cursor + 1`. Pure functions, imported by media-viewer.js as a namespace (CompareQueue).
// Plan: docs/planning/plans/2026-11-16_g2-compare-special-move-place.md (G2).

/**
 * The cursor after a special move took one file of the pair out of the list. The partner stays on screen: on the
 * left with the file after it, or, when nothing follows it, on the right with the file before it. A partner that
 * is not in the list keeps the cursor, clamped so a pair exists.
 * @param {number} partnerIndex the partner's index after the removal, or -1
 * @param {number} length the list's length after the removal
 * @param {number} cursor the cursor before the move
 */
export function cursorAfterSpecialMove(partnerIndex, length, cursor) {
    if (partnerIndex < 0) {
        return Math.min(cursor, Math.max(0, length - 2));
    }
    return partnerIndex + 1 < length ? partnerIndex : Math.max(0, partnerIndex - 1);
}

/**
 * Where an undone special move puts its file back, and the cursor that shows the pair again. While the list is as
 * the move left it, the file goes back at its own index, which is exact. Once anything moved the partner (a re-sort,
 * or a removal with no history: the missing-file or undecodable-JXL skip, the load-error toast's Remove), that index
 * means nothing, so the file goes next to its partner on its old side. With the partner gone too, it goes at its index,
 * clamped to the list. The cursor is the lower of the pair's two indices, clamped so a pair exists.
 * @param {{ side: 'left'|'right', movedIndex: number, listUnchanged: boolean, partnerIndex: number, length: number }} p
 *   `listUnchanged`: the same order generation, and the partner at the index it had after the move (an AI-sorted
 *   pair is not a pair of neighbours, so adjacency cannot tell). `partnerIndex` and `length` describe the list now,
 *   before the insertion.
 * @returns {{ insertAt: number, cursor: number }}
 */
export function planSpecialUndo({ side, movedIndex, listUnchanged, partnerIndex, length }) {
    let insertAt;
    if (listUnchanged || partnerIndex < 0) {
        insertAt = Math.min(Math.max(0, movedIndex), length);
    } else {
        insertAt = side === 'left' ? partnerIndex : partnerIndex + 1;
    }
    let first = insertAt;
    if (partnerIndex >= 0) {
        first = Math.min(insertAt, partnerIndex >= insertAt ? partnerIndex + 1 : partnerIndex);
    }
    return { insertAt, cursor: Math.min(first, Math.max(0, length - 1)) };
}

/**
 * Next: the pair two files on. A step that would pass the end first shows the last pair, so the last file of an
 * odd-length list is shown; from the last pair it wraps to the first.
 */
export function nextPairCursor(cursor, length) {
    if (cursor >= length - 2) {
        return 0;
    }
    return Math.min(cursor + 2, length - 2);
}

/**
 * Previous: the pair two files back. A step that would pass the start first shows the first pair, so the first
 * file is shown from an odd cursor; from the first pair it wraps to the last.
 */
export function previousPairCursor(cursor, length) {
    if (cursor <= 0) {
        return Math.max(0, length - 2);
    }
    return Math.max(0, cursor - 2);
}

/**
 * The cursor after a pair rating took both files of the pair at `cursor` out of the list. The next two files slide
 * into place; a single file left after it pairs with the file before it; with nothing after it, the wrap.
 * @param {number} cursor the pair's index before the removal: removeFileFromList clamps the cursor itself, which
 *   makes the last pair of an even list and the pair before an odd list's last file look alike afterwards
 * @param {number} length the list's length after the removal
 */
export function cursorAfterPairRemoval(cursor, length) {
    if (cursor <= length - 2) {
        return cursor;
    }
    return cursor === length - 1 ? Math.max(0, length - 2) : 0;
}

/**
 * The cursor after a render skipped a file of the pair at `pairIndex` (missing on disk, or an undecodable JXL). The
 * other file stays on screen, as after a special move (`cursorAfterSpecialMove`); with both gone, as after a pair
 * rating (`cursorAfterPairRemoval`).
 * @param {number} pairIndex the pair's index before the removals
 * @param {number} partnerIndex the remaining file's index after the removals, or -1 when both files are gone
 * @param {number} length the list's length after the removals
 */
export function cursorAfterSkip(pairIndex, partnerIndex, length) {
    return partnerIndex >= 0
        ? cursorAfterSpecialMove(partnerIndex, length, pairIndex)
        : cursorAfterPairRemoval(pairIndex, length);
}

/**
 * Where an undone pair rating puts its two files back, in the order to insert them, and the cursor on the pair.
 * While the order is unchanged since the rating, each goes back at its own index, the lower first, which is exact
 * (an index past the end is clamped, so the two stay together). After a re-sort, or with no recorded index, they go
 * to the end, left then right. The cursor is the first insertion, the pair's left file with no sort.
 * @param {object} first the rating's first history entry: `compareSide`, `listIndex` (the file's index before the
 *   rating), `orderGeneration`, `prevPairIndex`
 * @param {object} second the rating's second entry: `compareSide`, `listIndex`
 * @param {number} orderGeneration the order generation now
 * @param {number} length the list's length now, before the insertions
 * @returns {{ left: object, right: object, inserts: Array<{ side: 'left'|'right', at: number }>, cursor: number,
 *   pairIndex: number|null }} the entries by side, and the AI pair number to go back to (null: leave it)
 */
export function planPairUndo(first, second, orderGeneration, length) {
    const [left, right] = first.compareSide === 'right' ? [second, first] : [first, second];
    const orderUnchanged = first.orderGeneration === orderGeneration;
    const exact = orderUnchanged && Number.isInteger(left.listIndex) && Number.isInteger(right.listIndex);
    const sides = exact && right.listIndex < left.listIndex ? ['right', 'left'] : ['left', 'right'];
    const inserts = sides.map((side, k) => {
        const own = (side === 'left' ? left : right).listIndex;
        return { side, at: exact ? Math.min(Math.max(0, own), length + k) : length + k };
    });
    const pairIndex = orderUnchanged && Number.isInteger(first.prevPairIndex) ? first.prevPairIndex : null;
    return { left, right, inserts, cursor: inserts[0].at, pairIndex };
}

/**
 * Whether the history's top two entries are one pair rating's (G2 rating-data tail, member 4): the second carries
 * `pairOf`, the first. Two compareMode entries that merely sit together (a special move over a rating's second, an
 * orphan over a rating, a lone leftover) are not a pair.
 * @param {object[]} history moveHistory
 * @returns {boolean}
 */
export function isPairOnTop(history) {
    const top = history.at(-1);
    return history.length >= 2 && top.pairOf !== undefined && top.pairOf === history.at(-2);
}

/**
 * Where the one file of an undone pair rating that came back goes, the other's restore having failed (member 3).
 * While the order is unchanged since the rating, its own index, one less when the lost file was before it; otherwise
 * the end. The AI pair number follows planPairUndo's rule.
 * @param {{ back: object, lost: object, first: object }} entries the two entries, and the rating's first (it carries
 *   `orderGeneration` and `prevPairIndex`)
 * @param {number} orderGeneration the order generation now
 * @param {number} length the list's length now, before the insertion
 * @returns {{ at: number, pairIndex: number|null }}
 */
export function planLoneUndo({ back, lost, first }, orderGeneration, length) {
    const orderUnchanged = first.orderGeneration === orderGeneration;
    let at = length;
    if (orderUnchanged && Number.isInteger(back.listIndex)) {
        const shift = Number.isInteger(lost.listIndex) && lost.listIndex < back.listIndex ? 1 : 0;
        at = Math.min(Math.max(0, back.listIndex - shift), length);
    }
    const pairIndex = orderUnchanged && Number.isInteger(first.prevPairIndex) ? first.prevPairIndex : null;
    return { at, pairIndex };
}
