import { describe, it, expect } from 'vitest';
import { seedFromFingerprint } from '../ml-training.js';

// Catches M05: the seed is the fingerprint's first eight characters read as hexadecimal.
describe('seedFromFingerprint reads hexadecimal', () => {
    it('keeps all 32 bits when the fingerprint starts with a letter', () => {
        expect(seedFromFingerprint('deadbeef' + '0'.repeat(24))).toBe(0xdeadbeef);
    });

    it('does not stop at the first letter after leading digits', () => {
        expect(seedFromFingerprint('12ab34cd' + '0'.repeat(24))).toBe(0x12ab34cd);
    });
});
