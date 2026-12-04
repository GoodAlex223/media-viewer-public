// core/features-service.js (v2 P1b plan Task 5): core's `features` service, the one a module reaches through
// host.services.use('features') while the features themselves are still core's (they move in P4a). The embeddings
// toggle is announced synchronously, before the toggle's own async work (Review Focus 4: the similarity module reverts
// its CLIP algorithm before the CLIP sort cache is deleted).
import { describe, it, expect, vi } from 'vitest';
import { FeaturesService } from '../core/features-service.js';

function service(o = {}) {
    let on = true;
    const deps = {
        enabled: () => on,
        clipVector: vi.fn((p) => (p === '/f/a' ? new Float32Array(512) : undefined)),
        needsExtraction: vi.fn(() => true),
        extract: vi.fn(async () => {}),
        ...o,
    };
    return { svc: new FeaturesService(deps), deps, set: (v) => (on = v) };
}

describe('FeaturesService', () => {
    it('reads each value from core at the call', () => {
        const { svc, deps, set } = service();
        expect(svc.enabled()).toBe(true);
        set(false);
        expect(svc.enabled()).toBe(false);
        expect(svc.clipVector('/f/a')).toBeInstanceOf(Float32Array);
        expect(svc.clipVector('/f/b')).toBeUndefined();
        expect(svc.needsExtraction()).toBe(true);
        expect(deps.needsExtraction).toHaveBeenCalledOnce();
    });

    it('extract passes the signal and returns core promise', async () => {
        const { svc, deps } = service();
        const signal = new AbortController().signal;
        await svc.extract({ signal });
        expect(deps.extract).toHaveBeenCalledWith({ signal });
    });

    it('announces the toggle synchronously, to every listener in order, before the emitter goes on', () => {
        const { svc } = service();
        const seq = [];
        svc.onEmbeddingsToggled((on) => seq.push(['first', on]));
        svc.onEmbeddingsToggled((on) => seq.push(['second', on]));
        svc.emitEmbeddingsToggled(false);
        seq.push('after');
        expect(seq).toEqual([['first', false], ['second', false], 'after']);
    });

    it('a throwing listener is logged and the next one still runs', () => {
        const { svc } = service();
        const seen = [];
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            svc.onEmbeddingsToggled(() => {
                throw new Error('boom');
            });
            svc.onEmbeddingsToggled((on) => seen.push(on));
            svc.emitEmbeddingsToggled(true);
            expect(seen).toEqual([true]);
            expect(errorSpy).toHaveBeenCalledOnce();
        } finally {
            errorSpy.mockRestore();
        }
    });

    it('the disposer removes its listener', () => {
        const { svc } = service();
        const fn = vi.fn();
        svc.onEmbeddingsToggled(fn)();
        svc.emitEmbeddingsToggled(false);
        expect(fn).not.toHaveBeenCalled();
    });
});
