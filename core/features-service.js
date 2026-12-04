// Core's `features` service (v2 P1b, plan Task 5): what a module reaches through host.services.use('features') while
// the features themselves are still core's (they move to the features module in P4a). Each value is read from core at
// the call. The CLIP toggle announces itself synchronously, before its own async work, so a listener's change lands
// before the toggle's next statement (the similarity module reverts its CLIP algorithm before the CLIP sort cache is
// deleted; CLAUDE.md § State Management).
export class FeaturesService {
    #listeners = [];

    /**
     * @param {object} deps
     * @param {() => boolean} deps.enabled enableClipFeatures
     * @param {(path: string) => Float32Array | undefined} deps.clipVector the file's CLIP vector, if extracted
     * @param {() => boolean} deps.needsExtraction a listed file has no CLIP vector yet
     * @param {(options: { signal?: AbortSignal }) => Promise<void>} deps.extract load the cache and extract the rest
     */
    constructor({ enabled, clipVector, needsExtraction, extract }) {
        this._enabled = enabled;
        this._clipVector = clipVector;
        this._needsExtraction = needsExtraction;
        this._extract = extract;
    }

    enabled() {
        return this._enabled();
    }

    // Core's own vector, not a copy: read-only to a module (core/host-api.js, PR #1 review #11).
    clipVector(path) {
        return this._clipVector(path);
    }

    needsExtraction() {
        return this._needsExtraction();
    }

    extract({ signal } = {}) {
        return this._extract({ signal });
    }

    // Returns a disposer.
    onEmbeddingsToggled(fn) {
        this.#listeners.push(fn);
        return () => {
            this.#listeners = this.#listeners.filter((l) => l !== fn);
        };
    }

    // The CLIP toggle's first statement. A throwing listener is logged and skipped.
    emitEmbeddingsToggled(enabled) {
        for (const fn of [...this.#listeners]) {
            try {
                fn(enabled);
            } catch (err) {
                console.error('features.onEmbeddingsToggled listener failed:', err);
            }
        }
    }
}
