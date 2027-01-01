import { describe, expect, it } from 'vitest';
import { autoTableGapPx, runPlacement } from '../PlacementEngine';
import { MODULE_DATABASE } from '../../store/designStore';

const PX = 20;
const spec = MODULE_DATABASE[0];
const w = (spec.widthMm / 1000) * PX;
const h = (spec.lengthMm / 1000) * PX;
const fill = (widthPx: number, heightPx: number, rowSpacingPx = 0) => runPlacement({
  roofPolygon: [{ x: 0, y: 0 }, { x: widthPx, y: 0 }, { x: widthPx, y: heightPx }, { x: 0, y: heightPx }],
  obstructions: [], moduleWidthPx: w, moduleHeightPx: h, orientation: 'portrait', tiltDeg: 0, azimuthDeg: 180,
  rowSpacingPx, colSpacingPx: 0.4, vSpacingPx: 0.4, tableRows: 2, tableCols: 3, tableSpacingPx: 10, obstructionBufferPx: 2,
});

describe('filling a roof', () => {
  it('uses the outer row and column, which touch the setback line', () => {
    expect(fill(3 * (w + 0.4) + 1, 2 * (h + 0.4) + 1).count).toBe(6);
  });

  it('never puts a panel over the setback line', () => {
    for (const m of fill(330, 250).modules) {
      expect(m.x - w / 2).toBeGreaterThanOrEqual(-0.01);
      expect(m.y - h / 2).toBeGreaterThanOrEqual(-0.01);
      expect(m.x + w / 2).toBeLessThanOrEqual(330.01);
      expect(m.y + h / 2).toBeLessThanOrEqual(250.01);
    }
  });

  it('needs no shade gap between flat panels, and more for steeper and deeper tables', () => {
    const gap = (rows: number, tilt: number) => autoTableGapPx(spec, 'portrait', rows, tilt, 28.6, PX);
    expect(gap(2, 0)).toBeCloseTo(0);
    expect(gap(2, 20)).toBeGreaterThan(gap(2, 10));
    expect(gap(2, 10)).toBeCloseTo(2 * gap(1, 10));
  });
});
