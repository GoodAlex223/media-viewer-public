import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { computeSymmetry } = require('../feature-extractor');

// Builds a gray image whose rows all hold the given values.
function imageFromRow(row, height) {
    const width = row.length;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const idx = (y * width + x) * 4;
            data[idx] = row[x];
            data[idx + 1] = row[x];
            data[idx + 2] = row[x];
            data[idx + 3] = 255;
        }
    }
    return { width, height, data };
}

describe('computeSymmetry for images that are not uniform', () => {
    // Catches M18: each left pixel is compared with its mirror image, not with the pixel half a width to its right.
    it('scores a mirrored image 1 and a repeated, unmirrored one 0', () => {
        expect(computeSymmetry(imageFromRow([255, 0, 0, 255], 2))).toBeCloseTo(1, 5);
        expect(computeSymmetry(imageFromRow([255, 0, 255, 0], 2))).toBeCloseTo(0, 5);
    });
});
