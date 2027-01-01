// =============================================================================
// FabricationBatchClient — main-thread entry for project-wide fabrication sets
//
// Spawns FabricationBatch.worker so the CPU-bound build (structural solve for
// every sub-array + document composition) keeps the UI responsive; environments
// without Worker (unit tests, SSR) fall back to the pure function inline.
//
// Kept SEPARATE from FabricationBatch.ts on purpose: the worker file imports
// FabricationBatch.ts, so if that module also contained the
// `new Worker(new URL(...))` call, Vite's worker bundling would recurse into
// itself and deadlock the production build.
// =============================================================================

import { buildFabricationBatch, type FabricationBatchInput, type FabricationBatchOutput } from './FabricationBatch';

let activeWorker: Worker | null = null;

export function generateFabricationBatch(input: FabricationBatchInput): Promise<string> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(buildFabricationBatch(input));
  }
  return new Promise((resolve, reject) => {
    // A new request supersedes any batch still running.
    if (activeWorker) activeWorker.terminate();
    const worker = new Worker(new URL('./FabricationBatch.worker.ts', import.meta.url), { type: 'module' });
    activeWorker = worker;
    const done = () => { if (activeWorker === worker) activeWorker = null; worker.terminate(); };
    worker.onmessage = (e: MessageEvent<FabricationBatchOutput>) => {
      done();
      const msg = e.data;
      if (msg.ok && msg.result != null) resolve(msg.result);
      else reject(new Error(msg.error || 'Fabrication batch failed'));
    };
    worker.onerror = (err) => {
      done();
      // Worker bootstrap failures (CSP, bundling) shouldn't kill the feature —
      // fall back to generating on the main thread.
      try { resolve(buildFabricationBatch(input)); }
      catch { reject(err.error instanceof Error ? err.error : new Error(err.message || 'Fabrication batch worker failed')); }
    };
    worker.postMessage(input);
  });
}
