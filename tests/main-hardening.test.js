// G1 § 12: every ffmpeg/ffprobe run is pinned to the file protocol. Measured 2026-10-11 on the
// bundled builds: with `-protocol_whitelist file`, a playlist disguised as a video is refused at
// its first network segment ("Protocol 'http' not on whitelist 'file'!"), while a real H.264 file,
// the keyframe extraction and a Windows drive path all still work. The build's own default for a
// nested open is already 'file,crypto', so no behavioural test can tell the flag apart; this pins
// it at the source instead: one wrapper adds it, and no call bypasses the wrapper.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { execFile } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

const require = createRequire(import.meta.url);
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

// Two rules that span two files, so each file's own tests stay green when only one side changes.
describe('what main and its partners agree on', () => {
    // The page retries a save of the ratings by the error's first word, so main must pass that text on as it is.
    it.each(['EBUSY', 'EPERM', 'EACCES'])(
        'a rating save refused with %s reads as blocked on the page',
        async (code) => {
            const page = fs.readFileSync(path.join(__dirname, '..', 'media-viewer.js'), 'utf-8');
            const blocked = page.match(/warning\.blocked = !result\?\.success && \/(.+?)\/\.test\(result\?\.error\);/);
            expect(blocked).not.toBeNull();
            const from = main.indexOf("guard.handle('writeBulkRatedFile',");
            let handler;
            const scope = {
                guard: { handle: (_channel, _kinds, fn) => (handler = fn) },
                kinds: {},
                path,
                atomicWriter: {
                    writeFileAtomic: async (target) => {
                        throw Object.assign(new Error(`${code}: held open, open '${target}'`), { code });
                    },
                },
            };
            const body = main.slice(from, main.indexOf('\n    guard.handle(', from + 1));
            new Function(...Object.keys(scope), body)(...Object.values(scope));
            const result = await handler({}, 'C:\\A', { version: 1, good: [], bad: [] });
            expect(result.success).toBe(false);
            expect(result.error).toMatch(new RegExp(blocked[1]));
        }
    );

    // Keyed by spelling, a training save through a junction would overwrite the open folder's newer cache.
    it('the feature-cache handlers key a folder by its real path', async () => {
        const { featureCacheKey } = require('../feature-cache-ledger.js');
        const line = main.match(/const ledgerKey = (\(folderPath\) => .+);/);
        expect(line).not.toBeNull();
        const scope = {
            featureCacheKey,
            grants: { canonicalize: async () => path.resolve('/real') },
            FOLDER_CACHE_FILES: { feature: '.feature_cache.json' },
        };
        const ledgerKey = new Function(...Object.keys(scope), `return ${line[1]};`)(...Object.values(scope));
        expect(await ledgerKey(path.resolve('/junction'))).toBe(await ledgerKey(path.resolve('/real')));
        expect(main.match(/const key = await ledgerKey\(folderPath\);/g)).toHaveLength(2); // open and write-open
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
