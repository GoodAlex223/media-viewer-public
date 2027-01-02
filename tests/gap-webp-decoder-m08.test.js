// Catches M08: a WebP decodes through ImageDecoder like a JPEG, so a lossy one is drawn from its YUV frame and reports
// its format (the parity check needs it). The browser's decode and canvas classes are recorded: Node has none of them.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { hashBytes } from '../modules/similarity/workers/hash-worker.js';

// RIFF, a size, WEBP: all the route reads of the bytes itself.
const webpBytes = () => new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

function recordBrowser(format) {
    const events = [];
    vi.stubGlobal(
        'OffscreenCanvas',
        class {
            getContext() {
                return {
                    drawImage: (src) => events.push(`draw ${src.kind}`),
                    getImageData: (_x, _y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
                };
            }
        }
    );
    vi.stubGlobal(
        'ImageDecoder',
        class {
            constructor({ type }) {
                events.push(`decode ${type}`);
            }
            async decode() {
                return { image: { kind: 'frame', format, close: () => {} } };
            }
            close() {}
        }
    );
    vi.stubGlobal('createImageBitmap', async () => ({ kind: 'bitmap', close: () => {} }));
    return events;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('hashBytes on a WebP (M08)', () => {
    it('draws a lossy WebP from its decoded YUV frame, and reports the format', async () => {
        const events = recordBrowser('I420');
        const r = await hashBytes(webpBytes().buffer);
        expect(events).toEqual(['decode image/webp', 'draw frame']);
        expect(r.info).toEqual({ type: 'webp', format: 'I420', icc: false });
    });

    it('reports the format of a WebP with no YUV frame too, and draws its bitmap', async () => {
        const events = recordBrowser('BGRA');
        const r = await hashBytes(webpBytes().buffer);
        expect(events).toEqual(['decode image/webp', 'draw bitmap']);
        expect(r.info).toEqual({ type: 'webp', format: 'BGRA', icc: false });
    });
});
