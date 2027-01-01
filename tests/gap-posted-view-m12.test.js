// Catches M12: posted bytes that are a view into a larger buffer are hashed as that view, not as the whole buffer.
// The handler installs itself only in a worker, so a fake worker scope is in place before the module loads.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

class FakeWorkerScope {
    constructor() {
        this.posts = [];
        this.onmessage = null;
    }
    postMessage(message) {
        this.posts.push(message);
    }
}

let scope;
let decoded; // the blobs handed to the browser's decoder

beforeEach(async () => {
    scope = new FakeWorkerScope();
    decoded = [];
    vi.stubGlobal('WorkerGlobalScope', FakeWorkerScope);
    vi.stubGlobal('self', scope);
    vi.stubGlobal(
        'OffscreenCanvas',
        class {
            getContext() {
                return {
                    drawImage: () => {},
                    getImageData: (_x, _y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
                };
            }
        }
    );
    vi.stubGlobal('createImageBitmap', async (blob) => {
        decoded.push(blob);
        return { close: () => {} };
    });
    vi.resetModules();
    await import('../modules/similarity/workers/hash-worker.js');
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('hash-worker.js on posted bytes (M12)', () => {
    it('hashes only the bytes of a view into a larger buffer', async () => {
        const pngBytes = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        const backing = new Uint8Array(64);
        backing.set(pngBytes, 16);
        const view = backing.subarray(16, 16 + pngBytes.length);
        await scope.onmessage({ data: { type: 'hash', id: 3, bytes: view } });
        expect(scope.posts).toEqual([
            {
                type: 'result',
                id: 3,
                ok: true,
                hash: expect.stringMatching(/^[01]{256}$/),
                info: { type: 'png', format: null, icc: false },
            },
        ]);
        expect(decoded).toHaveLength(1);
        expect([...new Uint8Array(await decoded[0].arrayBuffer())]).toEqual(pngBytes);
    });
});
