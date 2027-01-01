// =============================================================================
// Site Layout → DXF (General Arrangement drawing)
//
// Converts a design (roofs, setbacks, panel tables, obstructions, inverters)
// into a layered DXF general-arrangement drawing suitable for CAD / permit
// submission. All geometry is emitted in METRES (canvas px ÷ pxPerMeter) with
// the Y axis flipped (screen-down → CAD-up), plus a north arrow, scale note
// and title block.
// =============================================================================

import { DxfWriter } from './DxfWriter';
import { insetPolygon, insetPolygonPerEdge } from '../utils/geometry';

const LAYERS = {
  roof: { name: 'ROOF_OUTLINE', color: 7 },       // white/black
  setback: { name: 'SETBACK_LINE', color: 2 },    // yellow (dashed intent)
  panel: { name: 'PV_MODULES', color: 5 },        // blue
  obstruction: { name: 'OBSTRUCTIONS', color: 1 },// red
  inverter: { name: 'INVERTERS', color: 3 },      // green
  dim: { name: 'DIMENSIONS', color: 4 },          // cyan
  text: { name: 'TEXT_NOTES', color: 7 },
  title: { name: 'TITLE_BLOCK', color: 7 },
  north: { name: 'NORTH_ARROW', color: 6 },       // magenta
};

interface Pt { x: number; y: number; }

export interface LayoutDxfOptions {
  projectName?: string;
  /** Drawn units per canvas pixel; taken from store.pxPerMeter. */
  pxPerMeter: number;
  /** Optional total system size (kWp) for the title block. */
  systemKwp?: number;
  /** Resolve a module spec by id (typically `MODULE_DATABASE.find`). */
  getModuleSpec: (id: string) => { widthMm: number; lengthMm: number } | undefined;
}

export const PLAN_LAYERS = LAYERS;

/** Register every plan layer on a writer (shared by the drawing-set composer). */
export function registerPlanLayers(dxf: DxfWriter): void {
  for (const l of Object.values(LAYERS)) dxf.addLayer(l.name, l.color);
}

/**
 * Build the DXF text for a full site layout. Returns the DXF as a string; the
 * caller is responsible for triggering the browser download.
 */
export function exportLayoutDxf(store: any, opts: LayoutDxfOptions): string {
  const dxf = new DxfWriter();
  registerPlanLayers(dxf);
  drawPlanInto(dxf, store, opts, 0, 0);
  return dxf.toDxf();
}

/**
 * Draw the site plan into an existing writer at a metre-space offset (ox, oy).
 * Used both by the standalone plan export and the multi-view drawing set.
 */
export function drawPlanInto(dxf: DxfWriter, store: any, opts: LayoutDxfOptions, ox = 0, oy = 0): void {
  const px = opts.pxPerMeter || 25;

  // px → metres, flip Y (screen down → CAD up), then apply the sheet offset.
  const toM = (p: Pt): Pt => ({ x: p.x / px + ox, y: -p.y / px + oy });

  const roofs = store.roofs || [];
  const subArrays = store.subArrays || [];
  const obstructions = store.obstructions || [];
  const inverters = store.inverters || [];
  const getSpec = opts.getModuleSpec;

  // ── Roofs + setbacks ───────────────────────────────────────────────────────
  for (const roof of roofs) {
    if (!roof.vertices || roof.vertices.length < 3) continue;
    dxf.polyline(LAYERS.roof.name, roof.vertices.map(toM), true);

    // Setback / usable-area outline (mirrors the placement inset logic).
    const inset = computeSetbackPolygon(roof, px);
    if (inset && inset.length >= 3) dxf.polyline(LAYERS.setback.name, inset.map(toM), true);

    // Roof label at centroid.
    const c = centroid(roof.vertices);
    dxf.text(LAYERS.text.name, toM(c), 0.6, roof.name || 'ROOF', 'center');
  }

  // ── Panels (rotated rectangles per module) ──────────────────────────────────
  for (const sa of subArrays) {
    const spec = getSpec(sa.moduleSpecId);
    if (!spec) continue;
    let wM = spec.widthMm / 1000;
    let hM = spec.lengthMm / 1000;
    if (sa.orientation === 'landscape') [wM, hM] = [hM, wM];
    const rot = (sa.azimuth - 180) * Math.PI / 180;
    const cos = Math.cos(rot), sin = Math.sin(rot);

    for (const mod of sa.modules) {
      const cx = mod.x / px, cy = mod.y / px;
      const corners: Pt[] = [
        { x: -wM / 2, y: -hM / 2 }, { x: wM / 2, y: -hM / 2 },
        { x: wM / 2, y: hM / 2 }, { x: -wM / 2, y: hM / 2 },
      ].map(o => ({
        // rotate in metre-space then place; flip Y last for CAD.
        x: cx + (o.x * cos - o.y * sin),
        y: -(cy + (o.x * sin + o.y * cos)),
      }));
      dxf.polyline(LAYERS.panel.name, corners, true);
    }
  }

  // ── Obstructions ────────────────────────────────────────────────────────────
  for (const obs of obstructions) {
    if (obs.vertices && obs.vertices.length >= 3) {
      dxf.polyline(LAYERS.obstruction.name, obs.vertices.map(toM), true);
    } else if (obs.center && obs.radius) {
      dxf.circle(LAYERS.obstruction.name, toM(obs.center), obs.radius / px);
    }
  }

  // ── Inverters (marker + label) ──────────────────────────────────────────────
  for (const inv of inverters) {
    const p = toM({ x: inv.x, y: inv.y });
    const r = 0.4;
    dxf.circle(LAYERS.inverter.name, p, r);
    dxf.line(LAYERS.inverter.name, { x: p.x - r, y: p.y }, { x: p.x + r, y: p.y });
    dxf.line(LAYERS.inverter.name, { x: p.x, y: p.y - r }, { x: p.x, y: p.y + r });
    dxf.text(LAYERS.inverter.name, { x: p.x + r + 0.2, y: p.y }, 0.4, 'INV');
  }

  // ── Overall roof dimensions (bounding box W×H of each roof) ──────────────────
  for (const roof of roofs) {
    if (!roof.vertices || roof.vertices.length < 3) continue;
    const bb = bbox(roof.vertices);
    const bl = toM({ x: bb.minX, y: bb.maxY }); // bottom-left in CAD after flip
    const br = toM({ x: bb.maxX, y: bb.maxY });
    const tl = toM({ x: bb.minX, y: bb.minY });
    dxf.dimension(LAYERS.dim.name, bl, br, -1.0, 0.4); // width, below
    dxf.dimension(LAYERS.dim.name, bl, tl, -1.0, 0.4); // height, left
  }

  // ── North arrow + title block, placed below the drawing extents ─────────────
  drawNorthArrow(dxf, store, px, ox, oy);
  drawTitleBlock(dxf, store, opts, ox, oy);
}

/** Recreate the usable-area inset the placement engine uses. */
function computeSetbackPolygon(roof: any, px: number): Pt[] | null {
  try {
    if (roof.templateType === 'tilted_mount') {
      const pThick = roof.parapetThickness ?? 0.3;
      const pOut = roof.setbackOutside ?? 0.1;
      const pIn = roof.setbackInside ?? 0.1;
      return insetPolygon(roof.vertices, (pOut + pThick + pIn) * px);
    }
    if (roof.setbacks) {
      return insetPolygonPerEdge(roof.vertices, {
        n: roof.setbacks.n * px, e: roof.setbacks.e * px,
        s: roof.setbacks.s * px, w: roof.setbacks.w * px,
      });
    }
  } catch { /* degenerate polygon — skip setback */ }
  return null;
}

function drawNorthArrow(dxf: DxfWriter, store: any, px: number, ox = 0, oy = 0) {
  const roofs = store.roofs || [];
  const all = roofs.flatMap((r: any) => r.vertices || []);
  if (all.length === 0) return;
  const bb = bbox(all);
  // Place above the top of the drawing (CAD-up = -y in screen space).
  const x = bb.minX / px + ox;
  const yTopCad = -bb.minY / px + 3 + oy;
  const tip = { x, y: yTopCad + 1.5 };
  const left = { x: x - 0.6, y: yTopCad };
  const right = { x: x + 0.6, y: yTopCad };
  dxf.line(LAYERS.north.name, tip, left);
  dxf.line(LAYERS.north.name, tip, right);
  dxf.line(LAYERS.north.name, left, right);
  dxf.text(LAYERS.north.name, { x, y: yTopCad + 1.9 }, 0.6, 'N', 'center');
}

function drawTitleBlock(dxf: DxfWriter, store: any, opts: LayoutDxfOptions, ox = 0, oy = 0) {
  const roofs = store.roofs || [];
  const all = roofs.flatMap((r: any) => r.vertices || []);
  const px = opts.pxPerMeter || 25;
  const bb = all.length ? bbox(all) : { minX: 0, maxX: 2500, minY: 0, maxY: 2500 };
  const x0 = bb.minX / px + ox;
  const yBaseCad = -bb.maxY / px - 6 + oy; // below the drawing
  const w = Math.max(12, (bb.maxX - bb.minX) / px);
  const h = 4;

  // Frame + three divider rows.
  dxf.polyline(LAYERS.title.name, [
    { x: x0, y: yBaseCad }, { x: x0 + w, y: yBaseCad },
    { x: x0 + w, y: yBaseCad + h }, { x: x0, y: yBaseCad + h },
  ], true);
  for (let i = 1; i < 4; i++) {
    dxf.line(LAYERS.title.name, { x: x0, y: yBaseCad + i }, { x: x0 + w, y: yBaseCad + i });
  }

  const lines = [
    `PROJECT: ${opts.projectName || store.projectConfig?.name || 'Solar PV Installation'}`,
    `SYSTEM: ${opts.systemKwp ? opts.systemKwp.toFixed(2) + ' kWp' : '—'}   MODULES: ${store.subArrays?.reduce((s: number, sa: any) => s + (sa.modules?.length || 0), 0) || 0}`,
    `DRAWING: GENERAL ARRANGEMENT — PV LAYOUT PLAN`,
    `DATE: ${new Date().toISOString().slice(0, 10)}   UNITS: METRES   SCALE: NTS`,
  ];
  lines.forEach((t, i) => {
    dxf.text(LAYERS.title.name, { x: x0 + 0.2, y: yBaseCad + h - 0.75 - i }, 0.35, t, 'left');
  });
}

function centroid(pts: Pt[]): Pt {
  const s = pts.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
  return { x: s.x / pts.length, y: s.y / pts.length };
}

function bbox(pts: Pt[]) {
  return pts.reduce((b, p) => ({
    minX: Math.min(b.minX, p.x), minY: Math.min(b.minY, p.y),
    maxX: Math.max(b.maxX, p.x), maxY: Math.max(b.maxY, p.y),
  }), { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
}
