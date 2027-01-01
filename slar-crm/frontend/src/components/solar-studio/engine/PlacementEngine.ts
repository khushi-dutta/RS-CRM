// =============================================================================
// Panel Placement Engine — Fill Face, Add Table, Sub-Array Zone
// =============================================================================

import type { Point2D, DesignModule, DesignObstruction, DesignRoof, DesignSubArray, ModuleSpec, Orientation } from '../store/types';
import { uid, rectFullyInPolygon, rectOverlapsPolygon, bufferPolygon, rotatePoint, boundingBox, insetPolygon, insetPolygonPerEdge, obstructionToPolygon } from '../utils/geometry';
import { shadowFreeRowSpacing } from '../utils/geometry';
import RBush from 'rbush';

export interface PlacementInput {
  roofPolygon: Point2D[];          // in px coordinates
  obstructions: Point2D[][];       // obstruction polygons in px
  moduleWidthPx: number;
  moduleHeightPx: number;
  orientation: Orientation;
  tiltDeg: number;
  azimuthDeg: number;
  rowSpacingPx: number;
  colSpacingPx: number;            // gap between modules in same row
  vSpacingPx?: number;             // gap between module rows inside a table (defaults to colSpacingPx)
  tableRows: number;
  tableCols: number;
  tableSpacingPx: number;          // gap between tables
  obstructionBufferPx: number;
}

export interface PlacementResult {
  modules: DesignModule[];
  count: number;
}

const DEG = Math.PI / 180;
const EDGE_TOLERANCE_PX = 0.01;

export function runPlacement(input: PlacementInput): PlacementResult {
  const {
    roofPolygon,
    obstructions,
    azimuthDeg,
    obstructionBufferPx,
  } = input;

  let { moduleWidthPx, moduleHeightPx } = input;

  // Swap for landscape
  if (input.orientation === 'landscape') {
    [moduleWidthPx, moduleHeightPx] = [moduleHeightPx, moduleWidthPx];
  }

  if (roofPolygon.length < 3) return { modules: [], count: 0 };

  // Step 1: Buffer obstructions outward by obstructionBufferPx
  const bufferedObs = obstructions.map(obs => bufferPolygon(obs, obstructionBufferPx));

  // Step 2: Rotate coordinate system to align with azimuth
  const rotAngle = -(azimuthDeg - 180) * DEG;
  const rotatedPoly = roofPolygon.map(p => rotatePoint(p, rotAngle));
  const rotatedObs = bufferedObs.map(obs => obs.map(p => rotatePoint(p, rotAngle)));

  // Step 3: Spatial index for obstructions (RBush)
  const tree = new RBush();
  const obsItems = rotatedObs.map((obs, i) => {
    const box = boundingBox(obs);
    return { minX: box.minX, minY: box.minY, maxX: box.maxX, maxY: box.maxY, index: i };
  });
  tree.load(obsItems);

  // Step 4: Bounding box of roof
  const bb = boundingBox(rotatedPoly);

  // Step 5: Row spacing
  const rowSpacing = input.rowSpacingPx;
  const colSpacing = moduleWidthPx + input.colSpacingPx;
  const vGap = input.vSpacingPx ?? input.colSpacingPx;

  // Step 6: Table dimensions
  const tableW = input.tableCols * colSpacing;
  const tableH = input.tableRows * (moduleHeightPx + vGap);

  // Step 7: Grid fill with tables
  const modules: DesignModule[] = [];
  const hw = moduleWidthPx / 2;
  const hh = moduleHeightPx / 2;

  let tableRow = 0;
  for (let ty = bb.minY + hh; ty + tableH <= bb.maxY + hh; ty += tableH + input.tableSpacingPx + rowSpacing) {
    let tableCol = 0;
    for (let tx = bb.minX + hw; tx + tableW <= bb.maxX + hw; tx += tableW + input.tableSpacingPx) {
      // Place individual modules within this table
      for (let r = 0; r < input.tableRows; r++) {
        for (let c = 0; c < input.tableCols; c++) {
          const cx = tx + c * colSpacing;
          const cy = ty + r * (moduleHeightPx + vGap);

          // Check module fits inside roof (in rotated frame)
          // The outer rows and columns lie exactly on the setback line, which still counts as inside
          if (!rectFullyInPolygon(cx, cy, hw - EDGE_TOLERANCE_PX, hh - EDGE_TOLERANCE_PX, rotatedPoly)) continue;

          // Spatial search for nearby obstructions
          const searchBox = {
            minX: cx - hw,
            minY: cy - hh,
            maxX: cx + hw,
            maxY: cy + hh
          };
          
          const nearbyObs = tree.search(searchBox);
          
          // Precise polygon overlap check only for nearby obstructions
          const blocked = nearbyObs.some((item: any) => 
            rectOverlapsPolygon(cx, cy, hw, hh, rotatedObs[item.index])
          );
          
          if (blocked) continue;

          // Rotate back to original frame
          const orig = rotatePoint({ x: cx, y: cy }, -rotAngle);

          modules.push({
            id: uid(),
            subArrayId: '', // set by caller
            x: orig.x,
            y: orig.y,
            row: tableRow * input.tableRows + r,
            col: tableCol * input.tableCols + c,
          });
        }
      }
      tableCol++;
    }
    tableRow++;
  }

  return { modules, count: modules.length };
}

/**
 * Clear gap between two rows of tables, in pixels, so that one row does not shade the next.
 * `shadowFreeRowSpacing` measures from front edge to front edge, so the panel's own depth is taken off;
 * a table of several rows is deeper, and its shadow longer, by the same factor.
 */
export function autoTableGapPx(
  spec: ModuleSpec, orientation: Orientation, tableRows: number, tiltDeg: number, latDeg: number, pxPerMeter: number,
): number {
  const slopeM = (orientation === 'landscape' ? spec.widthMm : spec.lengthMm) / 1000;
  const shadowM = shadowFreeRowSpacing(slopeM, tiltDeg, latDeg) - slopeM * Math.cos(tiltDeg * DEG);
  return Math.max(0, shadowM) * tableRows * pxPerMeter;
}

/** Compute auto row spacing in pixels */
export function autoRowSpacingPx(moduleLengthM: number, tiltDeg: number, latDeg: number, pxPerMeter: number): number {
  const spacingM = shadowFreeRowSpacing(moduleLengthM, tiltDeg, latDeg);
  return spacingM * pxPerMeter;
}

/**
 * Re-run placement for an existing subarray using its current settings
 * (orientation, spacings, table config, tilt, azimuth). Applies the same
 * setback/obstruction rules as the Fill Face flow so the re-packed layout
 * always respects the roof geometry. Returns the new module list, or null
 * when the subarray has no valid roof polygon to fill into.
 */
export function relayoutSubArrayModules(
  sa: DesignSubArray,
  roof: DesignRoof | undefined,
  obstructions: DesignObstruction[],
  spec: ModuleSpec,
  pxPerMeter: number,
  latitudeDeg: number,
): DesignModule[] | null {
  if (!roof || !roof.vertices || roof.vertices.length < 3) return null;

  let insetRoof: Point2D[];
  if (roof.templateType === 'tilted_mount') {
    const pThick = roof.parapetThickness ?? 0.3;
    const pOut = roof.setbackOutside ?? 0.1;
    const pIn = roof.setbackInside ?? 0.1;
    insetRoof = insetPolygon(roof.vertices, (pOut + pThick + pIn) * pxPerMeter);
  } else {
    insetRoof = insetPolygonPerEdge(roof.vertices, {
      n: roof.setbacks.n * pxPerMeter,
      e: roof.setbacks.e * pxPerMeter,
      s: roof.setbacks.s * pxPerMeter,
      w: roof.setbacks.w * pxPerMeter,
    });
  }

  const obsPolygons: Point2D[][] = [];
  for (const o of obstructions.filter(o => o.roofId === roof.id)) {
    if (o.vertices && o.vertices.length >= 3) {
      obsPolygons.push(o.vertices);
    } else if (o.center && o.radius) {
      obsPolygons.push(obstructionToPolygon(o.center, o.radius + 5));
    } else if (o.center) {
      obsPolygons.push(obstructionToPolygon(o.center, 20));
    }
  }

  const rowSpacingPx = sa.rowSpacingMode === 'manual'
    ? sa.rowSpacing * pxPerMeter
    : autoTableGapPx(spec, sa.orientation, sa.tableRows, sa.tilt, latitudeDeg, pxPerMeter);

  const result = runPlacement({
    roofPolygon: insetRoof,
    obstructions: obsPolygons,
    moduleWidthPx: spec.widthMm / 1000 * pxPerMeter,
    moduleHeightPx: spec.lengthMm / 1000 * pxPerMeter,
    orientation: sa.orientation,
    tiltDeg: sa.tilt,
    azimuthDeg: sa.azimuth,
    rowSpacingPx,
    colSpacingPx: (sa.hSpacing ?? 0.02) * pxPerMeter,
    vSpacingPx: (sa.vSpacing ?? 0.02) * pxPerMeter,
    tableRows: sa.tableRows,
    tableCols: sa.tableCols,
    tableSpacingPx: (sa.tableSpacing ?? 0.5) * pxPerMeter,
    obstructionBufferPx: 0.1 * pxPerMeter,
  });

  return result.modules.map(m => ({ ...m, subArrayId: sa.id }));
}
