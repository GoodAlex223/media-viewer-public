// The similarity module's entry (v2 P1b, plan Task 9): activate builds the module on its host and starts it.
// testApi is the module itself (design § 6, v2 spec § 7.13): the E2E reads its state and stands in for its members
// (_createHashPool, computePerceptualHash, runSortingWorker) on it, as it did on window.mediaViewer, so the run must
// call them on that same object.
import { SimilarityModule } from './similarity-module.js';

export function activate(host) {
    const similarity = new SimilarityModule(host);
    similarity.start();
    return { deactivate: () => similarity.deactivate(), testApi: similarity };
}
