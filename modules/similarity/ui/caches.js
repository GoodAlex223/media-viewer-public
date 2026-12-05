// The similarity sort's two folder caches and the placement over a cached order (v2 P1b, plan Task 9), moved from
// media-viewer.js. They are methods of SimilarityModule (similarity-module.js assigns them to its prototype), so the
// run calls them as `this.…`, as it always did.
//
// The caches are the module's folder files (module.json), read and written through host.store for one folder visit:
// the visit a run or an offer was made in. A visit that has ended reads and writes nothing (C9). Names and formats are
// unchanged (v2 spec § 13): main writes JSON.stringify(value, null, 2), the layout the renderer wrote.
// The read rules (design § 5.2): `absent` is empty. `unreadable` because the file does not parse is empty and is
// overwritten, so a corrupt cache stays recomputable, as it always was. Any other `unreadable` (not permitted, a link,
// over the cap) is empty for the run and is never saved over (a failed read is never absent, .claude/rules/modules.md):
// such a save fails, and the run warns once.

export const HASH_CACHE = '.hash_cache.json';
export const SORT_CACHE = '.sort_cache.json';

// A read the caller may treat as empty and write over: no file, or one that does not parse.
const overwritable = (read) =>
    read.status === 'absent' || (read.status === 'unreadable' && read.reason === 'does not parse');
const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
// The file lives in the media folder, so its values are untrusted (G1): only a blockhash bit string may reach
// calculateHammingDistance, whose loop runs to hash.length. Anything else is skipped and simply recomputed.
const isHash = (hash) => typeof hash === 'string' && hash.length <= 4096 && /^[01]+$/.test(hash);

export const cacheMethods = {
    // Visit-explicit (G2 spec § 6.4): reads the visit's cache, and loads nothing (returns 0) when that visit has ended
    // once the read resolves, so one folder's hashes never land in another's map. A load after which memory holds all
    // a save would keep of the file marks the visit merged, so saveHashCache skips its read (PR #85 #20): a parsed file,
    // no file, or one that does not parse (written over anyway). That lets a save asked for in onVisitEnd, the quit's,
    // be issued at the call: a read first would end with the visit, and the store would then refuse the write (PR #2
    // review #1). A file unreadable for any other reason clears the mark: the save reads it again and refuses to write
    // over it. A load gone stale leaves the mark alone.
    async loadHashCache(visit = this._visit) {
        if (!visit) return 0;

        try {
            const read = await this.host.store.folderFile(HASH_CACHE).read(visit);
            if (!visit.isLive()) return 0;
            this._hashCacheMergedVisit = read.status === 'unreadable' && !overwritable(read) ? null : visit;

            if (read.status === 'ok') {
                const cache = read.value;
                if (!isPlainObject(cache)) return 0;
                // Convert cache entries back to a Map with full paths
                const loaded = new Map();
                for (const [fileName, hash] of Object.entries(cache)) {
                    if (!isHash(hash)) continue;
                    // Reconstruct full path from base folder + filename
                    loaded.set(this.host.path.join(visit.folder, fileName), hash);
                }
                this.perceptualHashes = loaded;
                console.log(`Loaded ${this.perceptualHashes.size} hashes from cache`);
                return this.perceptualHashes.size;
            }
            if (read.status === 'unreadable') {
                console.log(`Hash cache unreadable (${read.reason}), will compute fresh hashes`);
            }
        } catch (_error) {
            // Cache file doesn't exist or is invalid, start fresh
            if (visit.isLive()) {
                this._hashCacheMergedVisit = null;
            }
            console.log('No hash cache found, will compute fresh hashes');
        }
        return 0;
    },

    // Visit-explicit (G2 spec § 6.4): writes nothing unless the visit is live, and then writes the entries it holds at
    // the call (copied before any await) to that visit's folder, never to whatever opens meanwhile.
    // Merge on save (G2 PR 1, F5), like saveSortCache's read-before-write: a save of the in-memory hashes alone would
    // overwrite the whole file with a partial set. The file's entries are kept, under the same validation loadHashCache
    // applies (the file is untrusted folder content), and the in-memory entries overlay them. The merge runs once per
    // visit (PR #85 #20): its disk-only entries join memory, so later saves write memory alone, with no read, and their
    // write is issued at the call (a save asked for in onVisitEnd still reaches the folder, C9). A load already counts
    // as the merge (_hashCacheMergedVisit), unless it found the file unreadable. A file that does not parse is written
    // over; one
    // unreadable for any other reason is not, and the save fails (the read rules above).
    // Returns true when written, false when the write failed or was refused, null when the visit has ended (nothing
    // written). The caller posts the user-facing warning, so a run posts it once, not once per periodic save
    // (PR #85 #18).
    async saveHashCache(visit = this._visit) {
        if (!visit || !visit.isLive()) return null;

        try {
            const entries = [...this.perceptualHashes.entries()];
            const cacheFile = this.host.path.join(visit.folder, HASH_CACHE);
            // Store only filenames as keys, not full paths
            const cache = {};
            if (this._hashCacheMergedVisit !== visit) {
                const read = await this.host.store.folderFile(HASH_CACHE).read(visit);
                // The visit ended during the read: the map is the next folder's now, and the store refuses the write.
                if (!visit.isLive()) return null;
                if (read.status === 'unreadable' && !overwritable(read)) {
                    throw new Error(`${HASH_CACHE} is unreadable (${read.reason}), not saved over`);
                }
                if (read.status === 'ok' && isPlainObject(read.value)) {
                    for (const [fileName, hash] of Object.entries(read.value)) {
                        if (isHash(hash)) {
                            cache[fileName] = hash;
                        }
                    }
                }
                for (const [fileName, hash] of Object.entries(cache)) {
                    const fullPath = this.host.path.join(visit.folder, fileName);
                    if (!this.perceptualHashes.has(fullPath)) {
                        this.perceptualHashes.set(fullPath, hash);
                    }
                }
                this._hashCacheMergedVisit = visit;
            }
            for (const [fullPath, hash] of entries) {
                // Extract filename from full path
                cache[this.host.path.basename(fullPath)] = hash;
            }
            const res = await this.host.store.folderFile(HASH_CACHE).write(visit, cache);
            if (!res?.success) {
                throw new Error(res?.error || 'write failed'); // a refused write is reported, not silent
            }
            console.log(`Hash cache saved to: ${cacheFile}`);
            return true;
        } catch (error) {
            console.error('Failed to save hash cache:', error);
            return false;
        }
    },

    // ==================== SORT CACHE METHODS ====================

    // Visit-explicit (G2 spec § 6.4, M4): reads the visit's cache, and returns nothing when that visit has ended once
    // the read resolves. The file is folder content: an entry counts only when its sortedPaths is an array, and only
    // its string names are kept (PR #2 review #3: a non-array that passed a truthy check threw "not iterable" in the
    // cached apply, failing every sort with that algorithm).
    async loadSortCache(algorithm, visit = this._visit) {
        if (!visit) return null;

        try {
            const read = await this.host.store.folderFile(SORT_CACHE).read(visit);
            if (!visit.isLive()) return null;

            if (read.status === 'ok') {
                const entry = read.value?.[algorithm];
                if (isPlainObject(entry) && Array.isArray(entry.sortedPaths)) {
                    return { ...entry, sortedPaths: entry.sortedPaths.filter((name) => typeof name === 'string') };
                }
            }
        } catch (_error) {
            // Cache file doesn't exist or is invalid
        }
        console.log('No sort cache found for algorithm:', algorithm);
        return null;
    },

    // Visit-explicit (G2 spec § 6.4): reads and writes the visit's folder only, and nothing once the visit has ended (the
    // store refuses the write, and the order is the folder's that was left).
    async saveSortCache(algorithm, sortedPaths, startFile, visit = this._visit) {
        if (!visit || !visit.isLive()) return;

        try {
            // Load existing cache or create new
            const read = await this.host.store.folderFile(SORT_CACHE).read(visit);
            if (!visit.isLive()) return;
            if (read.status === 'unreadable' && !overwritable(read)) {
                throw new Error(`${SORT_CACHE} is unreadable (${read.reason}), not saved over`);
            }
            // The file is folder content: JSON that is not a plain object ([] would drop the entry when stringified,
            // null or a string would throw on the assignment) starts fresh (PR #85 #17).
            const cache = read.status === 'ok' && isPlainObject(read.value) ? read.value : {};

            // Store only filenames, not full paths
            const fileNames = sortedPaths.map((fullPath) => this.host.path.basename(fullPath));

            // Get start file name
            const startFileName = startFile ? this.host.path.basename(startFile) : null;

            cache[algorithm] = {
                algorithm,
                sortedPaths: fileNames,
                timestamp: Date.now(),
                startFile: startFileName,
                totalFiles: fileNames.length,
            };

            const res = await this.host.store.folderFile(SORT_CACHE).write(visit, cache);
            if (!res?.success) {
                throw new Error(res?.error || 'write failed');
            }
            console.log(`Sort cache saved for ${algorithm}: ${fileNames.length} files`);
        } catch (error) {
            console.error('Failed to save sort cache:', error);
            this.host.ui.notify('⚠️ Failed to save sort cache', 'warning');
        }
    },

    // Visit-explicit (G2 spec § 6.4): reads and writes the visit's folder only.
    async deleteSortCache(algorithm, visit = this._visit) {
        if (!visit || !visit.isLive()) return;

        try {
            const read = await this.host.store.folderFile(SORT_CACHE).read(visit);
            // No file, an unreadable one, or JSON that is not a plain object (PR #85 #17): no entry to delete.
            if (read.status !== 'ok' || !isPlainObject(read.value)) return;
            const cache = read.value;

            if (!cache[algorithm]) return;
            if (!visit.isLive()) return;

            delete cache[algorithm];
            const res = await this.host.store.folderFile(SORT_CACHE).write(visit, cache);
            if (!res?.success) {
                throw new Error(res?.error || 'write failed');
            }
            console.log(`Sort cache deleted for algorithm: ${algorithm}`);
        } catch (error) {
            console.error('Failed to delete sort cache entry:', error);
            this.host.ui.notify('⚠️ Failed to delete sort cache', 'warning');
        }
    },

    // Computes a cached order over the files listed now and returns it with its stats; it never changes the list (G2
    // PR 1: _applySimilarityOrder commits through host.order.apply). `isLive` is the only liveness check (R-T4b): the
    // apply function passes its entry's (not stale, its own signal not aborted). After every await, a placement no longer
    // live throws before it stores a hash, reports progress or returns. Passed through to the placement, with `hashing`
    // (insertNewFilesInSortedOrder's).
    async applyCachedSortOrder(cachedData, algorithm, isLive = null, hashing = null) {
        // The default (null) is this module's own run, for a direct caller.
        const live = isLive ?? (() => !this._runController?.signal.aborted);
        const assertLive = () => {
            if (!live()) {
                throw new Error('Sorting cancelled by user');
            }
        };
        // Get current file names in folder, from each listed file's name (PR #85 #22): no await before the placement,
        // so the live list cannot change under this loop.
        const currentFileNames = new Set();
        const fileNameToFile = new Map();
        for (const file of this.host.files.list()) {
            currentFileNames.add(file.name);
            fileNameToFile.set(file.name, file);
        }

        // Separate cached files that still exist vs new files
        const cachedOrder = [];
        const removedFiles = [];
        for (const fileName of cachedData.sortedPaths) {
            if (currentFileNames.has(fileName)) {
                cachedOrder.push(fileNameToFile.get(fileName));
                currentFileNames.delete(fileName); // Mark as processed
            } else {
                removedFiles.push(fileName);
            }
        }

        // Remaining files in currentFileNames are new files
        const newFiles = [];
        for (const fileName of currentFileNames) {
            newFiles.push(fileNameToFile.get(fileName));
        }

        // If we have new files, find best positions for them
        let order;
        if (newFiles.length > 0 && cachedOrder.length > 0) {
            this.host.progress.update({ phase: `Inserting ${newFiles.length} new files…` });
            // Prefer explicit algorithm from caller; fall back to the cache entry's algorithm
            // field (added in feature/clip-sort-followups). Old caches without either route
            // safely through the Hamming else-branch.
            order = await this.insertNewFilesInSortedOrder(
                cachedOrder,
                newFiles,
                algorithm ?? cachedData.algorithm,
                isLive,
                hashing
            );
            assertLive();
        } else {
            // Just use cached order (new files at end if any)
            order = [...cachedOrder, ...newFiles];
        }

        return {
            order,
            stats: {
                cached: cachedOrder.length,
                removed: removedFiles.length,
                added: newFiles.length,
            },
        };
    },

    // Returns sortedFiles with newFiles placed by similarity; never changes the list. Throws 'Sorting cancelled by user'
    // at the top of each placement iteration and after every await (the hash pool's canary, each of its results, the
    // 25-file yield) once `isLive()` turns false (G2 PR 1 R-T4a/R-T4b, PR 2 B4): the last await must not resolve into a
    // hash write or a progress call. The pool is terminated in a finally. `isLive` is the only check; the default (for a
    // direct caller) is this module's own run, the apply function's is its entry's. `hashing`: the apply function's
    // { signal, stats?, onResult? } for the pool.
    async insertNewFilesInSortedOrder(sortedFiles, newFiles, algorithm, isLive = null, hashing = null) {
        // The default (null) is this module's own run, for a direct caller.
        const live = isLive ?? (() => !this._runController?.signal.aborted);
        const assertLive = () => {
            if (!live()) {
                throw new Error('Sorting cancelled by user');
            }
        };
        const insertions = [];

        if (algorithm === 'clip') {
            // CLIP path: score by cosine distance over core's CLIP vectors (the features service).
            // Files without CLIP vectors are end-appended (matches sortMediaBySimilarityClip's
            // first-time-sort fallback). No on-demand CLIP extraction here — the cache-hit
            // path is expected to be near-instant; firing main-process inference would
            // add ~100-200ms per missing file via IPC.
            for (let i = 0; i < newFiles.length; i++) {
                assertLive();
                const newFile = newFiles[i];
                const newVec = this.features.clipVector(newFile.path);

                if (!newVec) {
                    insertions.push({ file: newFile, index: sortedFiles.length, distance: Infinity });
                    continue;
                }

                let bestIndex = sortedFiles.length;
                let bestScore = Infinity;

                for (let j = 0; j <= sortedFiles.length; j++) {
                    let score = 0;
                    let count = 0;

                    if (j > 0) {
                        const prevVec = this.features.clipVector(sortedFiles[j - 1].path);
                        if (prevVec) {
                            score += this.calculateCosineDistance(newVec, prevVec);
                            count++;
                        }
                    }

                    if (j < sortedFiles.length) {
                        const nextVec = this.features.clipVector(sortedFiles[j].path);
                        if (nextVec) {
                            score += this.calculateCosineDistance(newVec, nextVec);
                            count++;
                        }
                    }

                    if (count > 0) {
                        score = score / count;
                        if (score < bestScore) {
                            bestScore = score;
                            bestIndex = j;
                        }
                    }
                }

                insertions.push({ file: newFile, index: bestIndex, distance: bestScore });

                if ((i + 1) % 10 === 0 || i === newFiles.length - 1) {
                    this.host.progress.update({ phase: 'Placing new files', current: i + 1, total: newFiles.length });
                }
                if ((i + 1) % 25 === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    assertLive();
                }
            }
        } else {
            // Hash path (vptree, mst, simple, or undefined). The new files with no hash are hashed first, through the
            // one pool sequence (_hashThroughPool): a stale placement must not put a folder's hashes into the map of
            // the folder open now (spec A6). Its signal stops the pool on a Cancel or a gen bump (PR #87 review #10).
            const missing = newFiles.filter((f) => !this.perceptualHashes.has(f.path)).map((f) => f.path);
            await this._hashThroughPool(missing, {
                assertLive,
                signal: hashing?.signal ?? null,
                stats: hashing?.stats ?? null,
                onResult: hashing?.onResult ?? null,
                onProgress: (done) =>
                    this.host.progress.update({ phase: 'Hashing new files', current: done, total: missing.length }),
            });

            // The placement: a file with no hash (its hash failed) goes to the end.
            for (let i = 0; i < newFiles.length; i++) {
                assertLive();
                const newFile = newFiles[i];

                const newHash = this.perceptualHashes.get(newFile.path);
                if (!newHash) {
                    insertions.push({ file: newFile, index: sortedFiles.length, distance: Infinity });
                    continue;
                }

                let bestIndex = sortedFiles.length;
                let bestScore = Infinity;

                for (let j = 0; j <= sortedFiles.length; j++) {
                    let score = 0;
                    let count = 0;

                    if (j > 0) {
                        const prevHash = this.perceptualHashes.get(sortedFiles[j - 1].path);
                        if (prevHash) {
                            score += this.calculateHammingDistance(newHash, prevHash);
                            count++;
                        }
                    }

                    if (j < sortedFiles.length) {
                        const nextHash = this.perceptualHashes.get(sortedFiles[j].path);
                        if (nextHash) {
                            score += this.calculateHammingDistance(newHash, nextHash);
                            count++;
                        }
                    }

                    if (count > 0) {
                        score = score / count;
                        if (score < bestScore) {
                            bestScore = score;
                            bestIndex = j;
                        }
                    }
                }

                insertions.push({ file: newFile, index: bestIndex, distance: bestScore });

                if ((i + 1) % 10 === 0 || i === newFiles.length - 1) {
                    this.host.progress.update({ phase: 'Placing new files', current: i + 1, total: newFiles.length });
                }
                if ((i + 1) % 25 === 0) {
                    await new Promise((resolve) => setTimeout(resolve, 0));
                    assertLive();
                }
            }
        }

        // Sort insertions by index descending so we can insert without affecting indices
        insertions.sort((a, b) => b.index - a.index);

        const result = [...sortedFiles];
        for (const { file, index } of insertions) {
            result.splice(index, 0, file);
        }

        return result;
    },
};
