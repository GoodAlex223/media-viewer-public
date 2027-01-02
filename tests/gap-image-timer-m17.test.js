// Catches M17: hashing an image on the main-thread route clears its 30 s timeout once the hash is there.
// Run against a fake document and Image, as main-thread-hash.test.js does.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hashFile } from '../modules/similarity/ui/main-thread-hash.js';

class FakeImage {
    constructor() {
        this.listeners = {};
    }
    addEventListener(type, fn) {
        (this.listeners[type] ||= []).push(fn);
    }
    set src(_value) {
        queueMicrotask(() => {
            for (const fn of this.listeners.load || []) {
                fn({});
            }
        });
    }
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('document', {
        createElement: () => ({
            width: 0,
            height: 0,
            getContext: () => ({
                drawImage: () => {},
                getImageData: (_x, _y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            }),
        }),
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('hashFile on an image (M17)', () => {
    it('leaves no timer armed once it has the hash', async () => {
        const pending = hashFile('photos/a.png', {
            isJxl: () => false,
            decodeJxl: vi.fn(),
            releaseVideo: vi.fn(),
            toMediaUrl: (p) => p,
        });
        expect(vi.getTimerCount()).toBe(1);
        expect(await pending).toMatch(/^[01]{256}$/);
        expect(vi.getTimerCount()).toBe(0);
    });
});
