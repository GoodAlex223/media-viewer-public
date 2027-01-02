import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { extractFeatures } = require('../feature-extractor');

const CONTRAST_SLOT = 35;

describe('extractFeatures contrast', () => {
    // Catches M16: contrast is twice the standard deviation of lightness, not twice its variance.
    // Half the pixels have lightness 0 and half 0.2 (51 / 255): the deviation is 0.1, the variance 0.01.
    it('is 0.2 for an image half black and half dark gray', () => {
        const width = 16;
        const height = 16;
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const idx = (y * width + x) * 4;
                const value = x < width / 2 ? 0 : 51;
                data[idx] = value;
                data[idx + 1] = value;
                data[idx + 2] = value;
                data[idx + 3] = 255;
            }
        }

        const features = extractFeatures({ width, height, data });

        expect(features[CONTRAST_SLOT]).toBeCloseTo(0.2, 5);
    });
});
