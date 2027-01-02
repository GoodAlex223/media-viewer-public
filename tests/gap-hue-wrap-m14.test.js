import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { rgbToHsl } = require('../feature-extractor');

describe('rgbToHsl for reds that lean to blue', () => {
    // Catches M14: when red is the largest channel and green < blue, the hue wraps to 300-360 instead of going negative.
    it('converts rose (1, 0, 0.5) to a hue of 330 degrees', () => {
        const { h, s, l } = rgbToHsl(1, 0, 0.5);

        expect(h).toBeCloseTo(330, 5);
        expect(s).toBe(1);
        expect(l).toBe(0.5);
    });
});
