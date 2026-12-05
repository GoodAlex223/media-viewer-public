// v2 P1b plan Task 9: the one real wiring test (design § 6). The real module host (core/module-host.js) over small
// fakes of MediaViewer's deps runs the real similarity module, from its real module.json, checked by main's own
// validator: activation registers the four sorters and renders today's controls into the sort slot; a press with a
// cached order applies through order.apply and saves through the module's folder file; the quit's deactivate aborts a
// run.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { ModuleHost } from '../../../core/module-host.js';
import * as SimilarityEntry from '../../../modules/similarity/ui/index.js';
import { installFakeDocument } from './fake-dom.js';
import { fakeViewerDeps, fileAt, memStorage, FOLDER } from './fake-host.js';

const require = createRequire(import.meta.url);
const { validateManifest } = require('../../../main/module-registry.js');

// The module's list row as main's registry builds it (rowOf), from the manifest its validator accepts.
function similarityRow() {
    const text = readFileSync(new URL('../../../modules/similarity/module.json', import.meta.url), 'utf8');
    const result = validateManifest(text, { folderName: 'similarity' });
    expect(result.errors).toBeUndefined();
    const m = result.manifest;
    return {
        id: m.id,
        name: m.name,
        version: m.version,
        description: m.description,
        root: 'app',
        entryPath: `modules/${m.id}/${m.entry}`,
        status: 'enabled',
        reason: null,
        enabledAtLaunch: true,
        enabledNext: true,
        defaultEnabled: m.defaultEnabled,
        requires: [...m.requires],
        optional: [...m.optional],
        folderFiles: m.folderFiles.map((f) => ({ ...f })),
        uses: m.uses.map((u) => ({ ...u })),
        contributes: { ...m.contributes },
        workers: [...m.workers],
        legacySettingsKeys: [...m.legacySettingsKeys],
    };
}

async function startSimilarity({ files = [], settings = {} } = {}) {
    const deps = fakeViewerDeps({ files });
    deps.api.listModules.mockResolvedValue({
        apiVersions: [1],
        order: ['similarity'],
        restartNeeded: false,
        modules: [similarityRow()],
    });
    const notify = vi.fn(() => ({ remove: vi.fn() }));
    const host = new ModuleHost({
        api: deps.api,
        notify,
        getFiles: () => deps.state.files,
        importModule: async (entryPath) => (entryPath === 'modules/similarity/ui/index.js' ? SimilarityEntry : null),
        storage: memStorage(settings),
        ...deps.groups,
    });
    await host.start();
    return { host, notify, ...deps, mod: host.testApis.similarity };
}

let dom;
beforeEach(() => {
    dom = installFakeDocument();
});
afterEach(() => {
    dom.restore();
    vi.restoreAllMocks();
});

describe('the similarity module on the real host', () => {
    it("registers the four sorters and renders today's controls into its part of the sort slot", async () => {
        const { host, slot } = await startSimilarity({ settings: { sortAlgorithm: 'simple', sortKValue: '120' } });
        expect(host.outcome('similarity')).toEqual({ state: 'active', reason: null });
        expect(host.sorters()).toEqual([
            { id: 'vptree', label: 'VP-Tree (Fastest)', module: 'similarity' },
            { id: 'mst', label: 'MST (Best Quality)', module: 'similarity' },
            { id: 'simple', label: 'Simple (Limited)', module: 'similarity' },
            { id: 'clip', label: 'CLIP (Semantic)', module: 'similarity' },
        ]);
        const [part] = slot.children;
        expect(part.dataset.module).toBe('similarity');
        expect(part.children.map((el) => el.id)).toEqual(['sortSimilarityBtn', 'sortAlgorithmSelect', 'sortSettings']);
        const button = slot.find('sortSimilarityBtn');
        expect(button.className).toBe('sort-similarity-btn');
        expect(button.title).toBe('Sort by visual similarity. Shift+click to force re-sort (ignores cache).');
        expect(button.children.map((el) => el.className)).toEqual(['btn-icon', 'btn-label']);
        expect(button.children[1].textContent).toBe('Sort by Similarity');
        const select = slot.find('sortAlgorithmSelect');
        expect(select.children.map((o) => [o.value, o.textContent])).toEqual([
            ['vptree', 'VP-Tree (Fastest)'],
            ['mst', 'MST (Best Quality)'],
            ['simple', 'Simple (Limited)'],
            ['clip', 'CLIP (Semantic)'],
        ]);
        expect(select.value).toBe('simple'); // the user's saved algorithm, read raw from its own key
        expect(slot.find('sortSettings').style.display).toBe('inline-flex'); // K shows for Simple
        expect(slot.find('sortKValue').value).toBe('120');
    });

    it('a press with a cached order applies it through order.apply and saves through its folder file', async () => {
        const files = ['a.png', 'b.png', 'c.png'].map((n) => fileAt(n));
        const { host, mod, groups, store, state } = await startSimilarity({
            files,
            settings: { sortAlgorithm: 'clip' },
        });
        // b.png is new since the cached order: CLIP places it beside its nearest neighbour, a.png.
        const vectors = { 'a.png': [1, 0], 'b.png': [0.96, 0.28], 'c.png': [0, 1] };
        groups.features.clipVector.mockImplementation((p) => Float32Array.from(vectors[p.split('\\').pop()]));
        store.set(FOLDER, '.sort_cache.json', {
            clip: { algorithm: 'clip', sortedPaths: ['c.png', 'a.png'], timestamp: Date.now() },
        });
        host.beginVisit(FOLDER);

        await mod.handleSortBySimilarity();

        const expected = ['c.png', 'a.png', 'b.png'].map((n) => `${FOLDER}\\${n}`);
        expect(groups.order.commit).toHaveBeenCalledTimes(1);
        expect(groups.order.commit.mock.calls[0][0]).toEqual(expected);
        expect(groups.order.commit.mock.calls[0][1].kind).toBe('similarity');
        expect(state.files.map((f) => f.path)).toEqual(expected);
        expect(groups.render.show).toHaveBeenCalled();
        expect(store.get(FOLDER, '.sort_cache.json').clip.sortedPaths).toEqual(['c.png', 'a.png', 'b.png']);
        expect(store.write).toHaveBeenCalledWith('similarity', FOLDER, '.sort_cache.json', expect.any(Object));
        expect(groups.sorting.logRun.mock.calls[0][0].outcome).toBe('done');
        expect(groups.sorting.isRunning()).toBe(false);
    });

    it("the button's click is the module's press", async () => {
        const { mod, slot } = await startSimilarity();
        const press = vi.spyOn(mod, 'handleSortBySimilarity').mockResolvedValue(undefined);
        slot.find('sortSimilarityBtn').dispatch('click', { shiftKey: true });
        expect(press).toHaveBeenCalledWith(true);
    });

    it("the quit's deactivate aborts a run in flight, which writes nothing and gives the run back", async () => {
        const files = ['a.png', 'b.png'].map((n) => fileAt(n));
        const { host, mod, groups, store, sorting } = await startSimilarity({ files });
        host.beginVisit(FOLDER);
        let release;
        store.read.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
        const run = mod.handleSortBySimilarity();
        expect(sorting.isRunning('similarity')).toBe(true);
        const controller = sorting.controller;

        const quit = host.deactivateAll();
        await vi.waitFor(() => expect(controller.signal.aborted).toBe(true));
        release({ status: 'absent' });
        await quit;
        await run;

        expect(sorting.isRunning()).toBe(false);
        expect(groups.order.commit).not.toHaveBeenCalled();
        expect(store.write).not.toHaveBeenCalled();
        expect(groups.sorting.logRun.mock.calls[0][0].outcome).toBe('stale');
    });
});
