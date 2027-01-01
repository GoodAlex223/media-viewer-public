import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { computeColorHarmony } = require('../feature-extractor');

describe('computeColorHarmony for pure red', () => {
    // Catches M19: the bin before bin 0 is the last bin, so a peak at hue 0-10 is found. One peak scores 0.8, none 0.5.
    it('scores an all-red image as a single hue', () => {
        const hslPixels = Array.from({ length: 200 }, () => ({ h: 0, s: 1, l: 0.5 }));

        expect(computeColorHarmony(hslPixels)).toBe(0.8);
    });
});
