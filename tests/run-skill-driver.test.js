// The run-media-viewer skill's driver (.claude/skills/run-media-viewer/driver.mjs): its pure parts. PR #101's review
// found each of these failing on its first version, by probe; the driver's runtime behaviour is checked by running it.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import { mkdtempSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
    parseArgs,
    isRealProfile,
    expandFixtures,
    bounded,
    runsAsScript,
} from '../.claude/skills/run-media-viewer/driver.mjs';

const REAL = path.join(process.env.APPDATA ?? '', 'media_viewer');

// The profile's 8.3 short name, or null where the volume keeps none.
function shortName(p) {
    const r = spawnSync(
        'powershell',
        ['-NoProfile', '-Command', `(New-Object -ComObject Scripting.FileSystemObject).GetFolder('${p}').ShortPath`],
        { encoding: 'utf8' }
    );
    const s = (r.stdout || '').trim();
    return s && s.toLowerCase() !== p.toLowerCase() ? s : null;
}
const SHORT = process.platform === 'win32' ? shortName(REAL) : null;

describe('driver arguments (PR #101 review #15)', () => {
    it('refuses --profile with no folder after it', () => {
        expect(() => parseArgs(['--profile'])).toThrow('--profile needs a folder');
        expect(() => parseArgs(['--profile', '--keep-profile'])).toThrow('--profile needs a folder');
    });

    it('refuses --profile with --copy-real-profile, since the copy always goes to a fresh temp folder', () => {
        expect(() => parseArgs(['--profile', 'C:\\x', '--copy-real-profile'])).toThrow('do not combine');
    });

    it('takes the forms the skill documents', () => {
        expect(parseArgs([])).toEqual({ profile: null, copyReal: false, keep: false });
        expect(parseArgs(['--copy-real-profile', '--keep-profile'])).toEqual({
            profile: null,
            copyReal: true,
            keep: true,
        });
        expect(parseArgs(['--profile', 'C:\\x']).profile).toBe('C:\\x');
    });
});

describe('the real profile is refused in any spelling (PR #101 review #10)', () => {
    it('in its long form, in any letter case, and with a \\\\?\\ prefix', () => {
        expect(isRealProfile(REAL)).toBe(true);
        expect(isRealProfile(REAL.toUpperCase())).toBe(true);
        expect(isRealProfile('\\\\?\\' + REAL)).toBe(true);
    });

    it.runIf(SHORT)('in its 8.3 short name', () => {
        expect(isRealProfile(SHORT)).toBe(true);
    });

    it('but not a sibling folder', () => {
        expect(isRealProfile(path.join(REAL, '..', 'media_viewer-copy'))).toBe(false);
    });
});

describe('{fixtures} (PR #101 review #11)', () => {
    it('expands to a forward-slash path, valid inside a JS string', () => {
        const dir = 'C:\\Users\\xavier\\AppData\\Local\\Temp\\mv-run-fixtures-ab12';
        expect(expandFixtures("expect '{fixtures}'.startsWith('C:/')", dir)).toBe(
            "expect 'C:/Users/xavier/AppData/Local/Temp/mv-run-fixtures-ab12'.startsWith('C:/')"
        );
        expect(expandFixtures('open {fixtures}/source', dir)).toBe(
            'open C:/Users/xavier/AppData/Local/Temp/mv-run-fixtures-ab12/source'
        );
    });
});

// PR #101 review round 2 #2: run through a junction, the path as typed differs from the module's URL (the real path),
// so the driver did nothing and exited 0.
describe('run as a script', () => {
    it('is recognised through a junction as well as by its real path', () => {
        const real = mkdtempSync(path.join(os.tmpdir(), 'mv-driver-real-'));
        const link = `${real}-link`;
        writeFileSync(path.join(real, 'driver.mjs'), '');
        symlinkSync(real, link, 'junction');
        try {
            const url = pathToFileURL(path.join(real, 'driver.mjs')).href;
            expect(runsAsScript(path.join(link, 'driver.mjs'), url)).toBe(true);
            expect(runsAsScript(path.join(real, 'driver.mjs'), url)).toBe(true);
            expect(runsAsScript(path.join(real, 'other.mjs'), url)).toBe(false);
            expect(runsAsScript(undefined, url)).toBe(false);
        } finally {
            rmdirSync(link); // the junction itself, never what it points at
            rmSync(real, { recursive: true, force: true });
        }
    });
});

// PR #101 review round 2 #1: key presses wait for the renderer too, so they get the same limit as evaluations.
describe('bounded', () => {
    it('rejects a call the page never answers, and names it', async () => {
        await expect(bounded(new Promise(() => {}), 20, 'key KeyA')).rejects.toThrow(
            'key KeyA: no answer from the page within 20 ms'
        );
    });

    it('passes an answer through', async () => {
        await expect(bounded(Promise.resolve(7), 1000, 'x')).resolves.toBe(7);
    });
});
