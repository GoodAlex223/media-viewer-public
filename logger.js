const fs = require('fs');
const path = require('path');

// Session log: one file per app launch, named by its local start time
// (media-viewer-YYYY-MM-DD_HH-MM-SS.log). init() keeps the newest SESSION_LOGS_KEPT; cleanup()
// writes a clean-quit footer and closes the file WITHOUT deleting it, so a kept log with no
// footer is a crash or a kill. Until G2 (2026-10-05) the log was truncated on launch and deleted
// on quit, on the TASK-025 assumption that errors mean crashes — a session that broke the app
// without crashing it lost its evidence that way.
const SESSION_LOGS_KEPT = 10;
const SESSION_LOG_PATTERN = /^media-viewer-(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})(?:-(\d+))?\.log$/;
const MAX_SAME_SECOND_SESSIONS = 100;
const FUTURE_MTIME_SLACK_MS = 5 * 60 * 1000; // clock jitter tolerated before an mtime counts as "future"

let logPath = null;
let logFd = null;
// Persistent perf/diagnostics log. Unlike the session logs (one per launch, pruned to the newest
// SESSION_LOGS_KEPT), this is append-mode, never pruned, and accumulates across sessions so
// real-run timings can be reviewed after the app closes. Opened lazily on first logPerf() call.
let perfFd = null;
let perfLogDir = null;

function pad(value, width = 2) {
    return String(value).padStart(width, '0');
}

// Local calendar date. (toISOString() is UTC: paired with the local time it stamped yesterday's
// date on every line written between local midnight and the UTC offset.)
function formatLocalDate(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function buildSessionLogName(date, sequence) {
    const time = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
    const suffix = sequence > 1 ? `-${sequence}` : '';
    return `media-viewer-${formatLocalDate(date)}_${time}${suffix}.log`;
}

// 'wx' never reuses a file: a second session started in the same second gets -2, -3, …
function openSessionLog(logDir, date) {
    for (let sequence = 1; sequence <= MAX_SAME_SECOND_SESSIONS; sequence++) {
        const candidate = path.join(logDir, buildSessionLogName(date, sequence));
        try {
            return { fd: fs.openSync(candidate, 'wx'), filePath: candidate };
        } catch (err) {
            if (err.code !== 'EEXIST') {
                throw err;
            }
        }
    }
    throw new Error(`logger: no free session-log name for ${buildSessionLogName(date, 1)}`);
}

// Delete all but the newest `keep` session logs, the current one included. Only names matching
// SESSION_LOG_PATTERN are candidates, so media-viewer-perf.log and a legacy media-viewer.log are
// never touched. The current session's file is never a candidate, and the rest are ordered by
// modification time (the name's local-time stamp only breaks ties): a clock set back, a move to a
// zone further west or a DST fall-back leaves names stamped "after now", and ordering by name let
// those evict the previous session — or, before the exemption, the new log itself (PR #73 review).
// An mtime more than FUTURE_MTIME_SLACK_MS ahead of the clock (written while the clock ran fast,
// then set back) sorts as oldest: newer sessions can never outrank it, so ranking it newest made
// every relaunch delete the previous session's log (PR #73 review, round 2).
// Best effort and never throws: a file held open elsewhere stays and is retried on the next launch.
function pruneSessionLogs(logDir, keep, currentName) {
    let names;
    try {
        names = fs.readdirSync(logDir);
    } catch (_e) {
        return;
    }
    const latestPlausibleMtime = Date.now() + FUTURE_MTIME_SLACK_MS;
    const sessions = names
        .filter((name) => name !== currentName)
        .map((name) => {
            const match = SESSION_LOG_PATTERN.exec(name);
            if (!match) {
                return null;
            }
            let mtimeMs = 0;
            try {
                mtimeMs = fs.statSync(path.join(logDir, name)).mtimeMs;
            } catch (_e) {
                // Vanished since readdir — sorts oldest; its unlink below is a no-op.
            }
            if (mtimeMs > latestPlausibleMtime) {
                mtimeMs = 0;
            }
            return { name, mtimeMs, stamp: match[1], sequence: match[2] ? Number(match[2]) : 1 };
        })
        .filter(Boolean)
        .sort((a, b) => {
            if (a.mtimeMs !== b.mtimeMs) {
                return b.mtimeMs - a.mtimeMs;
            }
            if (a.stamp !== b.stamp) {
                return a.stamp < b.stamp ? 1 : -1;
            }
            return b.sequence - a.sequence;
        });
    for (const old of sessions.slice(Math.max(keep - 1, 0))) {
        try {
            fs.unlinkSync(path.join(logDir, old.name));
        } catch (_e) {
            // Held open or already gone — retried on the next launch.
        }
    }
}

function init(logDir) {
    if (logFd !== null) {
        try {
            fs.closeSync(logFd);
        } catch (_e) {
            // fd already invalid — proceed with re-init
        }
        logFd = null;
    }
    // Reset the perf fd so it lazily reopens under the (possibly new) logDir; do NOT truncate
    // the perf log (append-mode, persists across sessions).
    if (perfFd !== null) {
        try {
            fs.closeSync(perfFd);
        } catch (_e) {
            // fd already invalid
        }
        perfFd = null;
    }
    perfLogDir = logDir;
    fs.mkdirSync(logDir, { recursive: true });
    const session = openSessionLog(logDir, new Date());
    logFd = session.fd;
    logPath = session.filePath;
    try {
        writeEntry('INFO', 'logger', `Session started (pid ${process.pid})`);
    } catch (_e) {
        // A failed header (e.g. a full disk) must not stop the app from starting.
    }
    pruneSessionLogs(logDir, SESSION_LOGS_KEPT, path.basename(logPath));
}

function formatTimestamp() {
    const now = new Date();
    const time = now.toTimeString().slice(0, 8);
    return `${formatLocalDate(now)} ${time}.${pad(now.getMilliseconds(), 3)}`;
}

function writeEntry(level, source, message) {
    if (logFd === null) {
        return;
    }
    const line = `[${formatTimestamp()}] [${level}] [${source}] ${message}\n`;
    fs.writeSync(logFd, line);
}

function log(source, message) {
    writeEntry('INFO', source, message);
}

function warn(source, message) {
    writeEntry('WARN', source, message);
}

function error(source, message) {
    writeEntry('ERROR', source, message);
}

// Append a diagnostics line to the persistent perf log (media-viewer-perf.log). Survives quit
// (never unlinked, never pruned) and accumulates across sessions (append-mode) so real-run
// behavior can be reviewed after the fact. No-op before init().
function logPerf(message) {
    if (perfLogDir === null) {
        return;
    }
    try {
        if (perfFd === null) {
            perfFd = fs.openSync(path.join(perfLogDir, 'media-viewer-perf.log'), 'a');
        }
        fs.writeSync(perfFd, `[${formatTimestamp()}] [PERF] ${message}\n`);
    } catch (_e) {
        // Best-effort diagnostics — never let a logging failure surface to the app.
    }
}

// Clean quit: footer, then close. The session log is KEPT (pruned only by a later init()).
function cleanup() {
    // Close (but never delete) the persistent perf log first — it must survive quit.
    if (perfFd !== null) {
        try {
            fs.closeSync(perfFd);
        } catch (_e) {
            // fd already invalid
        }
        perfFd = null;
    }
    if (logFd === null) {
        return;
    }
    try {
        writeEntry('INFO', 'logger', 'Session ended (clean quit)');
    } catch (_e) {
        // A failed footer must not stop the close below.
    }
    try {
        fs.closeSync(logFd);
    } catch (_e) {
        // File descriptor may already be invalid
    }
    logFd = null;
    logPath = null;
}

function getLogPath() {
    return logPath;
}

// The payload of the renderer's window.electronAPI.logError(...), normalised. Most renderer call
// sites pass a plain string; a few pass { level, message, source }. The IPC handler used to
// destructure the object form only, so every string logged as "undefined" — and an undefined or
// null payload threw inside the handler (G3).
//
// v2 § 8.7 (P1a): a renderer line cannot forge another one. The message's newlines fold and its length is capped,
// and a source that is not a plain tag (host.log sends 'module:<id>') becomes 'renderer', so no source can close
// the [source] bracket or start a line of its own.
const RENDERER_MESSAGE_MAX = 8000;
const RENDERER_SOURCE = /^[a-z][a-z0-9:-]{0,63}$/;

// Every run of line terminators becomes ' ⏎ ': CR and LF, and every other character that Notepad, Python's
// splitlines() or a multiline regex reads as a line break (VT, FF, FS, GS, RS, NEL, U+2028, U+2029), so a file name
// cannot forge a log line (PR #100 review #11). The other control characters are written as visible \xNN escapes;
// a tab stays. Text over `max` characters is cut, with what was cut counted.
const LOG_LINE_BREAKS = /[\n\v\f\r\x1c-\x1e\x85\u2028\u2029]+/g;
const LOG_CONTROLS = /[\x00-\x08\x0e-\x1b\x1f\x7f-\x84\x86-\x9f]/g;
function sanitizeLogText(text, max) {
    const folded = String(text)
        .replace(LOG_LINE_BREAKS, ' ⏎ ')
        .replace(LOG_CONTROLS, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
    return folded.length > max ? `${folded.slice(0, max)}… [+${folded.length - max} chars]` : folded;
}

function normalizeRendererLogEntry(data) {
    if (data == null) return { level: 'error', message: '(empty renderer log entry)', source: 'renderer' };
    if (typeof data !== 'object') {
        return { level: 'error', message: sanitizeLogText(data, RENDERER_MESSAGE_MAX), source: 'renderer' };
    }
    let message = data.message;
    if (message == null) {
        try {
            message = JSON.stringify(data);
        } catch (_err) {
            message = String(data);
        }
    }
    return {
        level: data.level === 'warn' ? 'warn' : 'error',
        message: sanitizeLogText(message, RENDERER_MESSAGE_MAX),
        source: typeof data.source === 'string' && RENDERER_SOURCE.test(data.source) ? data.source : 'renderer',
    };
}

// An uncaught throw in main reaches the session log while it is open, from init to cleanup (G3 member 7). The monitor event on purpose: Electron shows its
// error box only while it is the sole 'uncaughtException' listener, so a plain listener would silently remove the box.
// No 'unhandledRejection' listener either: Node's warning already reaches the log through main's console.error override,
// and a listener would silence it.
function installCrashLogging(proc = process) {
    proc.on('uncaughtExceptionMonitor', (err, origin) => {
        try {
            error('process', `${origin}: ${err?.stack ?? err}`);
        } catch (_e) {
            // A logging failure must not turn into a second exception here.
        }
    });
}

module.exports = {
    init,
    log,
    warn,
    error,
    logPerf,
    cleanup,
    getLogPath,
    normalizeRendererLogEntry,
    sanitizeLogText,
    installCrashLogging,
};
