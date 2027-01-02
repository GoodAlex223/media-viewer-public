// A file that the app scheme refuses (404) is reported by the hash worker as the HTTP error, never hashed as if its
// error page were an image. The handler installs itself only in a worker, so a fake worker scope is in place first.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

class FakeWorkerScope {
    constructor() {
        this.posts = [];
        this.onmessage = null;
    }
    postMessage(message) {
        this.posts.push(message);
    }
}

let scope;
beforeEach(async () => {
    scope = new FakeWorkerScope();
    vi.stubGlobal('WorkerGlobalScope', FakeWorkerScope);
    vi.stubGlobal('self', scope);
    vi.resetModules();
    await import('../modules/similarity/workers/hash-worker.js');
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('hash-worker.js on a file the app refuses', () => {
    it('answers with the HTTP error and reads no bytes', async () => {
        const arrayBuffer = vi.fn(async () => new ArrayBuffer(0));
        vi.stubGlobal('fetch', async () => ({ ok: false, status: 404, arrayBuffer }));
        await scope.onmessage({ data: { type: 'hash', id: 7, url: 'app://media-viewer/@fs/gone.jpg' } });
        expect(scope.posts).toEqual([{ type: 'result', id: 7, ok: false, error: 'HTTP 404' }]);
        expect(arrayBuffer).not.toHaveBeenCalled();
    });
});
