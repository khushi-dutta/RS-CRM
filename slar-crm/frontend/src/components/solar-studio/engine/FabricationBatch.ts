// =============================================================================
// FabricationBatch — project-wide fabrication drawing generation
//
// `buildFabricationBatch` is the pure CPU-bound build (structural solve for
// every sub-array + document composition). The Web Worker spawn wrapper lives
// in FabricationBatchClient.ts — this module must stay free of
// `new Worker(new URL(...))` because FabricationBatch.worker.ts imports it,
// and a self-referential worker URL deadlocks Vite's worker bundling.
// =============================================================================

import { generateStructure, resolveMountingConfig } from './MountingStructureEngine';
import { buildFabricationDrawingSetHtmlForAll, type FabDrawingMeta, type FabDrawingSubject } from './FabricationDrawingSet';
import { exportFabricationDrawingSetDxfForAll } from './FabricationDrawingSetDxf';
import type { DesignSubArray, ModuleSpec } from '../store/types';

export interface FabricationBatchItem {
  subArray: DesignSubArray;
  moduleSpec: ModuleSpec;
  roof?: unknown;
  baseElevationM: number;
  siteLat?: number;
  siteLng?: number;
  pxPerMeter: number;
}

export interface FabricationBatchInput {
  items: FabricationBatchItem[];
  meta: FabDrawingMeta;
  format: 'pdf' | 'cad';
}

export interface FabricationBatchOutput {
  ok: boolean;
  result?: string;
  error?: string;
}

/** Pure batch build — shared by the worker and the synchronous fallback. */
export function buildFabricationBatch(input: FabricationBatchInput): string {
  const subjects: FabDrawingSubject[] = input.items.map(item => {
    const assembly = generateStructure({
      subArray: item.subArray,
      moduleSpec: item.moduleSpec,
      pxPerMeter: item.pxPerMeter,
      baseElevationM: item.baseElevationM,
      siteLat: item.siteLat,
      siteLng: item.siteLng,
      roof: item.roof,
    });
    const config = resolveMountingConfig(item.subArray, { lat: item.siteLat, lng: item.siteLng }, item.roof);
    return { assembly, config, moduleSpec: item.moduleSpec, subArray: item.subArray };
  });
  return input.format === 'pdf'
    ? buildFabricationDrawingSetHtmlForAll(subjects, input.meta)
    : exportFabricationDrawingSetDxfForAll(subjects, input.meta);
}
