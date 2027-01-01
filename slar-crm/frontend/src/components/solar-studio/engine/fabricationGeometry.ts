// =============================================================================
// fabricationGeometry — shared, renderer-agnostic geometry for the fab set
//
// Both the SVG document (FabricationDrawingSet) and the DXF twin
// (FabricationDrawingSetDxf) draw the same plan grid, elevation bent and
// module/purlin arrangement. Keeping the maths here means a change to a
// dimension is made once and both outputs stay identical.
// =============================================================================

import type { MountingConfig, ModuleSpec, DesignSubArray, MountingStructureType } from '../store/types';

export const STRUCT_ABBR: Record<MountingStructureType, string> = {
  flush_roof: 'FR', elevated_roof: 'ER', ballasted_roof: 'BR',
  fixed_tilt_single: 'GM1', fixed_tilt_double: 'GM2', east_west: 'EW', sat_single_axis: 'SAT',
};

export const STRUCT_NAME: Record<MountingStructureType, string> = {
  flush_roof: 'FLUSH ROOF-MOUNT MMS',
  elevated_roof: 'ELEVATED (TILTED) ROOF-MOUNT MMS',
  ballasted_roof: 'BALLASTED FLAT-ROOF MMS',
  fixed_tilt_single: 'GROUND MOUNT — SINGLE ROW FIXED TILT MMS',
  fixed_tilt_double: 'GROUND MOUNT — DOUBLE ROW FIXED TILT MMS',
  east_west: 'EAST-WEST (BUTTERFLY) GROUND MMS',
  sat_single_axis: 'SINGLE-AXIS TRACKER MMS',
};

export const ROOF_TYPES: MountingStructureType[] = ['flush_roof', 'elevated_roof', 'ballasted_roof'];

/** Module footprint + table grid derived from the placed modules (mm). */
export interface PlanGrid {
  mw: number; mh: number; gap: number;
  cols: number; rows: number;
  totalW: number; totalH: number;
  present: Set<string>;
  inactive: Set<string>;
}

export function planGrid(subArray: DesignSubArray, moduleSpec: ModuleSpec, gap = 20): PlanGrid {
  const portrait = subArray.orientation !== 'landscape';
  const mw = portrait ? moduleSpec.widthMm : moduleSpec.lengthMm;
  const mh = portrait ? moduleSpec.lengthMm : moduleSpec.widthMm;
  const cols = maxIdx(subArray.modules.map(m => m.col)) + 1;
  const rows = maxIdx(subArray.modules.map(m => m.row)) + 1;
  return {
    mw, mh, gap, cols, rows,
    totalW: cols * mw + (cols - 1) * gap,
    totalH: rows * mh + (rows - 1) * gap,
    present: new Set(subArray.modules.map(m => `${m.row}:${m.col}`)),
    inactive: new Set(subArray.modules.filter(m => m.active === false).map(m => `${m.row}:${m.col}`)),
  };
}

/** Representative bent cross-section geometry for the elevation view (mm). */
export interface Bent {
  tiltRad: number; depthMm: number; runMm: number; riseMm: number;
  clearMm: number; embedMm: number; isRoof: boolean;
}

export function elevationBent(config: MountingConfig, rows: number, moduleHmm: number): Bent {
  const tiltRad = config.tilt * Math.PI / 180;
  // Front-to-back table depth along the slope: prefer the engine's measured
  // table height, else the row count × module length (+ inter-module gap).
  const depthM = config.tableHeightM || Math.max(moduleHmm / 1000, rows * (moduleHmm / 1000 + 0.02));
  const depthMm = depthM * 1000;
  const isRoof = ROOF_TYPES.includes(config.structureType);
  return {
    tiltRad, depthMm,
    runMm: depthMm * Math.cos(tiltRad),
    riseMm: depthMm * Math.sin(tiltRad),
    clearMm: config.groundClearanceM * 1000,
    embedMm: isRoof ? 0 : Math.max(0.6, config.foundationDepthM || 1.2) * 1000,
    isRoof,
  };
}

/** Number of purlin lines drawn per table for a structure type. */
export function purlinCount(structureType: MountingStructureType): number {
  return structureType === 'flush_roof' ? 2 : 3;
}

export function maxIdx(a: number[]): number { return a.length ? Math.max(...a) : 0; }
export function labelize(s: string | undefined): string { return String(s ?? '').replace(/_/g, ' '); }
export function roundTo(n: number, dp = 2): number { const f = 10 ** dp; return Math.round(n * f) / f; }
