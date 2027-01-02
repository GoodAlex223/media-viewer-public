// Catches M10: a third info notice takes the oldest one off the screen, so at most two are up.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Notifier } from '../core/notifications.js';

// The DOM pieces Notifier.show touches, as in sort-glue.test.js.
function el() {
    const node = {
        className: '',
        textContent: '',
        title: '',
        style: {},
        children: [],
        parentNode: null,
        appendChild(child) {
            child.parentNode = node;
            node.children.push(child);
            return child;
        },
        remove() {
            if (node.parentNode) {
                node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
                node.parentNode = null;
            }
        },
        addEventListener() {},
    };
    return node;
}

function container() {
    const c = el();
    const classes = (n) => n.className.split(' ');
    c.querySelectorAll = (selector) => {
        if (selector === '.notification:not(.sticky)') {
            return c.children.filter((n) => !classes(n).includes('sticky'));
        }
        if (selector === '.notification.info:not(.sticky)') {
            return c.children.filter((n) => !classes(n).includes('sticky') && classes(n).includes('info'));
        }
        throw new Error(`unexpected selector ${selector}`);
    };
    return c;
}

let savedDocument;
let savedSetTimeout;
beforeEach(() => {
    savedDocument = globalThis.document;
    savedSetTimeout = globalThis.setTimeout;
    globalThis.document = { createElement: () => el() };
    globalThis.setTimeout = () => 1; // no auto-close: only the prune can take a notice down
});
afterEach(() => {
    globalThis.document = savedDocument;
    globalThis.setTimeout = savedSetTimeout;
});

describe('showNotification: at most two info notices (M10)', () => {
    it('a third info notice removes the oldest and keeps the other', () => {
        const notifier = new Notifier({ container: container(), autoCloseErrors: () => true });
        const first = notifier.show('first', 'info');
        const second = notifier.show('second', 'info');
        expect(notifier.container.children).toHaveLength(2);
        expect(first.parentNode).toBe(notifier.container); // two may stay up together

        const third = notifier.show('third', 'info');
        expect(notifier.container.children).toHaveLength(2);
        expect(first.parentNode).toBe(null);
        expect(second.parentNode).toBe(notifier.container);
        expect(third.parentNode).toBe(notifier.container);
    });
});
