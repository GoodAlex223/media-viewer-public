// Catches M19: a JXL frame's blob URL stays valid until its image has loaded, and is revoked after that.
// Run against a fake document and an Image that, like a browser's, cannot load a URL already revoked.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hashFile } from '../modules/similarity/ui/main-thread-hash.js';

let liveUrls;

class FakeImage {
    constructor() {
        this.listeners = {};
    }
    addEventListener(type, fn) {
        (this.listeners[type] ||= []).push(fn);
    }
    set src(url) {
        // The load starts after the code that set src has run.
        queueMicrotask(() => {
            const type = liveUrls.has(url) ? 'load' : 'error';
            for (const fn of this.listeners[type] || []) {
                fn(type === 'error' ? { message: 'URL revoked' } : {});
            }
        });
    }
}

beforeEach(() => {
    liveUrls = new Set();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
        liveUrls.add('blob:frame0');
        return 'blob:frame0';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
        liveUrls.delete(url);
    });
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('hashFile on a JXL (M19)', () => {
    it('hashes frame 0 from a URL still valid at load, then revokes it', async () => {
        const hash = await hashFile('photos/a.jxl', {
            isJxl: () => true,
            decodeJxl: async () => ({ frames: [{ pngBytes: new Uint8Array([1, 2, 3]) }] }),
            releaseVideo: vi.fn(),
            toMediaUrl: (p) => p,
        });
        expect(hash).toMatch(/^[01]{256}$/);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
        expect(liveUrls.size).toBe(0);
    });
});
