import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { EventEmitter } from 'events';

const require = createRequire(import.meta.url);

const SESSION_LOG = /^media-viewer-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d+)?\.log$/;
const pad = (n) => String(n).padStart(2, '0');

describe('logger', () => {
    let logger;
    let testLogDir;

    const sessionLogs = () =>
        fs
            .readdirSync(testLogDir)
            .filter((name) => SESSION_LOG.test(name))
            .sort();
    const readLines = (file = logger.getLogPath()) => fs.readFileSync(file, 'utf8').trim().split('\n');
    const at = (second) => vi.setSystemTime(new Date(2026, 9, 5, 10, 0, second)); // local 2026-10-05 10:00:ss

    beforeEach(() => {
        testLogDir = fs.mkdtempSync(path.join(os.tmpdir(), 'logger-test-'));
        // Fresh require for each test to reset module state
        delete require.cache[require.resolve('../logger')];
        logger = require('../logger');
    });

    afterEach(() => {
        try {
            logger.cleanup();
        } catch (_e) {
            // ignore if already cleaned up
        }
        vi.useRealTimers();
        vi.restoreAllMocks();
        fs.rmSync(testLogDir, { recursive: true, force: true });
    });

    describe('init()', () => {
        it('creates a dated session log in the specified directory', () => {
            logger.init(testLogDir);
            const logPath = logger.getLogPath();
            expect(path.dirname(logPath)).toBe(testLogDir);
            expect(path.basename(logPath)).toMatch(SESSION_LOG);
            expect(fs.existsSync(logPath)).toBe(true);
        });

        it('names the file by the local start time', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(2026, 9, 6, 1, 30, 5)); // local 2026-10-06 01:30:05
            logger.init(testLogDir);
            expect(path.basename(logger.getLogPath())).toBe('media-viewer-2026-10-06_01-30-05.log');
        });

        it('opens the session with a header line naming the pid', () => {
            logger.init(testLogDir);
            expect(readLines()[0]).toMatch(
                new RegExp(`\\[INFO\\] \\[logger\\] Session started \\(pid ${process.pid}\\)$`)
            );
        });

        it('creates directory if it does not exist', () => {
            const nestedDir = path.join(testLogDir, 'nested', 'logs');
            logger.init(nestedDir);
            expect(fs.existsSync(nestedDir)).toBe(true);
            expect(path.dirname(logger.getLogPath())).toBe(nestedDir);
        });

        it('closes existing fd before opening a new one on second init', () => {
            const closeSyncSpy = vi.spyOn(fs, 'closeSync');
            logger.init(testLogDir);
            const callsAfterFirst = closeSyncSpy.mock.calls.length;
            logger.init(testLogDir);
            const callsAfterSecond = closeSyncSpy.mock.calls.length;
            expect(callsAfterSecond).toBe(callsAfterFirst + 1);
        });

        it('gives a second session started in the same second its own file', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            at(0);
            logger.init(testLogDir);
            const first = logger.getLogPath();
            logger.cleanup();
            logger.init(testLogDir);
            expect(path.basename(logger.getLogPath())).toBe('media-viewer-2026-10-05_10-00-00-2.log');
            expect(readLines(first).at(-1)).toMatch(/Session ended \(clean quit\)$/);
        });
    });

    describe('retention', () => {
        it('keeps only the newest 10 session logs', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            for (let s = 0; s < 11; s++) {
                at(s);
                logger.init(testLogDir);
                logger.cleanup();
            }
            const kept = sessionLogs();
            expect(kept).toHaveLength(10);
            expect(kept).not.toContain('media-viewer-2026-10-05_10-00-00.log');
            expect(kept).toContain('media-viewer-2026-10-05_10-00-10.log');
        });

        it('never prunes the perf log or a legacy media-viewer.log', () => {
            const legacy = path.join(testLogDir, 'media-viewer.log');
            const perf = path.join(testLogDir, 'media-viewer-perf.log');
            fs.writeFileSync(legacy, 'legacy crash log\n');
            fs.writeFileSync(perf, 'perf\n');
            vi.useFakeTimers({ toFake: ['Date'] });
            for (let s = 0; s < 12; s++) {
                at(s);
                logger.init(testLogDir);
                logger.cleanup();
            }
            expect(fs.readFileSync(legacy, 'utf8')).toBe('legacy crash log\n');
            expect(fs.readFileSync(perf, 'utf8')).toBe('perf\n');
            expect(sessionLogs()).toHaveLength(10);
        });

        it('never prunes the session it just opened, even when later-stamped logs fill the quota', () => {
            // PR #73 review: a clock set back, a move west or a DST fall-back leaves names stamped
            // "after now"; ordering by name put the new log 11th and init() deleted its own file.
            for (let i = 0; i < 10; i++) {
                fs.writeFileSync(path.join(testLogDir, `media-viewer-2099-01-01_00-00-0${i}.log`), 'future\n');
            }
            logger.init(testLogDir);
            expect(fs.existsSync(logger.getLogPath())).toBe(true);
            expect(sessionLogs()).toHaveLength(10);
        });

        it('orders sessions by modification time, so skewed names cannot evict the previous session', () => {
            const old = new Date(2020, 0, 1);
            for (let i = 0; i < 10; i++) {
                const name = path.join(testLogDir, `media-viewer-2099-01-01_00-00-0${i}.log`);
                fs.writeFileSync(name, 'future\n');
                fs.utimesSync(name, old, old);
            }
            logger.init(testLogDir);
            const previous = logger.getLogPath();
            logger.cleanup();
            logger.init(testLogDir); // relaunch: the previous session must still be there to read
            expect(fs.existsSync(previous)).toBe(true);
            expect(fs.existsSync(logger.getLogPath())).toBe(true);
            expect(sessionLogs()).toHaveLength(10);
        });

        it('treats a modification time in the future as oldest, so a clock set back cannot evict the previous session', () => {
            // PR #73 review round 2: logs written under a fast clock carry future mtimes, which newer
            // sessions never outrank — ordering them newest made each relaunch delete the prior log.
            const future = new Date(2099, 0, 1);
            for (let i = 0; i < 10; i++) {
                const name = path.join(testLogDir, `media-viewer-2099-01-01_00-00-0${i}.log`);
                fs.writeFileSync(name, 'future\n');
                fs.utimesSync(name, future, future);
            }
            logger.init(testLogDir);
            const previous = logger.getLogPath();
            logger.cleanup();
            logger.init(testLogDir); // relaunch: the previous session must still be there to read
            expect(fs.existsSync(previous)).toBe(true);
            expect(sessionLogs()).toHaveLength(10);
        });

        it('still starts when the header line cannot be written (PR #73 review)', () => {
            vi.spyOn(fs, 'writeSync').mockImplementationOnce(() => {
                const err = new Error('ENOSPC: no space left on device');
                err.code = 'ENOSPC';
                throw err;
            });
            expect(() => logger.init(testLogDir)).not.toThrow();
            expect(fs.existsSync(logger.getLogPath())).toBe(true);
        });

        it('still starts the session when an old log cannot be deleted', () => {
            vi.useFakeTimers({ toFake: ['Date'] });
            for (let s = 0; s < 10; s++) {
                at(s);
                logger.init(testLogDir);
                logger.cleanup();
            }
            vi.spyOn(fs, 'unlinkSync').mockImplementation(() => {
                const err = new Error('EBUSY: resource busy or locked');
                err.code = 'EBUSY';
                throw err;
            });
            at(10);
            expect(() => logger.init(testLogDir)).not.toThrow();
            logger.log('main', 'still logging');
            expect(readLines().at(-1)).toMatch(/\[INFO\] \[main\] still logging$/);
            expect(sessionLogs()).toHaveLength(11); // nothing could be pruned — retried on the next launch
        });
    });

    describe('log/warn/error()', () => {
        it('writes INFO line with timestamp, level, source, and message', () => {
            logger.init(testLogDir);
            logger.log('main', 'Application started');
            expect(readLines().at(-1)).toMatch(
                /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}\] \[INFO\] \[main\] Application started$/
            );
        });

        it('writes WARN line', () => {
            logger.init(testLogDir);
            logger.warn('main', 'Something unusual');
            expect(readLines().at(-1)).toMatch(/\[WARN\] \[main\] Something unusual$/);
        });

        it('writes ERROR line', () => {
            logger.init(testLogDir);
            logger.error('renderer', 'Uncaught TypeError');
            expect(readLines().at(-1)).toMatch(/\[ERROR\] \[renderer\] Uncaught TypeError$/);
        });

        it('appends multiple lines within a session, after the header', () => {
            logger.init(testLogDir);
            logger.log('main', 'First');
            logger.warn('main', 'Second');
            logger.error('renderer', 'Third');
            const lines = readLines().slice(1);
            expect(lines).toHaveLength(3);
            expect(lines[0]).toContain('[INFO]');
            expect(lines[1]).toContain('[WARN]');
            expect(lines[2]).toContain('[ERROR]');
        });

        it('stamps the local date, not the UTC date', () => {
            // The hour whose UTC date differs from the local one: just after midnight east of UTC,
            // just before midnight west of it. At UTC+0 no hour discriminates and this passes
            // either way — it was RED on the UTC+3 machine it was written on.
            const offsetMinutes = -new Date(2026, 9, 6, 12).getTimezoneOffset();
            const hour = offsetMinutes >= 0 ? 0 : 23;
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(new Date(2026, 9, 6, hour, 15, 0));
            logger.init(testLogDir);
            logger.log('main', 'late');
            expect(readLines().at(-1)).toBe(`[2026-10-06 ${pad(hour)}:15:00.000] [INFO] [main] late`);
        });
    });

    describe('installCrashLogging() (G3 member 7)', () => {
        it('logs an uncaught exception through the monitor event, with its origin and stack', () => {
            logger.init(testLogDir);
            const proc = new EventEmitter();
            logger.installCrashLogging(proc);
            const err = new Error('boom');
            proc.emit('uncaughtExceptionMonitor', err, 'uncaughtException');
            const log = fs.readFileSync(logger.getLogPath(), 'utf8');
            expect(log).toContain('[ERROR] [process] uncaughtException: Error: boom');
            expect(log).toContain('logger.test.js'); // the stack, not only the message
        });

        // Electron shows its error box only while it is the sole 'uncaughtException' listener (measured, spec § 2).
        it("adds no 'uncaughtException' or 'unhandledRejection' listener", () => {
            const proc = new EventEmitter();
            logger.installCrashLogging(proc);
            expect(proc.listenerCount('uncaughtException')).toBe(0);
            expect(proc.listenerCount('unhandledRejection')).toBe(0);
            expect(proc.listenerCount('uncaughtExceptionMonitor')).toBe(1);
        });

        it('logs a thrown non-Error too', () => {
            logger.init(testLogDir);
            const proc = new EventEmitter();
            logger.installCrashLogging(proc);
            proc.emit('uncaughtExceptionMonitor', 'just a string', 'uncaughtException');
            expect(fs.readFileSync(logger.getLogPath(), 'utf8')).toContain('uncaughtException: just a string');
        });

        it('a failure while logging does not become a second exception', () => {
            logger.init(testLogDir);
            const proc = new EventEmitter();
            logger.installCrashLogging(proc);
            const hostile = {
                get stack() {
                    throw new Error('no stack for you');
                },
            };
            expect(() => proc.emit('uncaughtExceptionMonitor', hostile, 'uncaughtException')).not.toThrow();
        });
    });

    describe('cleanup()', () => {
        it('keeps the session log and ends it with a clean-quit footer', () => {
            logger.init(testLogDir);
            const logFile = logger.getLogPath();
            logger.cleanup();
            expect(fs.existsSync(logFile)).toBe(true);
            expect(readLines(logFile).at(-1)).toMatch(/\[INFO\] \[logger\] Session ended \(clean quit\)$/);
        });

        it('leaves no footer on a session that never reached cleanup (a crash or a kill)', () => {
            logger.init(testLogDir);
            logger.log('main', 'working');
            expect(readLines().at(-1)).not.toMatch(/Session ended/);
        });

        it('resets logPath to null', () => {
            logger.init(testLogDir);
            logger.cleanup();
            expect(logger.getLogPath()).toBeNull();
        });

        it('is safe to call before init', () => {
            expect(() => logger.cleanup()).not.toThrow();
        });

        it('is safe to call twice', () => {
            logger.init(testLogDir);
            logger.cleanup();
            expect(() => logger.cleanup()).not.toThrow();
        });
    });

    describe('getLogPath()', () => {
        it('returns null before init', () => {
            expect(logger.getLogPath()).toBeNull();
        });
    });

    describe('logPerf()', () => {
        it('appends a [PERF] line to media-viewer-perf.log', () => {
            logger.init(testLogDir);
            logger.logPerf('resume: 42ms');
            const content = fs.readFileSync(path.join(testLogDir, 'media-viewer-perf.log'), 'utf-8');
            expect(content).toContain('[PERF] resume: 42ms');
        });

        it('persists the perf log across cleanup, alongside the session log', () => {
            logger.init(testLogDir);
            logger.logPerf('x: 1ms');
            logger.cleanup();
            expect(fs.existsSync(path.join(testLogDir, 'media-viewer-perf.log'))).toBe(true);
            expect(sessionLogs()).toHaveLength(1); // the session log survives quit too (G2)
        });

        it('appends across sessions (init does not truncate the perf log)', () => {
            logger.init(testLogDir);
            logger.logPerf('session1');
            logger.cleanup();
            logger.init(testLogDir);
            logger.logPerf('session2');
            const content = fs.readFileSync(path.join(testLogDir, 'media-viewer-perf.log'), 'utf-8');
            expect(content).toContain('session1');
            expect(content).toContain('session2');
        });

        it('is a no-op before init (does not throw, writes nothing)', () => {
            expect(() => logger.logPerf('x')).not.toThrow();
        });
    });

    describe('normalizeRendererLogEntry()', () => {
        it('wraps a plain string as an error from the renderer', () => {
            expect(logger.normalizeRendererLogEntry('JXL decode failed: x')).toEqual({
                level: 'error',
                message: 'JXL decode failed: x',
                source: 'renderer',
            });
        });

        it('keeps a full object entry as it is', () => {
            expect(logger.normalizeRendererLogEntry({ level: 'warn', message: 'm', source: 'ml' })).toEqual({
                level: 'warn',
                message: 'm',
                source: 'ml',
            });
        });

        it("defaults a partial object's level and source", () => {
            expect(logger.normalizeRendererLogEntry({ message: 'm' })).toEqual({
                level: 'error',
                message: 'm',
                source: 'renderer',
            });
        });

        it('treats any level other than warn as error', () => {
            expect(logger.normalizeRendererLogEntry({ level: 'info', message: 'm' }).level).toBe('error');
        });

        it('never logs a bare "undefined" for a missing payload', () => {
            for (const data of [undefined, null]) {
                expect(logger.normalizeRendererLogEntry(data)).toEqual({
                    level: 'error',
                    message: '(empty renderer log entry)',
                    source: 'renderer',
                });
            }
        });

        it('uses the message of an Error-shaped value', () => {
            expect(logger.normalizeRendererLogEntry(new Error('boom')).message).toBe('boom');
        });

        it('serialises an object with no message instead of dropping it', () => {
            expect(logger.normalizeRendererLogEntry({ level: 'warn', code: 7 })).toEqual({
                level: 'warn',
                message: '{"level":"warn","code":7}',
                source: 'renderer',
            });
        });

        // Source-text wiring check: main.js's IPC handler is not unit-testable (it needs ipcMain).
        // Since G1 every channel registers through the IPC guard (guard.on), not ipcMain directly.
        it("is what main.js's log-renderer-error handler logs with", () => {
            const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
            const start = src.indexOf("guard.on('log-renderer-error'");
            expect(start).toBeGreaterThan(-1);
            const handler = src.slice(start, src.indexOf('});', start));
            expect(handler).toContain('logger.normalizeRendererLogEntry(');
        });

        // v2 § 8.7 (P1a, C12): a renderer line cannot forge another line. Newlines fold, length is capped, and a
        // source that is not a plain tag becomes 'renderer' (host.log names modules 'module:<id>').
        it('folds newlines in the message', () => {
            expect(logger.normalizeRendererLogEntry('a\nb\r\nc').message).toBe('a ⏎ b ⏎ c');
            expect(logger.normalizeRendererLogEntry({ message: 'x\n[main] forged' }).message).toBe('x ⏎ [main] forged');
        });

        it('caps the message at 8,000 characters', () => {
            expect(logger.normalizeRendererLogEntry('y'.repeat(8001)).message).toBe('y'.repeat(8000) + '… [+1 chars]');
            expect(logger.normalizeRendererLogEntry('y'.repeat(8000)).message).toBe('y'.repeat(8000));
        });

        it.each([['x]\n[main'], ['Renderer'], [''], ['a b'], ['m'.repeat(65)], [7]])(
            'replaces the source %j with renderer',
            (source) => {
                expect(logger.normalizeRendererLogEntry({ message: 'm', source }).source).toBe('renderer');
            }
        );

        it.each([['module:e2e-empty'], ['hash-pool'], ['model-cache'], ['session']])(
            'keeps the source %s',
            (source) => {
                expect(logger.normalizeRendererLogEntry({ message: 'm', source }).source).toBe(source);
            }
        );
    });

    describe('sanitizeLogText()', () => {
        it('turns every run of CR and LF into one marker', () => {
            expect(logger.sanitizeLogText('a\nb\r\nc\n\n\nd', 100)).toBe('a ⏎ b ⏎ c ⏎ d');
        });

        // PR #100 review #11: a file name can hold any of these (NTFS allows them), and Notepad, Python's splitlines()
        // or a multiline regex reads each as a new line, so a crafted name could forge a log line.
        it('folds every line terminator a common reader splits on, not only CR and LF', () => {
            const breaks = [0x0b, 0x0c, 0x1c, 0x1d, 0x1e, 0x85, 0x2028, 0x2029];
            for (const code of breaks) {
                expect(logger.sanitizeLogText(`a${String.fromCharCode(code)}b`, 100)).toBe('a ⏎ b');
            }
            const forged = `x${String.fromCharCode(0x2028)}[2026-11-14 00:00:00.000] [ERROR] fake`;
            expect(logger.sanitizeLogText(forged, 100)).toBe('x ⏎ [2026-11-14 00:00:00.000] [ERROR] fake');
        });

        it('writes the other control characters as visible escapes and keeps a tab', () => {
            const text = ['a', 0x00, 0x1b, 0x7f, 0x9b, 0x09, 'b'].map((c) =>
                typeof c === 'number' ? String.fromCharCode(c) : c
            );
            expect(logger.sanitizeLogText(text.join(''), 100)).toBe('a\\x00\\x1b\\x7f\\x9b\tb');
        });

        it('cuts text over the cap and says how much it cut', () => {
            expect(logger.sanitizeLogText('abcdef', 4)).toBe('abcd… [+2 chars]');
            expect(logger.sanitizeLogText('abcd', 4)).toBe('abcd');
        });

        it('takes any value as text', () => {
            expect(logger.sanitizeLogText(12, 10)).toBe('12');
        });

        // Source-text wiring check, as above: the perf channel gets the same treatment, capped at 2,000.
        it("is what main.js's log-perf handler logs with", () => {
            const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
            const start = src.indexOf("guard.on('log-perf'");
            expect(start).toBeGreaterThan(-1);
            const handler = src.slice(start, src.indexOf('});', start));
            expect(handler).toContain("logger.logPerf(logger.sanitizeLogText(message ?? '', 2000))");
        });
    });
});
