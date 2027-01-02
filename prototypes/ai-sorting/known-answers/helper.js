'use strict';
// For the known-answer tests beside this file: the script with the names that its module.exports leaves out, small
// rows, and throwaway folders. Nothing here reads a real folder.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const FILE = path.join(__dirname, '..', 'real-folders.js');
const WIDTH = 64 + 512;

/** real-folders.js, compiled anew for each call with four more exports: a test may change its learners. */
function loadScript() {
    const script = new Module(FILE, module);
    script.filename = FILE;
    script.paths = Module._nodeModulePaths(path.dirname(FILE));
    const more = 'Object.assign(module.exports, { summarise, runLearner, MAIN_LEARNERS, CONTEXT_LEARNERS });';
    script._compile(`${fs.readFileSync(FILE, 'utf8')}\n${more}`, FILE);
    return script.exports;
}

/** What loadTrainingFolder gives back: rows([{ 0: 5, 42: 1 }]) is one file, all 576 numbers 0 but those two. */
function rows(files) {
    const vectors = new Float32Array(files.length * WIDTH);
    files.forEach((numbers, i) => {
        for (const [k, value] of Object.entries(numbers)) {
            vectors[i * WIDTH + Number(k)] = value;
        }
    });
    return { vectors, n: files.length, counts: { used: files.length } };
}

/** A temporary folder with `count` usable files and their cache; it goes when the test ends (t: its argument). */
function cacheFolder(t, count) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'known-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const features = {};
    for (let i = 0; i < count; i++) {
        const name = `f${i}.jpg`;
        fs.writeFileSync(path.join(dir, name), 'media bytes');
        const { size, mtimeMs } = fs.statSync(path.join(dir, name));
        features[name] = { vector: new Array(64).fill(0), clipVector: new Array(512).fill(0), size, mtime: mtimeMs };
    }
    fs.writeFileSync(path.join(dir, '.feature_cache.json'), JSON.stringify({ version: 4, features }));
    return dir;
}

module.exports = { loadScript, rows, cacheFolder };
