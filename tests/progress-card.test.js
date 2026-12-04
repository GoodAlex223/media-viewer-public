// core/progress.js (v2 P1b plan Task 2): the sort-progress card and the plain-text progress notification, which share
// one element (CLAUDE.md § Active gotchas). computeSortProgressView's cases and the M7 Cancel case moved here from
// tests/media-viewer-utils.test.js and tests/similarity-sort-glue.test.js with their assertions unchanged.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProgressCard, computeSortProgressView } from '../core/progress.js';
import { SortState } from '../core/sorting.js';

// The few DOM pieces the card touches: elements with a class list, children, listeners, and an innerHTML that builds
// one child per class="…" in the static markup.
function fakeEl(tag = 'div') {
    const el = {
        tagName: tag.toUpperCase(),
        className: '',
        style: {},
        hidden: false,
        textContent: '',
        parentNode: null,
        children: [],
        listeners: {},
        classList: {
            add: (c) => {
                if (!el.classList.contains(c)) el.className = `${el.className} ${c}`.trim();
            },
            remove: (c) => {
                el.className = el.className
                    .split(/\s+/)
                    .filter((x) => x && x !== c)
                    .join(' ');
            },
            contains: (c) => el.className.split(/\s+/).includes(c),
        },
        appendChild(child) {
            child.parentNode = el;
            el.children.push(child);
            return child;
        },
        remove() {
            if (el.parentNode) {
                el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
                el.parentNode = null;
            }
        },
        addEventListener(type, fn) {
            (el.listeners[type] ??= []).push(fn);
        },
        click() {
            for (const fn of el.listeners.click ?? []) fn();
        },
        set innerHTML(html) {
            for (const c of el.children) c.parentNode = null;
            el.children = [];
            for (const m of String(html).matchAll(/class="([^"]+)"/g)) {
                const part = fakeEl();
                part.className = m[1];
                el.appendChild(part);
            }
        },
        querySelector(selector) {
            const cls = selector.replace(/^\./, '');
            for (const c of el.children) {
                if (c.classList.contains(cls)) return c;
                const deep = c.querySelector(selector);
                if (deep) return deep;
            }
            return null;
        },
    };
    return el;
}

let savedDocument;
beforeEach(() => {
    savedDocument = globalThis.document;
    globalThis.document = { createElement: (tag) => fakeEl(tag) };
});
afterEach(() => {
    globalThis.document = savedDocument;
});

function makeCard() {
    const container = fakeEl();
    const sorting = new SortState();
    return { card: new ProgressCard({ container, sorting }), container, sorting };
}

describe('computeSortProgressView', () => {
    it('determinate: phase, clamped percent, comma-grouped counts', () => {
        const v = computeSortProgressView({ phase: 'Building graph', current: 12400, total: 24000 });
        expect(v).toEqual({
            phase: 'Building graph',
            determinate: true,
            percent: 52,
            countsText: '12,400 / 24,000',
        });
    });

    it('indeterminate when total is missing or zero', () => {
        const a = computeSortProgressView({ phase: 'Loading…', current: null, total: null });
        expect(a.determinate).toBe(false);
        expect(a.percent).toBeNull();
        expect(a.countsText).toBe('');
        const b = computeSortProgressView({ phase: 'Loading…', current: 0, total: 0 });
        expect(b.determinate).toBe(false);
    });

    it('clamps percent to 100 when current exceeds total', () => {
        expect(computeSortProgressView({ phase: 'x', current: 30, total: 24 }).percent).toBe(100);
    });
});

// M7: a card drawn by Show's placement (no sort running) has no abort to reach, so it shows no Cancel.
describe('updateSort: Cancel only while a sort can be cancelled (M7)', () => {
    it('hides Cancel on a card drawn with no sort running, and shows it while a sort runs', () => {
        const { card, sorting } = makeCard();
        card.updateSort({ phase: 'Placing new files', current: 1, total: 2 });
        const cancel = card.element.querySelector('.progress-cancel');
        expect(cancel.hidden).toBe(true);

        const similarity = new AbortController();
        sorting.begin('similarity', similarity);
        card.updateSort({ phase: 'Computing hashes', current: 1, total: 2 });
        expect(card.element.querySelector('.progress-cancel')).toBe(cancel); // the same card
        expect(cancel.hidden).toBe(false);

        sorting.end(similarity);
        sorting.begin('ai-sort', new AbortController());
        card.updateSort({ phase: 'Sorting…' });
        expect(cancel.hidden).toBe(false);
    });

    it("Cancel aborts the active run's controller", () => {
        const { card, sorting } = makeCard();
        const c = new AbortController();
        sorting.begin('ai-sort', c);
        card.updateSort({ phase: 'Sorting…' });
        card.element.querySelector('.progress-cancel').click();
        expect(c.signal.aborted).toBe(true);
    });
});

describe('the shared element', () => {
    it('updateText rebuilds a sort card into text form, and clear removes it', () => {
        const { card, container } = makeCard();
        card.updateSort({ phase: 'Sorting…' });
        const el = card.element;
        card.updateText('Scoring 3 / 9');
        expect(card.element).toBe(el);
        expect(el.classList.contains('notification-progress')).toBe(false);
        expect(el.querySelector('.progress-message').textContent).toBe('Scoring 3 / 9');
        card.clear();
        expect(card.element).toBe(null);
        expect(container.children).toEqual([]);
    });
});

// Show's finally (G2 PR #85 review #14, M8): a sort card with no sort running can only be Show's leftover. These cases
// moved here from tests/similarity-sort-glue.test.js's Show block, where the rule lived in Show's finally.
describe('clearIfOrphaned', () => {
    it('keeps a sort card while a sort runs', () => {
        const { card, sorting } = makeCard();
        sorting.begin('similarity', new AbortController());
        card.updateSort({ phase: 'Computing hashes', current: 1, total: 2 });
        card.clearIfOrphaned();
        expect(card.element).not.toBe(null);
    });

    it('keeps a text-form card', () => {
        const { card } = makeCard();
        card.updateText('Scoring 3 / 9');
        card.clearIfOrphaned();
        expect(card.element).not.toBe(null);
    });

    it('keeps a sort card while an AI sort runs', () => {
        const { card, sorting } = makeCard();
        sorting.begin('ai-sort', new AbortController());
        card.updateSort({ phase: 'Sorting…' });
        card.clearIfOrphaned();
        expect(card.element).not.toBe(null);
    });

    // PR #85 review #14: scoring's text replaced the placement's card, then the placement re-created a sort card.
    // Owned by form at the clear, not by a snapshot from before: the re-created card is cleared.
    it('clears a sort card re-created over a text card, with nothing running', () => {
        const { card, container } = makeCard();
        card.updateText('Scoring 3 / 9');
        card.clear();
        card.updateSort({ phase: 'Placing new files', current: 1, total: 2 });
        card.clearIfOrphaned();
        expect(card.element).toBe(null);
        expect(container.children).toEqual([]);
    });

    it('clears a sort card with nothing running', () => {
        const { card, container } = makeCard();
        card.updateSort({ phase: 'Placing new files', current: 1, total: 2 });
        card.clearIfOrphaned();
        expect(card.element).toBe(null);
        expect(container.children).toEqual([]);
    });
});
