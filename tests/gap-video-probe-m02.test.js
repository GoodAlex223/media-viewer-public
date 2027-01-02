// Catches M02: a video's probed metadata (duration, fps, audio, bitrate, size) reaches its feature vector.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import * as MediaUrl from '../media-url.js';
import { extract } from './feature-cache-harness.js';

const require = createRequire(import.meta.url);
const { extractFeatures } = require('../feature-extractor.js');

/** A fake <video> that loads and seeks at once; its own size (64x48) differs from the probed one. */
class FakeVideo extends EventTarget {
    constructor() {
        super();
        this.videoWidth = 64;
        this.videoHeight = 48;
    }
    set src(_value) {
        this._fire('loadeddata');
    }
    set currentTime(_t) {
        this._fire('seeked');
    }
    removeAttribute() {}
    load() {}
    _fire(type) {
        setTimeout(() => this.dispatchEvent(new Event(type)), 0);
    }
}

const saved = {
    window: globalThis.window,
    document: globalThis.document,
    MediaUrl: globalThis.MediaUrl,
    extractFeatures: globalThis.extractFeatures,
};

beforeEach(() => {
    globalThis.MediaUrl = MediaUrl;
    globalThis.extractFeatures = extractFeatures;
    globalThis.document = {
        createElement: (tag) =>
            tag === 'video'
                ? new FakeVideo()
                : {
                      getContext: () => ({
                          drawImage() {},
                          getImageData: (_x, _y, w, h) => ({
                              width: w,
                              height: h,
                              data: new Uint8ClampedArray(w * h * 4),
                          }),
                      }),
                  },
    };
});

afterEach(() => {
    globalThis.window = saved.window;
    globalThis.document = saved.document;
    globalThis.MediaUrl = saved.MediaUrl;
    globalThis.extractFeatures = saved.extractFeatures;
});

describe('computeFeatures: video metadata (M02)', () => {
    it('puts the probed duration, fps, audio, bitrate and size into the vector', async () => {
        const probeVideo = vi.fn(async () => ({
            success: true,
            info: { duration: 99, fps: 30, hasAudio: true, bitrate: 1000, width: 1920, height: 1080 },
        }));
        globalThis.window = { electronAPI: { probeVideo } }; // no FaceDetector
        const ctx = {
            featureCache: new Map(),
            featureMetadata: new Map(),
            mediaFiles: [],
            _releaseVideo: extract('_releaseVideo'),
        };

        const features = await extract('computeFeatures').call(
            ctx,
            'videos/clip.mp4',
            { size: 1000 },
            { useHostCache: false }
        );

        expect(probeVideo).toHaveBeenCalledWith('videos/clip.mp4');
        expect(features).toHaveLength(64);
        expect(features[43]).toBe(1); // the probed 1920 px, not the element's 64 px
        expect(features[57]).toBeCloseTo(2 / 3, 5); // duration: log10(99 + 1) / 3
        expect(features[58]).toBeCloseTo(0.5, 5); // fps: 30 / 60
        expect(features[59]).toBe(1); // has audio
        expect(features[60]).toBeCloseTo(0.6, 5); // bitrate: log10(1000) / 5
    });
});
