// v2 P1b E2E fixture module (tests/e2e/p1b-host.test.js), loaded only from the E2E module root. It uses every P1b host
// group the way the similarity module will: a control in the sort slot, a registered sorter, one run with the progress
// card, an order through order.apply, Restore Order, the will-change and order signals, the file hooks, the hash JXL
// queue, core's features service, and its own folder file.
export function activate(host) {
    const events = { willChange: [], orderChanged: [], removed: [], restored: [], toggled: [] };
    let stale = false; // this run's order is for an order that changed since (set by the will-change signal)
    let release = null; // a held run waits here before it applies

    const button = document.createElement('button');
    button.id = 'sortProbeBtn';
    button.type = 'button';
    button.textContent = 'Probe';
    host.ui.sortSlot().appendChild(button);

    host.sorting.registerSorter({ id: 'probe', label: 'Probe order' });
    host.order.onWillChange((reason) => {
        events.willChange.push(reason);
        stale = true;
    });
    host.files.onOrderChanged((kind) => events.orderChanged.push(kind));
    host.files.onFileRemoved((path) => {
        events.removed.push(path);
        return { probe: path };
    });
    host.files.onFileRestored((path, stash) => events.restored.push([path, stash ?? null]));
    const features = host.services.use('features');
    features.onEmbeddingsToggled((enabled) => events.toggled.push(enabled));

    let visit = null;
    host.folder.onLoaded((v) => (visit = v));
    const file = host.store.folderFile('.probe_cache.json');

    // The reversed order of the files on screen, through one run. `hold`: wait for releaseRun() before applying.
    async function sortReversed({ hold = false } = {}) {
        if (host.sorting.refuseStart()) {
            return { refused: true };
        }
        const controller = new AbortController();
        host.sorting.beginRun(controller);
        stale = false;
        try {
            host.progress.update({ phase: 'Probing', current: 1, total: 2 });
            const mark = host.order.mark();
            const paths = host.files.list().map((f) => f.path).reverse();
            if (hold) {
                await new Promise((resolve) => (release = resolve));
            }
            return await host.order.apply(paths, {
                kind: 'similarity',
                mark,
                isLive: () => !stale && !controller.signal.aborted,
            });
        } finally {
            host.sorting.endRun(controller);
            host.progress.clear();
        }
    }

    let held = null;
    return {
        testApi: {
            events: () => JSON.parse(JSON.stringify(events)),
            sorters: () => 'registered',
            sortReversed: () => sortReversed(),
            holdSort: () => {
                held = sortReversed({ hold: true });
                return true;
            },
            releaseSort: async () => {
                release?.();
                return held;
            },
            restore: () => host.order.restore(),
            current: () => ({ order: host.order.current(), file: host.files.current(), count: host.files.count() }),
            isRunning: () => host.sorting.isRunning(),
            featuresEnabled: () => features.enabled(),
            decodeJxl: async (path) => {
                const entry = await host.media.decodeJxl(path, { purpose: 'hash' });
                return { width: entry.width, height: entry.height, frames: entry.frames.length };
            },
            legacy: (value) => {
                host.settings.set('probeLegacyKey', value);
                return host.settings.get('probeLegacyKey', null);
            },
            // The store at scale (plan Task 6 Step 2): the module's own folder file.
            storeWrite: async (value) => {
                const t0 = performance.now();
                const r = await file.write(visit, value);
                return { ms: performance.now() - t0, ok: r.success === true };
            },
            storeRead: async () => {
                const t0 = performance.now();
                const r = await file.read(visit);
                return { ms: performance.now() - t0, status: r.status, entries: r.value ? Object.keys(r.value).length : 0 };
            },
        },
    };
}
