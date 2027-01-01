// Catches M10: a YUV frame is drawn stretched over the whole hash canvas, whatever its own size, as the main-thread
// route draws its <img>. The browser's decode and canvas classes are recorded: Node has none of them.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { hashBytes } from '../modules/similarity/workers/hash-worker.js';
import { HASH_CANVAS_SIZE } from '../modules/similarity/ui/perceptual-hash.js';

const jpegBytes = () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('hashBytes on a YUV frame (M10)', () => {
    it('stretches the frame to the canvas it reads back', async () => {
        const frame = { format: 'I420', displayWidth: 6000, displayHeight: 4000, close: () => {} };
        const canvasSizes = [];
        const draws = [];
        vi.stubGlobal(
            'OffscreenCanvas',
            class {
                constructor(width, height) {
                    canvasSizes.push([width, height]);
                }
                getContext() {
                    return {
                        drawImage: (...args) => draws.push(args),
                        getImageData: (_x, _y, w, h) => ({
                            width: w,
                            height: h,
                            data: new Uint8ClampedArray(w * h * 4),
                        }),
                    };
                }
            }
        );
        vi.stubGlobal(
            'ImageDecoder',
            class {
                async decode() {
                    return { image: frame };
                }
                close() {}
            }
        );
        const r = await hashBytes(jpegBytes().buffer);
        expect(r.info.format).toBe('I420');
        expect(canvasSizes).toEqual([[HASH_CANVAS_SIZE, HASH_CANVAS_SIZE]]);
        expect(draws).toHaveLength(1);
        const [source, ...rect] = draws[0];
        expect(source).toBe(frame);
        expect(rect).toEqual([0, 0, HASH_CANVAS_SIZE, HASH_CANVAS_SIZE]);
    });
});
