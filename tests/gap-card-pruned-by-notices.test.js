// The prunes used to count the sort progress card as a notice, so the second info notice raised during a sort took the
// card, and its Cancel, off the screen while the sort still ran.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Notifier } from '../core/notifications.js';
import { ProgressCard } from '../core/progress.js';
import { SortState } from '../core/sorting.js';

// The DOM pieces Notifier.show and updateSort touch, as in sort-glue.test.js and progress-card.test.js.
function fakeEl() {
    const el = {
        className: '',
        textContent: '',
        title: '',
        hidden: false,
        style: {},
        children: [],
        parentNode: null,
        classList: {
            add: (c) => {
                if (!el.classList.contains(c)) el.className = `${el.className} ${c}`.trim();
            },
            remove: (c) => {
                el.className = el.className
                    .split(' ')
                    .filter((x) => x && x !== c)
                    .join(' ');
            },
            contains: (c) => el.className.split(' ').includes(c),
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
        addEventListener() {},
        set innerHTML(html) {
            el.children = [];
            for (const m of String(html).matchAll(/class="([^"]+)"/g)) {
                const part = fakeEl();
                part.className = m[1];
                el.appendChild(part);
            }
        },
        querySelector(selector) {
            const cls = selector.replace('.', '');
            return el.children.find((c) => c.classList.contains(cls)) ?? null;
        },
        // Reads '.a.b:not(.c)', the only selector form the notifier uses.
        querySelectorAll(selector) {
            const [wanted, rest = ''] = selector.split(':not(');
            const has = wanted.split('.').filter(Boolean);
            const not = rest.replace(')', '').split('.').filter(Boolean);
            return el.children.filter(
                (n) => has.every((c) => n.classList.contains(c)) && !not.some((c) => n.classList.contains(c))
            );
        },
    };
    return el;
}

let savedDocument;
let savedSetTimeout;
beforeEach(() => {
    savedDocument = globalThis.document;
    savedSetTimeout = globalThis.setTimeout;
    globalThis.document = { createElement: () => fakeEl() };
    globalThis.setTimeout = () => 1; // no auto-close: only the prune can take an element down
});
afterEach(() => {
    globalThis.document = savedDocument;
    globalThis.setTimeout = savedSetTimeout;
});

/** A running sort with its card up, in the container the notices share (media-viewer.js wires both to one). */
function runningSort() {
    const container = fakeEl();
    const sorting = new SortState();
    sorting.begin('ai-sort', new AbortController());
    const card = new ProgressCard({ container, sorting });
    card.updateSort({ phase: 'Sorting' });
    return { container, card, notifier: new Notifier({ container, autoCloseErrors: () => true }) };
}

describe('the sort card beside notices', () => {
    it('stays up after one info notice', () => {
        const { container, card, notifier } = runningSort();
        notifier.show('first', 'info');
        expect(container.children).toContain(card.element);
    });

    it('stays up after two info notices while the sort runs', () => {
        const { container, card, notifier } = runningSort();
        notifier.show('first', 'info');
        notifier.show('second', 'info');
        expect(container.children.includes(card.element)).toBe(true);
    });

    it('stays up when more than five notices come in', () => {
        const { container, card, notifier } = runningSort();
        for (let i = 0; i < 7; i++) notifier.show(`error ${i}`, 'error');
        expect(container.children.includes(card.element)).toBe(true);
        expect(container.children).toHaveLength(6);
    });
});
