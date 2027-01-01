// Catches M20: the PNG canary is painted see-through, so the worker check also covers how alpha is drawn; the JPEG one
// is opaque. Run against a fake canvas that tracks one thing: whether a fill has made the whole picture opaque.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { makeCanaryImages } from '../modules/similarity/ui/main-thread-hash.js';

// A CSS colour's alpha: the last number of an rgba(), or 1 for a plain #rrggbb.
function alphaOf(color) {
    const match = color.match(/^rgba\(.*,\s*([\d.]+)\)$/);
    return match ? Number(match[1]) : 1;
}

function fakeCanvas() {
    const canvas = { width: 0, height: 0, opaque: false };
    const ctx = {
        fillStyle: '#000000',
        createLinearGradient: () => {
            const colors = [];
            return { colors, addColorStop: (_at, color) => colors.push(color) };
        },
        fillRect(x, y, w, h) {
            const colors = this.fillStyle.colors ?? [this.fillStyle];
            const whole = x === 0 && y === 0 && w === canvas.width && h === canvas.height;
            if (whole && colors.every((c) => alphaOf(c) === 1)) {
                canvas.opaque = true;
            }
        },
        clearRect: () => {},
        beginPath: () => {},
        arc: () => {},
        fill: () => {},
    };
    canvas.getContext = () => ctx;
    canvas.toBlob = (done, type) => done({ type, opaque: canvas.opaque });
    return canvas;
}

beforeEach(() => {
    vi.stubGlobal('document', { createElement: () => fakeCanvas() });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('makeCanaryImages (M20)', () => {
    it('paints an opaque JPEG and a see-through PNG', async () => {
        const images = await makeCanaryImages();
        expect(images).toEqual([
            { name: 'canary-jpeg', blob: { type: 'image/jpeg', opaque: true } },
            { name: 'canary-png', blob: { type: 'image/png', opaque: false } },
        ]);
    });
});
