// Catches M13: 0xff fill bytes before a JPEG marker are skipped, so a colour profile after them is still found.
import { describe, it, expect } from 'vitest';
import { hasIccProfile } from '../modules/similarity/workers/hash-worker.js';

const SOI = [0xff, 0xd8];
const SOS = [0xff, 0xda, 0x00, 0x02];
const ICC_NAME = [...'ICC_PROFILE'].map((c) => c.charCodeAt(0)).concat(0);

// One marker segment; its length counts its own two bytes.
const segment = (marker, payload) => [0xff, marker, 0x00, payload.length + 2, ...payload];
const APP0 = segment(0xe0, [1, 2]);
const APP2_ICC = segment(0xe2, ICC_NAME);
const jpeg = (...parts) => new Uint8Array(parts.flat());

describe('hasIccProfile on a JPEG with fill bytes (M13)', () => {
    it('finds the profile after one fill byte, or several between segments', () => {
        expect(hasIccProfile(jpeg(SOI, [0xff], APP2_ICC, SOS), 'jpeg')).toBe(true);
        expect(hasIccProfile(jpeg(SOI, APP0, [0xff, 0xff], APP2_ICC, SOS), 'jpeg')).toBe(true);
    });

    it('still reports none when the file has no profile', () => {
        expect(hasIccProfile(jpeg(SOI, [0xff], APP0, SOS), 'jpeg')).toBe(false);
    });
});
