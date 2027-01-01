// Catches M02: countDifferences counts every position the shorter input is missing as differing, so a truncated or empty
// hash never reads as identical to a full one.
import { describe, it, expect } from 'vitest';
import { countDifferences } from '../modules/similarity/ui/perceptual-hash.js';
import { classifyParity } from '../modules/similarity/ui/hash-parity.js';

const H0 = '0'.repeat(256);

describe('countDifferences on inputs of different lengths (M02)', () => {
    it('counts each missing position, whichever side is short', () => {
        expect(countDifferences('0101', '01')).toBe(2);
        expect(countDifferences('01', '0101')).toBe(2);
        expect(countDifferences('', H0)).toBe(256);
        expect(countDifferences(new Uint8Array(0), new Uint8ClampedArray(8))).toBe(8);
    });

    it('the parity report lists a truncated worker hash as a defect, not as identical', () => {
        const report = classifyParity([
            {
                name: 'a.png',
                kind: 'png',
                worker: { hash: H0.slice(0, 100), info: { type: 'png', format: null, icc: false } },
                main: { hash: H0 },
            },
        ]);
        expect(report).toMatchObject({ compared: 1, identical: 0, diff2plus: 1, verdict: 'fail' });
        expect(report.diffs[0]).toMatchObject({ name: 'a.png', bits: 156, cls: 'defect' });
    });
});
