// The sort-run state the similarity sort and the AI sort share, and the perf-log line both write (v2 P1b, plan
// Task 1, D15). One sort runs at a time: each sort refuses to start while the other runs, and both cancel through
// the active run's controller (the progress card's Cancel, a folder load, the quit). `isPredictionSorting` stays the
// AI sort's own re-entrancy flag on MediaViewer.
export class SortState {
    #owner = null;
    #controller = null;

    // owner: 'similarity' | 'ai-sort' (a module's id, from P1b's host). Throws while any run is active: each caller
    // checks isRunning() first, so a throw here is a missed check, never a user's press. A run without a real
    // controller is refused at the call (PR #1 review #9): no end() could clear it.
    begin(owner, controller) {
        if (typeof owner !== 'string' || owner === '') {
            throw new TypeError('sorting.begin: owner must be a non-empty string');
        }
        if (!(controller instanceof AbortController)) {
            throw new TypeError('sorting.begin: controller must be an AbortController');
        }
        if (this.#controller) {
            throw new Error('a sort is already running');
        }
        this.#owner = owner;
        this.#controller = controller;
    }

    // Clears only the run that owns `controller`: a finally that runs late never ends a newer run.
    end(controller) {
        if (controller && controller === this.#controller) {
            this.#owner = null;
            this.#controller = null;
        }
    }

    isRunning(owner = undefined) {
        return this.#controller !== null && (owner === undefined || owner === this.#owner);
    }

    get owner() {
        return this.#owner;
    }

    get controller() {
        return this.#controller;
    }

    // The progress card's Cancel.
    abort() {
        this.#controller?.abort();
    }
}

// The line MediaViewer._logSortPerf hands to logPerf: the label (default "AI sort"), the outcome, the total since
// perf.start, each phase that ran with its note, and the file count (perf.files, else the live count). The timing
// harness and people read it across builds, so its text does not change.
export function formatSortPerf(perf, liveCount, now = performance.now()) {
    const ms = (v) => `${Math.round(v)}ms`;
    const parts = perf.phases.map(([name, v, note]) => `${name}=${ms(v)}${note ? ` (${note})` : ''}`);
    parts.push(`files=${perf.files ?? liveCount}`);
    return `${perf.label ?? 'AI sort'}: outcome=${perf.outcome} total=${ms(now - perf.start)} | ${parts.join(' | ')}`;
}
