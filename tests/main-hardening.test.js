// G1 § 12: every ffmpeg/ffprobe run is pinned to the file protocol. Measured 2026-10-11 on the
// bundled builds: with `-protocol_whitelist file`, a playlist disguised as a video is refused at
// its first network segment ("Protocol 'http' not on whitelist 'file'!"), while a real H.264 file,
// the keyframe extraction and a Windows drive path all still work. The build's own default for a
// nested open is already 'file,crypto', so no behavioural test can tell the flag apart; this pins
// it at the source instead: one wrapper adds it, and no call bypasses the wrapper.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';

const require = createRequire(import.meta.url);
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf-8');

describe('ffmpeg and ffprobe run with -protocol_whitelist file (G1)', () => {
    it('one wrapper prepends the flag to every argument list', () => {
        const wrapper = main.match(/function runMediaTool\(toolPath, args, options\) \{([\s\S]*?)\n\}/);
        expect(wrapper).not.toBeNull();
        expect(wrapper[1]).toContain("execFileAsync(toolPath, ['-protocol_whitelist', 'file', ...args], options)");
    });

    it('no ffmpeg or ffprobe call bypasses the wrapper', () => {
        expect(main).not.toMatch(/execFile(Async)?\(\s*(ffprobePath|ffmpegPath)/);
        expect(main).not.toMatch(/spawn\(\s*(ffprobePath|ffmpegPath)/);
        expect([...main.matchAll(/runMediaTool\(\s*(ffprobePath|ffmpegPath)/g)]).toHaveLength(4);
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

// The guard decides which file a content read may open by the channel's declared kind, so a channel registered with a
// weaker one (a plain string, a granted path) would read what the page names (tests/ipc-guard.test.js pins the kinds).
describe('every content read is registered with a content-read kind', () => {
    it.each(['read-file-buffer', 'probe-video', 'extractKeyframes', 'extractClipEmbedding'])('%s', (channel) => {
        expect(main).toMatch(new RegExp(`guard\\.handle\\(\\s*'${channel}',\\s*\\[kinds\\.grantedMediaRead[,\\]]`));
    });

    it('extractClipEmbeddingBatch, for each file of its list', () => {
        expect(main).toMatch(/const clipBatchPaths = arrayOf\(kinds\.grantedOrTempMediaRead, 100\);/);
        expect(main).toMatch(/guard\.handle\('extractClipEmbeddingBatch', \[clipBatchPaths\],/);
    });
});

// A video opened through a junction or a mapped drive reaches its handler as its real path, which can be over the
// Windows limit though the opened one was not. ffprobe then found no file, and the page stored the video without its
// duration, fps and size. The handlers run here from their own source text, with the bundled ffprobe and a real file.
describe.runIf(process.platform === 'win32')('ffprobe on a video whose real path is over the Windows limit', () => {
    const { externalToolPath } = require('../ipc-guard.js');
    const VIDEO = path.join(__dirname, 'e2e', 'fixtures', 'playable-64x64.mp4'); // one second, 64x64
    let dir;
    let long;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mv-long-path-'));
        const folder = path.join(dir, 'a'.repeat(120), 'b'.repeat(120));
        fs.mkdirSync(folder, { recursive: true });
        long = path.join(folder, 'v.mp4');
        fs.copyFileSync(VIDEO, long);
        expect(long.length).toBeGreaterThan(260);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    /** One of main.js's handlers with its own runMediaTool; ffmpeg, which is not run, only has its arguments kept. */
    function handlerOf(channel, ffmpegRuns = []) {
        const from = main.search(new RegExp(`guard\\.handle\\(\\s*'${channel}',`));
        const to = main.indexOf('\n    guard.handle(', from + 1);
        const wrapper = main.match(/^function runMediaTool\([\s\S]*?\n\}/m)[0];
        const { promisify } = require('util');
        const execFileAsync = promisify(require('child_process').execFile);
        let handler;
        const scope = {
            guard: { handle: (_channel, _kinds, fn) => (handler = fn) },
            kinds: {},
            optional: () => null,
            int: () => null,
            require,
            path,
            fs: fs.promises,
            tempDirs: new Set(),
            externalToolPath,
            ffprobePath: require('ffprobe-static').path,
            ffmpegPath: 'ffmpeg',
            execFileAsync: async (tool, args, options) => {
                if (tool === 'ffmpeg') {
                    ffmpegRuns.push(args);
                    return { stdout: '' };
                }
                return execFileAsync(tool, args, options);
            },
        };
        new Function(...Object.keys(scope), `${wrapper}\n${main.slice(from, to)}`)(...Object.values(scope));
        return (...args) => handler({}, ...args);
    }

    it('probe-video gives its duration, fps and size', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const result = await handlerOf('probe-video')(long);
        expect(result).toMatchObject({ success: true, info: { duration: 1, width: 64, height: 64 } });
        expect(result.info.fps).toBeGreaterThan(0);
    });

    it('the keyframes are taken inside its real duration, not the 10 s used when it is unknown', async () => {
        const runs = [];
        const { tempDir } = await handlerOf('extractKeyframes', runs)(long);
        fs.rmSync(tempDir, { recursive: true, force: true });
        const seeks = runs.filter((args) => args.includes('-ss')).map((args) => args[args.indexOf('-ss') + 1]);
        expect(seeks).toEqual(['0', '0.5', '0.9']);
    });
});
