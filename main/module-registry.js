// v2 P1a: the module registry (spec §§ 6.1, 6.5 steps 1–2, 8.1). Main reads every <root>/<folder>/module.json as
// data, never as code (rule M-1): it validates the manifest strictly (plan C6), resolves dependencies, and keeps the
// user's toggles in modules.json. Toggles take effect on restart, so a row has the state it launched with
// (`enabledAtLaunch`, which `status` reflects) and the state the next launch will have (`enabledNext`).
//
// No Electron import: main.js injects the fs, the roots, the writer (atomic-write.js) and the logger.
'use strict';

const path = require('path');

const SUPPORTED_API_VERSIONS = Object.freeze([1]);
// Today's per-folder files, which core still reads and writes itself. No module may declare one; each later phase
// moves its names to the module that takes the file over (bulk ratings: P4b). P1b moved .hash_cache.json and
// .sort_cache.json to the similarity module.
const CORE_RESERVED_FOLDER_FILES = Object.freeze(['.bulk_rated.json', '.feature_cache.json', '.tournament_state.json']);

const MANIFEST_MAX_BYTES = 65536;
const STATE_MAX_BYTES = 65536;
const ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const ENTRY_RE = /^ui\/[A-Za-z0-9._/-]+\.js$/;
// Lower-case ASCII only: NTFS folds case, so `.BULK_RATED.json` would be core's file on disk, and `.A.json` and `.a.json`
// one file declared twice (security review, 2026-11-11). Exact comparisons below are then safe.
const FOLDER_FILE_RE = /^\.[a-z0-9_-]{1,58}\.json$/;
const FOLDER_FILE_MAX_BYTES = 268435456;
const MAX_DEPENDENCIES = 16;
const MAX_FOLDER_FILES = 8;
const MAX_WORKERS = 8;
const MAX_LEGACY_KEYS = 16;
// v2 P1b: the services core provides to a module's `uses` (a module's own `provides` arrive later), the one
// contribution a module may claim, and a worker's path (served by the app scheme from the module's workers/).
const CORE_SERVICES = Object.freeze(['features']);
const CONTRIBUTION_KEYS = ['sortSlot'];
const WORKER_RE = /^workers\/[A-Za-z0-9._/-]+\.js$/;
// A legacy settings key is a bare localStorage key a module keeps reading under its old name (v2 spec § 13), so the
// user's settings carry over. No dot, so it can never look like a module.<id>. key.
const LEGACY_KEY_RE = /^[A-Za-z][A-Za-z0-9]{0,63}$/;
// Every localStorage key core reads or writes (tests/module-registry.test.js pins this list against the renderer and
// core/): no module may claim one as its legacy key and write over core's setting.
const CORE_SETTINGS_KEYS = Object.freeze([
    'autoCloseErrors',
    'customDislikeFolder',
    'customLikeFolder',
    'customShortcuts',
    'customSpecialFolder',
    'enableClipFeatures',
    'featureWorkerCount',
    'mlPredictionEnabled',
    'recentFolders',
    'showPredictionBadges',
    'showRatingConfirmations',
]);
// Keys whose meaning arrives with a later phase: absent or empty until that phase widens this validator (C6).
const LATER_KEYS = ['provides', 'appData', 'styles', 'jobs', 'tools', 'permissions'];
const P1B_KEYS = ['uses', 'contributes', 'workers', 'legacySettingsKeys'];
const REQUIRED_KEYS = ['id', 'name', 'version', 'apiVersion', 'entry', 'defaultEnabled'];
const KNOWN_KEYS = new Set([
    ...REQUIRED_KEYS,
    'description',
    'requires',
    'optional',
    'folderFiles',
    ...P1B_KEYS,
    ...LATER_KEYS,
]);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v) =>
    v === undefined || (Array.isArray(v) && v.length === 0) || (isPlainObject(v) && !Object.keys(v).length);
const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

function checkIdList(key, value, selfId, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push(`${key}: must be a list of module ids`);
        return [];
    }
    if (value.length > MAX_DEPENDENCIES) {
        errors.push(`${key}: at most ${MAX_DEPENDENCIES} ids`);
    }
    const seen = new Set();
    for (const id of value) {
        if (typeof id !== 'string' || !ID_RE.test(id)) {
            errors.push(`${key}: ${JSON.stringify(id)} is not a module id`);
        } else if (id === selfId) {
            errors.push(`${key}: a module cannot depend on itself`);
        } else if (seen.has(id)) {
            errors.push(`${key}: ${id} is listed twice`);
        }
        seen.add(id);
    }
    return value;
}

function checkFolderFiles(value, reserved, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push('folderFiles: must be a list');
        return [];
    }
    if (value.length > MAX_FOLDER_FILES) {
        errors.push(`folderFiles: at most ${MAX_FOLDER_FILES} files`);
    }
    const names = new Set();
    for (const decl of value) {
        if (!isPlainObject(decl)) {
            errors.push('folderFiles: each entry is { name, kind, maxBytes }');
            continue;
        }
        const extra = Object.keys(decl).filter((k) => !['name', 'kind', 'maxBytes'].includes(k));
        if (extra.length) {
            errors.push(`folderFiles: unknown key ${extra[0]}`);
        }
        const { name, kind, maxBytes } = decl;
        if (typeof name !== 'string' || !FOLDER_FILE_RE.test(name)) {
            errors.push(`folderFiles: ${JSON.stringify(name)} is not a lower-case dot-file .json name`);
        } else if (reserved.includes(name)) {
            errors.push(`folderFiles: ${name} is owned by core`);
        } else if (names.has(name)) {
            errors.push(`folderFiles: ${name} is declared twice`);
        }
        names.add(name);
        if (kind !== 'cache' && kind !== 'data') {
            errors.push(`folderFiles: kind of ${name} must be cache or data`);
        }
        if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > FOLDER_FILE_MAX_BYTES) {
            errors.push(`folderFiles: maxBytes of ${name} must be a whole number from 1 to ${FOLDER_FILE_MAX_BYTES}`);
        }
    }
    // Only the plain objects: an entry reported above (a null, a string) has no fields to read (PR #100 review #12).
    return value.filter(isPlainObject).map(({ name, kind, maxBytes }) => ({ name, kind, maxBytes }));
}

function checkUses(value, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push('uses: must be a list');
        return [];
    }
    if (value.length > MAX_DEPENDENCIES) {
        errors.push(`uses: at most ${MAX_DEPENDENCIES} services`);
    }
    const seen = new Set();
    const out = [];
    for (const use of value) {
        if (!isPlainObject(use) || typeof use.name !== 'string' || typeof use.optional !== 'boolean') {
            errors.push('uses: each entry is { name, optional }');
            continue;
        }
        const extra = Object.keys(use).filter((k) => !['name', 'optional'].includes(k));
        if (extra.length) {
            errors.push(`uses: unknown key ${extra[0]}`);
        }
        if (!CORE_SERVICES.includes(use.name)) {
            errors.push(`uses: ${use.name} is not a service`);
        } else if (seen.has(use.name)) {
            errors.push(`uses: ${use.name} is listed twice`);
        }
        seen.add(use.name);
        out.push({ name: use.name, optional: use.optional });
    }
    return out;
}

function checkContributes(value, errors) {
    if (value === undefined) {
        return {};
    }
    if (!isPlainObject(value)) {
        errors.push('contributes: must be an object');
        return {};
    }
    for (const key of Object.keys(value)) {
        if (!CONTRIBUTION_KEYS.includes(key)) {
            errors.push(`contributes: unknown key ${key}`);
        }
    }
    if ('sortSlot' in value && value.sortSlot !== true) {
        errors.push('contributes: sortSlot must be true');
    }
    return value.sortSlot === true ? { sortSlot: true } : {};
}

function checkWorkers(value, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push('workers: must be a list');
        return [];
    }
    if (value.length > MAX_WORKERS) {
        errors.push(`workers: at most ${MAX_WORKERS} files`);
    }
    const seen = new Set();
    for (const w of value) {
        // As for entry: a string only, and no segment the app scheme will not serve.
        const segments = typeof w === 'string' ? w.split('/') : null;
        if (!segments || !WORKER_RE.test(w) || segments.some((seg) => seg === '' || seg.startsWith('.'))) {
            errors.push('workers: each is a .js file under workers/, with no empty segment or one starting with a dot');
        } else if (seen.has(w)) {
            errors.push(`workers: ${w} is listed twice`);
        }
        seen.add(w);
    }
    return value.filter((w) => typeof w === 'string');
}

function checkLegacyKeys(value, errors) {
    if (value === undefined) {
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push('legacySettingsKeys: must be a list');
        return [];
    }
    if (value.length > MAX_LEGACY_KEYS) {
        errors.push(`legacySettingsKeys: at most ${MAX_LEGACY_KEYS} keys`);
    }
    const seen = new Set();
    for (const key of value) {
        if (typeof key !== 'string' || !LEGACY_KEY_RE.test(key)) {
            errors.push(`legacySettingsKeys: ${JSON.stringify(key)} is not a setting key`);
        } else if (CORE_SETTINGS_KEYS.includes(key)) {
            errors.push(`legacySettingsKeys: ${key} is core's setting`);
        } else if (seen.has(key)) {
            errors.push(`legacySettingsKeys: ${key} is listed twice`);
        }
        seen.add(key);
    }
    return value.filter((k) => typeof k === 'string');
}

/**
 * Validates one module.json's text against the manifest (P1a plan Task 2's table, widened by v2 P1b Task 5).
 * @param {string} json the file's text (a byte-order mark is stripped)
 * @param {{ folderName: string, reservedFolderFiles?: readonly string[] }} options
 * @returns {{ ok: true, manifest: object } | { ok: false, errors: string[] }}
 */
function validateManifest(json, { folderName, reservedFolderFiles = CORE_RESERVED_FOLDER_FILES }) {
    if (typeof json !== 'string') {
        return { ok: false, errors: ['module.json: not text'] };
    }
    if (Buffer.byteLength(json, 'utf8') > MANIFEST_MAX_BYTES) {
        return { ok: false, errors: [`module.json: over ${MANIFEST_MAX_BYTES} bytes`] };
    }
    let m;
    try {
        m = JSON.parse(stripBom(json));
    } catch (err) {
        return { ok: false, errors: [`module.json: not valid JSON (${err.message})`] };
    }
    if (!isPlainObject(m)) {
        return { ok: false, errors: ['module.json: must be a JSON object'] };
    }

    const errors = [];
    for (const key of Object.keys(m)) {
        if (!KNOWN_KEYS.has(key)) {
            errors.push(`${key}: unknown key ${key}`);
        } else if (LATER_KEYS.includes(key) && !isEmpty(m[key])) {
            errors.push(`${key}: not supported yet by host API v1 (arrives with a later phase)`);
        }
    }
    for (const key of REQUIRED_KEYS) {
        if (!(key in m)) {
            errors.push(`${key}: required`);
        }
    }

    if ('id' in m) {
        if (typeof m.id !== 'string' || !ID_RE.test(m.id)) {
            errors.push(`id: ${JSON.stringify(m.id)} must be lowercase letters, digits and dashes (at most 40)`);
        } else if (m.id === 'core') {
            errors.push('id: core is reserved');
        } else if (m.id !== folderName) {
            errors.push(`id: ${m.id} does not equal its folder name ${folderName}`);
        }
    }
    if ('name' in m && (typeof m.name !== 'string' || m.name.length < 1 || m.name.length > 60)) {
        errors.push('name: must be 1 to 60 characters');
    }
    if ('version' in m && (typeof m.version !== 'string' || !VERSION_RE.test(m.version))) {
        errors.push('version: must look like 1.0.0');
    }
    if ('apiVersion' in m && !SUPPORTED_API_VERSIONS.includes(m.apiVersion)) {
        errors.push(
            `apiVersion: ${JSON.stringify(m.apiVersion)} is not supported (this host: ${SUPPORTED_API_VERSIONS})`
        );
    }
    if ('description' in m && (typeof m.description !== 'string' || m.description.length > 200)) {
        errors.push('description: at most 200 characters');
    }
    if ('entry' in m) {
        // A string only (ENTRY_RE.test would coerce an array), and no segment starting with a dot: the app scheme
        // serves none (app-protocol.js moduleFilePath), so such an entry would validate and then fail to import.
        const segments = typeof m.entry === 'string' ? m.entry.split('/') : null;
        if (!segments || !ENTRY_RE.test(m.entry) || segments.some((s) => s === '' || s.startsWith('.'))) {
            errors.push('entry: must be a .js file under ui/, with no empty segment or one starting with a dot');
        }
    }
    if ('defaultEnabled' in m && typeof m.defaultEnabled !== 'boolean') {
        errors.push('defaultEnabled: must be true or false');
    }
    const requires = checkIdList('requires', m.requires, m.id, errors);
    const optional = checkIdList('optional', m.optional, m.id, errors);
    for (const id of optional) {
        if (requires.includes(id)) {
            errors.push(`optional: ${id} is also in requires`);
        }
    }
    const folderFiles = checkFolderFiles(m.folderFiles, reservedFolderFiles, errors);
    const uses = checkUses(m.uses, errors);
    const contributes = checkContributes(m.contributes, errors);
    const workers = checkWorkers(m.workers, errors);
    const legacySettingsKeys = checkLegacyKeys(m.legacySettingsKeys, errors);

    if (errors.length) {
        return { ok: false, errors };
    }
    return {
        ok: true,
        manifest: {
            id: m.id,
            name: m.name,
            version: m.version,
            apiVersion: m.apiVersion,
            description: m.description ?? '',
            entry: m.entry,
            defaultEnabled: m.defaultEnabled,
            requires: [...requires],
            optional: [...optional],
            folderFiles,
            uses,
            contributes,
            workers,
            legacySettingsKeys,
        },
    };
}

// The shortest path from `start` back to itself inside one strongly connected set, as "a → b → a".
function describeCycle(start, members, edgesOf) {
    const prev = new Map([[start, null]]);
    const queue = [start];
    while (queue.length) {
        const at = queue.shift();
        for (const next of edgesOf(at)) {
            if (next === start) {
                const pathIds = [start];
                for (let p = at; p !== start; p = prev.get(p)) {
                    pathIds.splice(1, 0, p);
                }
                return `dependency cycle: ${[...pathIds, start].join(' → ')}`;
            }
            if (members.has(next) && !prev.has(next)) {
                prev.set(next, at);
                queue.push(next);
            }
        }
    }
    return `dependency cycle: ${[...members].sort().join(', ')}`;
}

// Tarjan's strongly connected sets over `ids`, each set of two or more ids is a cycle.
function findCycles(ids, edgesOf) {
    let counter = 0;
    const index = new Map();
    const low = new Map();
    const stack = [];
    const onStack = new Set();
    const cycles = [];
    function visit(v) {
        index.set(v, counter);
        low.set(v, counter);
        counter++;
        stack.push(v);
        onStack.add(v);
        for (const w of edgesOf(v)) {
            if (!index.has(w)) {
                visit(w);
                low.set(v, Math.min(low.get(v), low.get(w)));
            } else if (onStack.has(w)) {
                low.set(v, Math.min(low.get(v), index.get(w)));
            }
        }
        if (low.get(v) === index.get(v)) {
            const set = new Set();
            let w;
            do {
                w = stack.pop();
                onStack.delete(w);
                set.add(w);
            } while (w !== v);
            if (set.size > 1) {
                cycles.push(set);
            }
        }
    }
    for (const id of ids) {
        if (!index.has(id)) {
            visit(id);
        }
    }
    return cycles;
}

/**
 * @param {object} deps
 * @param {{ realpath, readdir, stat, readFile }} deps.fs fs.promises (or a fake)
 * @param {{ dir: string, kind: 'app' | 'e2e' }[]} deps.roots module roots, searched in order; a missing one is skipped
 * @param {string} deps.statePath modules.json
 * @param {{ writeFileAtomic: (target: string, data: string) => Promise<void> }} deps.writer atomic-write.js's writer
 * @param {{ warn: (source: string, message: string) => void }} deps.logger
 * @param {readonly string[]} [deps.reservedFolderFiles]
 */
function createModuleRegistry({
    fs,
    roots,
    statePath,
    writer,
    logger,
    reservedFolderFiles = CORE_RESERVED_FOLDER_FILES,
}) {
    let records = []; // one per module folder found, in root then folder-name order
    let byId = new Map(); // id → record, for ids held by exactly one folder
    let order = [];
    let savedEnabled = {}; // modules.json's `enabled`, unknown ids included
    let setChain = Promise.resolve();

    async function readState() {
        let text;
        try {
            const st = await fs.stat(statePath);
            if (st.size > STATE_MAX_BYTES) {
                logger.warn(
                    'modules',
                    `modules.json is over ${STATE_MAX_BYTES} bytes; using the defaults for this launch`
                );
                return {};
            }
            text = await fs.readFile(statePath, 'utf8');
        } catch (err) {
            if (err && err.code !== 'ENOENT') {
                logger.warn(
                    'modules',
                    `modules.json could not be read (${err.message}); using the defaults for this launch`
                );
            }
            return {};
        }
        let parsed;
        try {
            parsed = JSON.parse(stripBom(String(text)));
        } catch (_err) {
            parsed = null;
        }
        if (!isPlainObject(parsed) || parsed.version !== 1 || !isPlainObject(parsed.enabled)) {
            logger.warn(
                'modules',
                'modules.json is not { "version": 1, "enabled": {…} }; using the defaults for this launch'
            );
            return {};
        }
        return { ...parsed.enabled };
    }

    async function readModuleFolder(rootDir, kind, name) {
        const joined = path.join(rootDir, name);
        let st;
        try {
            st = await fs.stat(joined);
        } catch (_err) {
            return null;
        }
        if (!st.isDirectory()) {
            return null;
        }
        const manifestPath = path.join(joined, 'module.json');
        let mst;
        try {
            mst = await fs.stat(manifestPath);
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                return null; // not a module folder
            }
            return {
                folderName: name,
                dir: joined,
                root: kind,
                manifest: null,
                errors: [`module.json: ${err.message}`],
            };
        }
        const record = { folderName: name, dir: joined, root: kind, manifest: null, errors: [] };
        try {
            if ((await fs.realpath(joined)) !== joined) {
                record.errors.push('the module folder is a link');
                return record;
            }
            if (!mst.isFile()) {
                record.errors.push('module.json: not a file');
                return record;
            }
            if (mst.size > MANIFEST_MAX_BYTES) {
                record.errors.push(`module.json: over ${MANIFEST_MAX_BYTES} bytes`);
                return record;
            }
            const result = validateManifest(String(await fs.readFile(manifestPath, 'utf8')), {
                folderName: name,
                reservedFolderFiles,
            });
            if (!result.ok) {
                record.errors.push(...result.errors);
                return record;
            }
            const entryPath = path.join(joined, ...result.manifest.entry.split('/'));
            const entryStat = await fs.stat(entryPath).catch(() => null);
            if (!entryStat || !entryStat.isFile()) {
                record.errors.push(`entry: ${result.manifest.entry} is not a file`);
                return record;
            }
            // stat follows a link; the app scheme refuses one (realpath must equal the joined path), so say so here
            // rather than list the module as enabled and fail its import (PR #100 review #12).
            if ((await fs.realpath(entryPath).catch(() => null)) !== entryPath) {
                record.errors.push(`entry: ${result.manifest.entry} is a link`);
                return record;
            }
            // Each worker the same way (v2 P1b): a file, and not a link, or the app scheme refuses it at the run.
            for (const w of result.manifest.workers) {
                const workerPath = path.join(joined, ...w.split('/'));
                const workerStat = await fs.stat(workerPath).catch(() => null);
                if (!workerStat || !workerStat.isFile()) {
                    record.errors.push(`workers: ${w} is not a file`);
                    return record;
                }
                if ((await fs.realpath(workerPath).catch(() => null)) !== workerPath) {
                    record.errors.push(`workers: ${w} is a link`);
                    return record;
                }
            }
            record.manifest = result.manifest;
        } catch (err) {
            record.errors.push(`module.json: ${err.message}`);
        }
        return record;
    }

    const rowId = (r) => (r.manifest ? r.manifest.id : r.folderName);
    const invalidate = (r, reason) => {
        if (!r.errors.length) {
            r.errors.push(reason);
        }
    };
    const isValid = (r) => r.errors.length === 0;

    function wantedAtLaunch(r) {
        const saved = Object.hasOwn(savedEnabled, rowId(r)) ? savedEnabled[rowId(r)] : undefined;
        return typeof saved === 'boolean' ? saved : Boolean(r.manifest && r.manifest.defaultEnabled);
    }

    function resolve() {
        // Duplicates (C15): an id held by two folders, or a folder file declared by two modules, invalidates every
        // module involved, so no outcome depends on which root or folder was read first.
        const idGroups = new Map();
        for (const r of records) {
            idGroups.set(rowId(r), [...(idGroups.get(rowId(r)) || []), r]);
        }
        for (const [id, group] of idGroups) {
            if (group.length > 1) {
                const where = group.map((r) => r.root).join(' and ');
                group.forEach((r) => invalidate(r, `duplicate id ${id} (in ${where})`));
            }
        }
        const fileOwners = new Map();
        for (const r of records.filter(isValid)) {
            for (const decl of r.manifest.folderFiles) {
                fileOwners.set(decl.name, [...(fileOwners.get(decl.name) || []), r]);
            }
        }
        for (const [name, owners] of fileOwners) {
            if (owners.length > 1) {
                const ownerIds = owners.map(rowId);
                owners.forEach((r) =>
                    invalidate(
                        r,
                        `folderFiles: ${name} is also declared by ${ownerIds.filter((i) => i !== rowId(r)).join(', ')}`
                    )
                );
            }
        }

        // The sort slot and a legacy settings key each have one owner (v2 P1b), so two claimants are both invalid.
        const claims = new Map();
        const claim = (what, r) => claims.set(what, [...(claims.get(what) || []), r]);
        for (const r of records.filter(isValid)) {
            if (r.manifest.contributes.sortSlot) {
                claim('contributes: sortSlot', r);
            }
            r.manifest.legacySettingsKeys.forEach((k) => claim(`legacySettingsKeys: ${k}`, r));
        }
        for (const [what, owners] of claims) {
            if (owners.length > 1) {
                const ownerIds = owners.map(rowId);
                owners.forEach((r) =>
                    invalidate(r, `${what} is also claimed by ${ownerIds.filter((i) => i !== rowId(r)).join(', ')}`)
                );
            }
        }

        byId = new Map();
        for (const [id, group] of idGroups) {
            if (group.length === 1) {
                byId.set(id, group[0]);
            }
        }

        // Cycles over requires ∪ optional, among the modules still valid.
        const validIds = () => [...byId.keys()].filter((id) => isValid(byId.get(id))).sort();
        const edgesOf = (id) => {
            const m = byId.get(id).manifest;
            return [...m.requires, ...m.optional].filter((d) => byId.has(d) && isValid(byId.get(d))).sort();
        };
        for (const members of findCycles(validIds(), edgesOf)) {
            const start = [...members].sort()[0];
            const reason = describeCycle(start, members, edgesOf);
            members.forEach((id) => invalidate(byId.get(id), reason));
        }

        // Topological order (Kahn, ties by id): each module after everything it requires or welcomes.
        const ids = validIds();
        const pending = new Map(ids.map((id) => [id, new Set(edgesOf(id))]));
        order = [];
        while (pending.size) {
            const ready = [...pending.keys()].filter((id) => pending.get(id).size === 0).sort();
            const next = ready[0];
            order.push(next);
            pending.delete(next);
            pending.forEach((deps) => deps.delete(next));
        }

        // Status in that order, so a dependency's status is known before its dependents'.
        for (const r of records) {
            r.enabledAtLaunch = wantedAtLaunch(r);
            r.enabledNext = r.enabledAtLaunch;
            if (!isValid(r)) {
                r.status = 'invalid';
                r.reason = r.errors.join('; ');
            }
        }
        for (const id of order) {
            const r = byId.get(id);
            r.reason = null;
            if (!r.enabledAtLaunch) {
                r.status = 'off';
                continue;
            }
            r.status = 'enabled';
            for (const dep of r.manifest.requires) {
                const d = byId.get(dep);
                const anyRow = records.some((x) => rowId(x) === dep);
                let reason = null;
                if (!anyRow) {
                    reason = `requires ${dep}, which is not installed`;
                } else if (!d || d.status === 'invalid') {
                    reason = `disabled because ${dep} is not valid`;
                } else if (d.status === 'off') {
                    reason = `disabled because ${dep} is off`;
                } else if (d.status === 'blocked') {
                    reason = `disabled because ${dep} is disabled`;
                }
                if (reason) {
                    r.status = 'blocked';
                    r.reason = reason;
                    break;
                }
            }
        }
    }

    async function load() {
        records = [];
        savedEnabled = await readState();
        for (const root of roots) {
            let rootDir;
            try {
                rootDir = await fs.realpath(root.dir);
            } catch (err) {
                if (err && err.code !== 'ENOENT') {
                    logger.warn('modules', `module root (${root.kind}) could not be opened: ${err.message}`);
                }
                continue;
            }
            let names;
            try {
                names = await fs.readdir(rootDir);
            } catch (err) {
                logger.warn('modules', `module root (${root.kind}) could not be listed: ${err.message}`);
                continue;
            }
            for (const name of [...names].sort()) {
                const record = await readModuleFolder(rootDir, root.kind, name);
                if (record) {
                    records.push(record);
                }
            }
        }
        resolve();
    }

    function rowOf(r) {
        const m = r.manifest;
        return {
            id: rowId(r),
            name: m ? m.name : r.folderName,
            version: m ? m.version : '',
            description: m ? m.description : '',
            root: r.root,
            entryPath: m && r.status !== 'invalid' ? `modules/${m.id}/${m.entry}` : null,
            status: r.status,
            reason: r.reason,
            enabledAtLaunch: r.enabledAtLaunch,
            enabledNext: r.enabledNext,
            defaultEnabled: Boolean(m && m.defaultEnabled),
            requires: m ? [...m.requires] : [],
            optional: m ? [...m.optional] : [],
            folderFiles: m ? m.folderFiles.map((f) => ({ ...f })) : [],
            uses: m ? m.uses.map((u) => ({ ...u })) : [],
            contributes: m ? { ...m.contributes } : {},
            workers: m ? [...m.workers] : [],
            legacySettingsKeys: m ? [...m.legacySettingsKeys] : [],
        };
    }

    function list() {
        return {
            apiVersions: [...SUPPORTED_API_VERSIONS],
            order: [...order],
            restartNeeded: records.some((r) => r.enabledNext !== r.enabledAtLaunch),
            modules: records.map(rowOf),
        };
    }

    async function applyEnabled(id, enabled) {
        const r = byId.get(id);
        if (!r) {
            return { error: `no module ${id}` };
        }
        if (r.status === 'invalid') {
            return { error: `${id} is not valid` };
        }
        const next = { ...savedEnabled, [id]: enabled };
        try {
            await writer.writeFileAtomic(statePath, JSON.stringify({ version: 1, enabled: next }, null, 2));
        } catch (err) {
            return { error: err && err.message ? err.message : String(err) };
        }
        savedEnabled = next;
        r.enabledNext = enabled;
        return list();
    }

    // One toggle at a time, so each builds on the last one written: two quick clicks keep both.
    function setEnabled(id, enabled) {
        const run = setChain.then(() => applyEnabled(id, enabled));
        setChain = run.catch(() => {});
        return run;
    }

    function isActive(id) {
        const r = byId.get(id);
        return Boolean(r && r.enabledAtLaunch && r.status === 'enabled');
    }

    function folderFileDecl(owner, name) {
        if (!isActive(owner)) {
            return null;
        }
        const decl = byId.get(owner).manifest.folderFiles.find((f) => f.name === name);
        return decl ? { kind: decl.kind, maxBytes: decl.maxBytes } : null;
    }

    function moduleDir(id) {
        const r = byId.get(id);
        return r && r.status !== 'invalid' ? r.dir : null;
    }

    return { load, list, setEnabled, moduleDir, folderFileDecl, isActive };
}

module.exports = {
    SUPPORTED_API_VERSIONS,
    CORE_RESERVED_FOLDER_FILES,
    CORE_SERVICES,
    CORE_SETTINGS_KEYS,
    validateManifest,
    createModuleRegistry,
};
