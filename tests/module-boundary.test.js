// v2 rule M-1 (spec § 6.2), the source scan: main never requires a module's code. Lint already refuses a computed
// require()/import() name in every main-process file (eslint.config.mjs, DYNAMIC_LOAD_BAN; tests/lint-guard.test.js
// proves it fires), so the names main loads are literals, and this scan reads them: none may reach into modules/.
// The one exception the spec allows is main/adapters/index.js, the literal list of reviewed adapters (a later
// phase; absent in P1a).
//
// Both halves fail closed (PR #100 review #8): the files come from main's own require graph, followed from main.js,
// so a file main loads cannot be missed by a hand-kept list, and a local require that resolves to nothing, or a folder
// that cannot be read, fails the test instead of shrinking the scan. ESLint itself says which rules each file gets.
//
// Blind spots, stated: a computed argument (lint's half), and a require( written inside a string or regex literal,
// which this scan reads as code. Comments are stripped first, so prose that quotes a require is not one.
import { describe, it, expect } from 'vitest';
import { ESLint } from 'eslint';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import path from 'path';
import config from '../eslint.config.mjs';

const root = path.resolve(__dirname, '..');
const eslint = new ESLint({ cwd: root, overrideConfigFile: path.join(root, 'eslint.config.mjs') });
const M1_MESSAGE = 'Main-process code loads only literal module names (v2 rule M-1).';

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const LITERAL_LOADS = /\b(?:require|import)\(\s*(['"`])([^'"`$]*)\1\s*\)/g;

// Every string-literal argument of require(…) or import(…) that names something under modules/, in any letter case
// and with either separator: NTFS opens Modules\x as modules/x.
export function findModuleRequires(src) {
    const fold = (name) => name.replace(/\\/g, '/').replace(/[A-Z]/g, (c) => c.toLowerCase());
    return [...stripComments(src).matchAll(LITERAL_LOADS)]
        .map((m) => m[2])
        .filter((name) => /(^|\/)modules\//.test(fold(name)));
}

// Every .js file under a repo folder. A folder that is absent gives [] only when `optional` (modules/ ships empty
// until P1b); any other error fails, since a scan that read nothing reads as a pass.
function jsFilesUnder(dir, { keep = () => true, optional = false } = {}) {
    let entries;
    try {
        entries = readdirSync(path.join(root, dir), { recursive: true });
    } catch (err) {
        if (optional && err.code === 'ENOENT') {
            return [];
        }
        throw err;
    }
    return entries
        .map((f) => `${dir}/${f.split(path.sep).join('/')}`)
        .filter((f) => f.endsWith('.js'))
        .filter(keep);
}

// The repo files main loads, by following literal local requires from main.js. A package or a built-in is not code
// this repo can plant in, so the walk stops there. A local require that resolves to no file throws.
function mainRequireGraph(entry = 'main.js') {
    const seen = new Set();
    const queue = [entry];
    while (queue.length > 0) {
        const file = queue.shift();
        if (seen.has(file)) {
            continue;
        }
        seen.add(file);
        if (!file.endsWith('.js')) {
            continue;
        }
        const src = stripComments(readFileSync(path.join(root, file), 'utf8'));
        for (const [, , name] of src.matchAll(LITERAL_LOADS)) {
            if (!name.startsWith('.')) {
                continue;
            }
            const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), name));
            const hit = [base, `${base}.js`, `${base}/index.js`].find(
                (c) => existsSync(path.join(root, c)) && statSync(path.join(root, c)).isFile()
            );
            if (!hit) {
                throw new Error(`${file}: require('${name}') resolves to no file`);
            }
            queue.push(hit);
        }
    }
    return [...seen].filter((f) => f.endsWith('.js'));
}

// Whether ESLint lints `file` with M-1's ban (the config ESLint itself computes for it).
async function hasM1(file) {
    const computed = await eslint.calculateConfigForFile(path.join(root, file));
    const entries = computed.rules?.['no-restricted-syntax'];
    return Array.isArray(entries) && entries.some((e) => e && e.message === M1_MESSAGE);
}

// Block 1 of the lint config, read from the config itself so the two lists cannot drift.
const mainBlock = config.find((block) => Array.isArray(block.files) && block.files.includes('logger.js'));

describe('M-1 source scan', () => {
    it('finds a planted require of module code (control: the scan fires)', () => {
        expect(findModuleRequires("const g = require('../modules/fetch/main/gallery-dl.js');\n")).toEqual([
            '../modules/fetch/main/gallery-dl.js',
        ]);
        expect(findModuleRequires("await import('./modules/x/main/a.js');\n")).toEqual(['./modules/x/main/a.js']);
    });

    // PR #100 review #8: the filter read only 'modules/', and NTFS resolves both of these to the same folder.
    it('finds one spelled with a capital or with backslashes', () => {
        expect(findModuleRequires("require('../Modules/x/main/a.js');\n")).toEqual(['../Modules/x/main/a.js']);
        const back = String.raw`require('..\\modules\\x\\main\\a.js');` + '\n';
        expect(findModuleRequires(back)).toEqual([String.raw`..\\modules\\x\\main\\a.js`]);
    });

    it('ignores a require quoted in a comment, and one of a non-module file', () => {
        const src = "// require('../modules/x/main/a.js')\n/* import('./modules/y.js') */\nrequire('./main/x.js');\n";
        expect(findModuleRequires(src)).toEqual([]);
    });

    it("reads block 1's file list from the lint config", () => {
        expect(mainBlock.files).toContain('main.js');
    });

    it("follows main's requires to the files it loads (control: the graph is not empty)", () => {
        expect(mainRequireGraph()).toEqual(
            expect.arrayContaining([
                'main.js',
                'main/module-registry.js',
                'main/folder-files.js',
                'ipc-guard.js',
                'media-formats.js',
                'feature-cache-transport.js',
            ])
        );
    });

    it("every file main's requires reach is linted with M-1", async () => {
        expect(await hasM1('media-viewer.js')).toBe(false); // control: the check can say no
        const missing = [];
        for (const file of mainRequireGraph()) {
            if (!(await hasM1(file))) {
                missing.push(file);
            }
        }
        expect(missing).toEqual([]);
    });

    it('no main-process file requires module code, but main/adapters/index.js', () => {
        const scanned = new Set([
            ...mainBlock.files,
            ...mainRequireGraph(),
            ...jsFilesUnder('main'),
            ...jsFilesUnder('modules', { keep: (f) => f.split('/')[2] === 'main', optional: true }),
        ]);
        const hits = [...scanned]
            .filter((f) => f !== 'main/adapters/index.js')
            .flatMap((f) => findModuleRequires(readFileSync(path.join(root, f), 'utf8')).map((n) => `${f}: ${n}`));
        expect(hits).toEqual([]);
    });
});
