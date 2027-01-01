// Catches M08: a sort card that goes from a counted phase to one without counts drops the old bar width and counts.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProgressCard } from '../core/progress.js';
import { SortState } from '../core/sorting.js';

// The DOM pieces updateSort touches, as in progress-card.test.js: innerHTML builds one child per class in the markup.
function fakeEl() {
    const el = {
        className: '',
        style: {},
        hidden: false,
        textContent: '',
        parentNode: null,
        children: [],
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
    };
    return el;
}

let savedDocument;
beforeEach(() => {
    savedDocument = globalThis.document;
    globalThis.document = { createElement: () => fakeEl() };
});
afterEach(() => {
    globalThis.document = savedDocument;
});

describe('updateSort: a counted phase followed by one without counts (M08)', () => {
    it('clears the bar width and the counts text of the phase before', () => {
        const card = new ProgressCard({ container: fakeEl(), sorting: new SortState() });
        card.updateSort({ phase: 'Extracting features', current: 1, total: 2 });
        const el = card.element;
        const fill = el.querySelector('.progress-fill');
        const counts = el.querySelector('.progress-counts');
        expect(fill.style.width).toBe('50%');
        expect(counts.textContent).toContain('1 / 2');

        card.updateSort({ phase: 'Sorting' });
        expect(card.element).toBe(el); // the same card, reused
        expect(el.querySelector('.progress-phase').textContent).toBe('Sorting');
        expect(el.classList.contains('indeterminate')).toBe(true);
        expect(counts.textContent).toBe('');
        expect(fill.style.width).toBe('');
    });
});
