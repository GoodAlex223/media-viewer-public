// Catches M15: each entry's CLIP vector is packed into its own 512-wide slot.
import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { packFeatureChunk } = require('../feature-cache-transport');

describe('packFeatureChunk: CLIP slots (M15)', () => {
    it('keeps the CLIP vectors of two entries apart, 512 values each', () => {
        // 0.25 and 0.5 are exact in 32-bit floats, so the slots compare exactly.
        const out = packFeatureChunk([
            ['a.png', { vector: new Array(64).fill(0), clipVector: new Array(512).fill(0.25), size: 1, mtime: 2 }],
            ['b.png', { vector: new Array(64).fill(0), clipVector: new Array(512).fill(0.5), size: 3, mtime: 4 }],
        ]);
        expect(out.hasClip).toEqual([1, 1]);
        const clips = new Float32Array(out.clipBuf);
        expect(clips.length).toBe(2 * 512);
        expect(Array.from(clips.slice(0, 512))).toEqual(new Array(512).fill(0.25));
        expect(Array.from(clips.slice(512, 1024))).toEqual(new Array(512).fill(0.5));
    });
});
