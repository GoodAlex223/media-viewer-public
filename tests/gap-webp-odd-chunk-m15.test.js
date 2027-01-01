// Catches M15: the padding byte after an odd-sized WebP chunk is stepped over, so a colour profile after it is found.
import { describe, it, expect } from 'vitest';
import { hasIccProfile } from '../modules/similarity/workers/hash-worker.js';

const codes = (text) => [...text].map((c) => c.charCodeAt(0));

// One RIFF chunk: its name, its little-endian size, its payload, and a zero byte when the size is odd.
const chunk = (name, payload) => [
    ...codes(name),
    payload.length,
    0,
    0,
    0,
    ...payload,
    ...(payload.length % 2 === 1 ? [0] : []),
];

function webp(...chunks) {
    const body = [...codes('WEBP'), ...chunks.flat()];
    return new Uint8Array([...codes('RIFF'), body.length, 0, 0, 0, ...body]);
}

const VP8X = chunk('VP8X', new Array(10).fill(0));
const ODD = chunk('zzzz', [1, 2, 3]);
const ICCP = chunk('ICCP', [1, 2, 3, 4]);

describe('hasIccProfile on a WebP with an odd-sized chunk (M15)', () => {
    it('finds the profile after the padded chunk', () => {
        expect(hasIccProfile(webp(VP8X, ODD, ICCP), 'webp')).toBe(true);
    });

    it('still reports none when the file has no profile', () => {
        expect(hasIccProfile(webp(VP8X, ODD), 'webp')).toBe(false);
    });
});
