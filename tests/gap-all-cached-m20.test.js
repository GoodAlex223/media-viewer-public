// Catches M20: after a run that found every file cached, navigating shows no extraction progress and arms no timer.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { FakeMain, makeHost, makeFiles, openFolder, resetHarness, extract } from './feature-cache-harness.js';

let host;

beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    clearTimeout(host.extractionResumeTimer);
    resetHarness();
    vi.restoreAllMocks();
});

describe('startBackgroundFeatureExtraction: everything cached (M20)', () => {
    it('leaves no extraction running, so user activity pauses nothing', async () => {
        const main = new FakeMain();
        host = makeHost(main);
        host.signalUserActivity = extract('signalUserActivity');
        host.resumeExtraction = extract('resumeExtraction');
        host.showBackgroundExtractionProgress = vi.fn();
        host.showNotification = vi.fn();
        const files = makeFiles('folderA', 'a', 2);
        await openFolder(main, host, 'folderA', files);
        for (const file of files) {
            host.featureCache.set(file.path, new Float32Array(64).fill(0.1));
        }

        await host.startBackgroundFeatureExtraction();
        expect(host.showNotification).toHaveBeenCalledWith('All 2 features loaded from cache', 'success');

        host.signalUserActivity();
        expect(host.showBackgroundExtractionProgress).not.toHaveBeenCalled();
        expect(host.extractionPaused).toBe(false);
        expect(host.extractionResumeTimer).toBeNull();
    });
});
