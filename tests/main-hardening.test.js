// G1 § 12: every ffmpeg/ffprobe run is pinned to the file protocol. Measured 2026-10-11 on the
// bundled builds: with `-protocol_whitelist file`, a playlist disguised as a video is refused at
// its first network segment ("Protocol 'http' not on whitelist 'file'!"), while a real H.264 file,
// the keyframe extraction and a Windows drive path all still work. The build's own default for a
// nested open is already 'file,crypto', so no behavioural test can tell the flag apart; this pins
// it at the source instead: one wrapper adds it, and no call bypasses the wrapper.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf-8');

describe('ffmpeg and ffprobe run with -protocol_whitelist file (G1)', () => {
    it('one wrapper prepends the flag to every argument list', () => {
        const wrapper = main.match(/function runMediaTool\(toolPath, args, options\) \{([\s\S]*?)\n\}/);
        expect(wrapper).not.toBeNull();
        expect(wrapper[1]).toContain("const limits = ['-protocol_whitelist', 'file',");
        expect(wrapper[1]).toContain('execFileAsync(toolPath, [...limits, ...args], options)');
    });

    it('no ffmpeg or ffprobe call bypasses the wrapper', () => {
        expect(main).not.toMatch(/execFile(Async)?\(\s*(ffprobePath|ffmpegPath)/);
        expect(main).not.toMatch(/spawn\(\s*(ffprobePath|ffmpegPath)/);
        expect([...main.matchAll(/runMediaTool\(\s*(ffprobePath|ffmpegPath)/g)]).toHaveLength(4);
    });
});

// The AI Pro hub's review of the main process (B51, 2026-12-26), probed on the bundled builds on 2027-01-01.
describe('ffmpeg and ffprobe open only the containers of the videos the app lists', { timeout: 30_000 }, () => {
    const require = createRequire(import.meta.url);
    const ffprobe = require('ffprobe-static').path;
    const ffmpeg = require('ffmpeg-static');
    const body = main.match(/function runMediaTool\(toolPath, args, options\) \{([\s\S]*?)\n\}/)[1];
    const runMediaTool = new Function('execFileAsync', 'toolPath', 'args', 'options', body);
    const probe = (file) =>
        runMediaTool(promisify(execFile), ffprobe, ['-v', 'error', '-show_entries', 'stream=width', file], {
            timeout: 10000,
        });

    let dir;
    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-formats-'));
        fs.mkdirSync(path.join(dir, 'open'));
    });
    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const video = path.join(__dirname, 'e2e', 'fixtures', 'playable-64x64.mp4');

    it('a playlist named like a video does not lead them to a file outside the folder', async () => {
        const elsewhere = path.join(dir, 'elsewhere.ts');
        await promisify(execFile)(ffmpeg, ['-v', 'error', '-i', video, '-c', 'copy', elsewhere]);
        // With a Windows path the entry is read from the process's own folder.
        const entry = path.relative(process.cwd(), elsewhere).replaceAll('\\', '/');
        const lines = ['#EXTM3U', '#EXT-X-TARGETDURATION:10', '#EXTINF:1.0,', entry, '#EXT-X-ENDLIST'];
        const disguised = path.join(dir, 'open', 'clip.mp4');
        fs.writeFileSync(disguised, lines.join('\n'));
        await expect(probe(disguised)).rejects.toThrow('Format not on whitelist');
    });

    it.each(['mp4', 'mov', 'webm'])('a real .%s is still read by both tools', async (ext) => {
        const file = path.join(dir, 'open', `clip.${ext}`);
        await promisify(execFile)(ffmpeg, ['-v', 'error', '-i', video, file]); // a webm is encoded anew
        expect((await probe(file)).stdout).toContain('width=64');
        const frame = path.join(dir, 'frame.png');
        await runMediaTool(promisify(execFile), ffmpeg, ['-i', file, '-frames:v', '1', frame], { timeout: 15000 });
        expect(fs.statSync(frame).size).toBeGreaterThan(0);
    });

    it('every call has a time limit', () => {
        const calls = main.split(/runMediaTool\(\s*(?:ffprobePath|ffmpegPath)/).slice(1);
        expect(calls).toHaveLength(4);
        for (const call of calls) {
            // The call's own arguments: up to its closing `);`
            expect(call.slice(0, call.indexOf(');'))).toMatch(/timeout: \d+/);
        }
    });
});

// G2 PR 2, B2: a truncating writeFile tore these files when the app quit mid-save. Both handlers go through
// atomic-write.js (tests/atomic-write.test.js pins its behaviour); this pins that they still do.
describe('folder files are written atomically (G2 PR 2, B2)', () => {
    const handlerBody = (start) => {
        const from = main.indexOf(start);
        expect(from).toBeGreaterThan(-1);
        const to = main.indexOf('guard.handle(', from + start.length);
        expect(to).toBeGreaterThan(from);
        return main.slice(from, to);
    };

    it.each([
        ['write-folder-cache', "'write-folder-cache',"],
        ['writeBulkRatedFile', "guard.handle('writeBulkRatedFile',"],
    ])('%s writes through the atomic writer, never fs.writeFile', (_name, start) => {
        const body = handlerBody(start);
        expect(body).toContain('atomicWriter.writeFileAtomic(');
        expect(body).not.toContain('fs.writeFile(');
    });
});
