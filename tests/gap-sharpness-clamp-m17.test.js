import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { computeSharpness } = require('../feature-extractor');

describe('computeSharpness upper limit', () => {
    // Catches M17: the score is capped at 1. A checkerboard has a Laplacian variance of 16, which is 800 uncapped.
    it('returns 1 for a black and white checkerboard', () => {
        const width = 10;
        const height = 10;
        const gray = new Float32Array(width * height);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                gray[y * width + x] = (x + y) % 2;
            }
        }

        expect(computeSharpness(gray, width, height)).toBe(1);
    });
});
