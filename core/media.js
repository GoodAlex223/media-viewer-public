// Media helpers a module reaches through host.media (v2 P1b, plan Task 4): the queue of JXL decodes a hash asks for,
// moved out of media-viewer.js unchanged, and pass-throughs to the viewer's own media helpers.

// A queued turn's bound: like the main hash route's (main-thread-hash.js MAIN_ROUTE_TIMEOUT_MS, which the renderer
// passes in while it still imports that file).
export const HASH_JXL_TURN_TIMEOUT_MS = 30_000;

// A signal-like view over an `isStopped()` function, read when the turn comes up, as isStopped was. The renderer's
// hash routes stop through a function; a module passes its run's own AbortSignal.
export function stoppedSignal(isStopped) {
    return {
        get aborted() {
            return Boolean(isStopped?.());
        },
    };
}

export class MediaService {
    #tail = Promise.resolve();

    /**
     * @param {object} deps
     * @param {(path: string) => Promise<object>} deps.decodeJxl the viewer's decodeJxl (frame 0, then whenComplete)
     * @param {(path: string) => boolean} deps.isJxl
     * @param {(video: HTMLVideoElement) => void} deps.releaseVideo
     * @param {(path: string) => string} deps.toMediaUrl
     * @param {number} [deps.timeoutMs]
     */
    constructor({ decodeJxl, isJxl, releaseVideo, toMediaUrl, timeoutMs = HASH_JXL_TURN_TIMEOUT_MS }) {
        this._decodeJxl = decodeJxl;
        this._isJxl = isJxl;
        this._releaseVideo = releaseVideo;
        this._toMediaUrl = toMediaUrl;
        this.timeoutMs = timeoutMs;
    }

    toUrl(path) {
        return this._toMediaUrl(path);
    }

    isJxl(path) {
        return this._isJxl(path);
    }

    releaseVideo(video) {
        this._releaseVideo(video);
    }

    // Every JXL decode a hash asks for, one at a time app-wide (PR #87 review #1). The JXL worker decodes one request
    // at a time, and decodeJxl's 15 s frame-0 timer starts at the post, so decodes posted together timed each other
    // out (8-12 s each at 6000x4000) and the files went unsorted. Queued here, a decode waits outside its timer, as
    // the one-file-at-a-time loop's did; the main route's hashFile timer, armed before its decode, still counts the
    // wait (plan Residual "A long animated JXL stalls the hash JXL queue"). A turn whose `signal` is aborted when it
    // comes up skips it ('Stopped').
    decodeJxlForHash(filePath, { signal = null } = {}) {
        // Bounded like the main route: decodeJxl's own timer starts only at its post, after the worker's init and the
        // file read, so a decode, or a stream, that never settles would otherwise hold the queue for the session.
        const bounded = (promise) => {
            let timer;
            return Promise.race([
                promise,
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error('JXL decode timeout')), this.timeoutMs);
                }),
            ]).finally(() => clearTimeout(timer));
        };
        const turn = this.#tail.then(() => {
            if (signal?.aborted) {
                throw new Error('Stopped');
            }
            return bounded(this._decodeJxl(filePath));
        });
        // The hash has its frame 0 when the turn resolves, but the worker decodes every frame of an animated JXL
        // before it takes the next request: the queue moves on when the stream completes (round 2 #2), or after the
        // bound. A longer stream lets the next request into a worker still streaming (the same Residual).
        this.#tail = turn
            .then((entry) => (entry?.whenComplete ? bounded(entry.whenComplete) : undefined))
            .then(
                () => {},
                () => {}
            );
        return turn;
    }
}
