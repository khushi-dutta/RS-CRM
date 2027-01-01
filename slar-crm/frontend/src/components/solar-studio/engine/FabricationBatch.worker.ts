// =============================================================================
// FabricationBatch.worker — thin Web Worker shell around buildFabricationBatch
//
// All logic lives in FabricationBatch.ts (pure, unit-tested); this module only
// registers the message handler, so it is never imported on the main thread —
// only instantiated via `new Worker(new URL(...))`.
// =============================================================================

import { buildFabricationBatch, type FabricationBatchInput, type FabricationBatchOutput } from './FabricationBatch';

self.onmessage = (e: MessageEvent<FabricationBatchInput>) => {
  try {
    const result = buildFabricationBatch(e.data);
    (self as unknown as Worker).postMessage({ ok: true, result } satisfies FabricationBatchOutput);
  } catch (err) {
    (self as unknown as Worker).postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) } satisfies FabricationBatchOutput);
  }
};
