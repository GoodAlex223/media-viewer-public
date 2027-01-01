// hashFile gives up on a stalled video after 30 s. It used to leave the <video> its src, so the element could go on
// loading the file. computeFeatures in media-viewer.js releases its own on the same timeout.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hashFile, MAIN_ROUTE_TIMEOUT_MS } from '../modules/similarity/ui/main-thread-hash.js';

let videos;

beforeEach(() => {
    videos = [];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal('document', {
        createElement: () => {
            const video = { addEventListener: () => {} }; // a file that never answers: no event ever fires
            videos.push(video);
            return video;
        },
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

async function timeOutOnStalledVideo() {
    const releaseVideo = vi.fn();
    const settled = hashFile('photos/clip.mp4', {
        isJxl: () => false,
        decodeJxl: vi.fn(),
        releaseVideo,
        toMediaUrl: (p) => p,
    }).catch((error) => error);
    await vi.advanceTimersByTimeAsync(MAIN_ROUTE_TIMEOUT_MS);
    return { error: await settled, releaseVideo };
}

describe('hashFile on a stalled video', () => {
    it('rejects at the timeout', async () => {
        const { error } = await timeOutOnStalledVideo();
        expect(error.message).toBe('Timeout: processing took too long');
        expect(videos).toHaveLength(1);
    });

    it('releases the video it gave up on', async () => {
        const { releaseVideo } = await timeOutOnStalledVideo();
        expect(releaseVideo).toHaveBeenCalledWith(videos[0]);
    });
});
