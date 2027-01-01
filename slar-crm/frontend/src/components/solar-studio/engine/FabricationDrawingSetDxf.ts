// =============================================================================
// FabricationDrawingSetDxf — the DXF twin of the fabrication drawing set
//
// Emits the same fabrication package as `FabricationDrawingSet` (GA, connection
// details, module/purlin arrangement, BOM and one dimensioned sheet per part)
// but as an AutoCAD R12 (AC1009) DXF drawn in millimetres, tiled down model
// space with colour-coded, editable layers. It is produced by the same engine
// geometry (`deriveFabricationParts`, `sectionOutline`) so the CAD twin and the
// PDF stay consistent.
//
// The output round-trips through the app's own CAD editor: `DxfReader.parseDxf`
// reads every entity type used here (LINE, LWPOLYLINE/POLYLINE, CIRCLE, TEXT)
// and `CadDxfSerialize` writes it back — so the set is fully editable in-app.
// =============================================================================

import { DxfWriter } from './DxfWriter';
import { sectionOutline } from './SvgDraw';
import { deriveFabricationParts, type FabricationPart } from './fabricationParts';
import { STRUCT_NAME, STRUCT_ABBR, planGrid, elevationBent, purlinCount, labelize } from './fabricationGeometry';
import type { FabDrawingMeta, FabDrawingSubject } from './FabricationDrawingSet';
import type { StructuralAssembly, MountingConfig, ModuleSpec, DesignSubArray } from '../store/types';

// AutoCAD Color Index layers the in-app editor renders and lists.
const LAYERS: Array<[string, number]> = [
  ['FAB_FRAME', 8],   // grey sheet frames / title strips
  ['FAB_TITLE', 7],   // titles + title-block text
  ['FAB_PLAN', 5],    // GA plan (blue)
  ['FAB_ELEV', 4],    // GA elevation (cyan)
  ['FAB_CONN', 2],    // connection details (yellow)
  ['FAB_PART', 7],    // part outlines (white/black)
  ['FAB_SECTION', 3], // cross-section (green)
  ['FAB_HOLE', 1],    // holes / slots (red)
  ['FAB_DIM', 6],     // dimensions (magenta)
  ['FAB_BOM', 7],     // BOM text
];

const SHEET_GAP = 1500; // mm between stacked sheets

/** Pen: draws in a sheet-local frame (y grows downward) and flips to DXF Y-up. */
class Pen {
  ox = 0;
  oy = 0;
  private dxf: DxfWriter;
  constructor(dxf: DxfWriter) { this.dxf = dxf; }
  private at(x: number, y: number) { return { x: this.ox + x, y: this.oy - y }; }
  L(layer: string, x1: number, y1: number, x2: number, y2: number) { this.dxf.line(layer, this.at(x1, y1), this.at(x2, y2)); return this; }
  rect(layer: string, x: number, y: number, w: number, h: number) { this.dxf.polyline(layer, [this.at(x, y), this.at(x + w, y), this.at(x + w, y + h), this.at(x, y + h)], true); return this; }
  poly(layer: string, pts: Array<[number, number]>, closed: boolean) { this.dxf.polyline(layer, pts.map(([x, y]) => this.at(x, y)), closed); return this; }
  circle(layer: string, cx: number, cy: number, r: number) { this.dxf.circle(layer, this.at(cx, cy), r); return this; }
  text(layer: string, x: number, y: number, h: number, s: string, align: 'left' | 'center' | 'right' = 'left') { this.dxf.text(layer, this.at(x, y), h, s, align); return this; }

  dimH(x1: number, x2: number, y: number, label: string, h: number) {
    const t = h * 0.5;
    this.L('FAB_DIM', x1, y, x2, y).L('FAB_DIM', x1, y - t, x1, y + t).L('FAB_DIM', x2, y - t, x2, y + t);
    this.text('FAB_DIM', (x1 + x2) / 2, y - h * 1.15, h, label, 'center');
  }
  dimV(y1: number, y2: number, x: number, label: string, h: number) {
    const t = h * 0.5;
    this.L('FAB_DIM', x, y1, x, y2).L('FAB_DIM', x - t, y1, x + t, y1).L('FAB_DIM', x - t, y2, x + t, y2);
    this.text('FAB_DIM', x - h * 0.7, (y1 + y2) / 2 + h * 0.4, h, label, 'right');
  }
  /** Hole (circle + centre mark) or slot (obround rectangle) at a station. */
  hole(cx: number, cy: number, dia: number, slotLen: number) {
    const r = Math.max(dia / 2, 6);
    if (slotLen > dia) {
      this.rect('FAB_HOLE', cx - slotLen / 2, cy - r, slotLen, r * 2);
    } else {
      this.circle('FAB_HOLE', cx, cy, r);
      this.L('FAB_HOLE', cx - r * 1.6, cy, cx + r * 1.6, cy).L('FAB_HOLE', cx, cy - r * 1.6, cx, cy + r * 1.6);
    }
  }
  frame(w: number, h: number, title: string, sub: string) {
    this.rect('FAB_FRAME', 0, 0, w, h);
    const strip = Math.max(70, h * 0.05);
    this.L('FAB_FRAME', 0, strip, w, strip);
    this.text('FAB_TITLE', 40, strip * 0.72, strip * 0.55, title, 'left');
    this.text('FAB_TITLE', w - 40, strip * 0.72, strip * 0.42, sub, 'right');
  }
}

interface Ctx {
  assembly: StructuralAssembly;
  config: MountingConfig;
  moduleSpec: ModuleSpec;
  subArray: DesignSubArray;
  systemKwp: number;
  drgNo: string;
  parts: FabricationPart[];
}

function makeCtx(subject: FabDrawingSubject, meta: FabDrawingMeta): Ctx {
  const { assembly, config, moduleSpec, subArray } = subject;
  const systemKwp = meta.systemKwp ?? Math.round((subArray.modules.length * moduleSpec.wattage) / 10) / 100;
  return {
    assembly, config, moduleSpec, subArray, systemKwp,
    drgNo: `SS-MMS-${STRUCT_ABBR[config.structureType]}-${Math.round(systemKwp)}KWP`,
    parts: deriveFabricationParts(assembly, config, moduleSpec, subArray),
  };
}

/** Draw a full drawing set into `dxf` with its top-left at (originX, originY). */
function drawSet(dxf: DxfWriter, ctx: Ctx, originX: number, originY: number): void {
  const pen = new Pen(dxf);
  let cursorY = originY;
  const sheets = 4 + ctx.parts.length;
  let n = 0;
  const place = (w: number, h: number, title: string, draw: () => void) => {
    n += 1;
    pen.ox = originX;
    pen.oy = cursorY;
    pen.frame(w, h, `${title}`, `${STRUCT_NAME[ctx.config.structureType]}  ·  ${ctx.drgNo}  ·  SHEET ${n} OF ${sheets}`);
    draw();
    cursorY -= h + SHEET_GAP;
  };

  drawGeneralArrangement(pen, ctx, place);
  drawConnections(pen, ctx, place);
  drawArrangement(pen, ctx, place);
  drawBOM(pen, ctx, place);
  for (const part of ctx.parts) drawPart(pen, part, place);
}

type Place = (w: number, h: number, title: string, draw: () => void) => void;

// ── GA: plan + elevation ─────────────────────────────────────────────────────

function drawGeneralArrangement(pen: Pen, ctx: Ctx, place: Place) {
  const { mw, mh, gap, cols, rows, totalW: planW, totalH: planH, present } = planGrid(ctx.subArray, ctx.moduleSpec);
  const { runMm, riseMm, clearMm, embedMm, isRoof } = elevationBent(ctx.config, rows, mh);

  const margin = 500;
  const strip = 260;
  const elevX = margin + planW + 1200;
  const elevH = clearMm + riseMm + embedMm + 900;
  const w = elevX + runMm + margin + 900;
  const h = strip + Math.max(planH, elevH) + 1200;
  const txt = Math.max(90, w / 60);

  place(w, h, 'GENERAL ARRANGEMENT', () => {
    const topPlan = strip + 500;
    // PLAN — module grid.
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!present.has(`${r}:${c}`)) continue;
      const x = margin + c * (mw + gap), y = topPlan + r * (mh + gap);
      pen.rect('FAB_PLAN', x, y, mw, mh);
      pen.L('FAB_PLAN', x, y, x + mw, y + mh);
    }
    pen.text('FAB_TITLE', margin, topPlan - 160, txt, 'PLAN VIEW', 'left');
    pen.dimH(margin, margin + planW, topPlan + planH + 350, `${planW} (${cols}x${mw})`, txt);
    pen.dimV(topPlan, topPlan + planH, margin - 350, `${planH}`, txt);

    // ELEVATION — bent cross-section.
    const groundY = topPlan + clearMm + riseMm + Math.max(clearMm, 400);
    pen.text('FAB_TITLE', elevX, topPlan - 160, txt, 'ELEVATION A-A', 'left');
    pen.L('FAB_ELEV', elevX - 300, groundY, elevX + runMm + 400, groundY);
    const frontTopY = groundY - clearMm, backTopY = groundY - clearMm - riseMm;
    pen.L('FAB_ELEV', elevX, frontTopY, elevX, isRoof ? groundY : groundY + embedMm);
    pen.L('FAB_ELEV', elevX + runMm, backTopY, elevX + runMm, isRoof ? groundY : groundY + embedMm);
    pen.L('FAB_ELEV', elevX, frontTopY, elevX + runMm, backTopY);
    pen.L('FAB_ELEV', elevX, frontTopY - 45, elevX + runMm, backTopY - 45);
    pen.text('FAB_ELEV', elevX + Math.min(runMm, 900) + 60, frontTopY - 40, txt, `TILT ${ctx.config.tilt}deg`, 'left');
    pen.dimV(frontTopY, groundY, elevX - 400, `GC ${Math.round(clearMm)}`, txt);
    pen.dimH(elevX, elevX + runMm, groundY + (isRoof ? 350 : embedMm + 350), `${Math.round(runMm)}`, txt);
    if (!isRoof) pen.dimV(groundY, groundY + embedMm, elevX + runMm + 450, `EMBED ${Math.round(embedMm)}`, txt);

    // GA note line.
    pen.text('FAB_TITLE', margin, h - 250,
      Math.max(80, w / 70),
      `${STRUCT_NAME[ctx.config.structureType]} · tilt ${ctx.config.tilt}deg · azimuth ${ctx.config.azimuth}deg · GC ${ctx.config.groundClearanceM}m · leg ${ctx.config.legSpacingM}m · ${labelize(ctx.config.foundationType)} · wind Z-${ctx.config.windZone}`,
      'left');
  });
}

// ── Connection details ───────────────────────────────────────────────────────

function drawConnections(pen: Pen, ctx: Ctx, place: Place) {
  const groups = ctx.assembly.structuralReport?.connections?.boltGroups || [];
  const bp = ctx.assembly.structuralReport?.connections?.basePlate;
  const g = (c: string) => groups.find(x => x.connection === c);
  const rc = g('rafter_to_column'), pr = g('purlin_to_rafter'), base = g('base_plate');
  const w = 8000, h = 4200, txt = 130;

  place(w, h, 'CONNECTION DETAILS', () => {
    const box = (x: number, title: string, top: string, bottom: string, spec: string) => {
      pen.text('FAB_TITLE', x, 520, txt, title, 'left');
      pen.rect('FAB_CONN', x, 700, 1500, 260);
      pen.text('FAB_CONN', x + 750, 620, txt * 0.8, top, 'center');
      pen.rect('FAB_CONN', x, 1200, 1500, 320);
      pen.text('FAB_CONN', x + 750, 1720, txt * 0.8, bottom, 'center');
      pen.hole(x + 500, 1080, 140, 0);
      pen.hole(x + 1000, 1080, 140, 0);
      pen.text('FAB_CONN', x + 750, 1980, txt * 0.85, spec, 'center');
    };
    box(500, 'DETAIL A · PURLIN-RAFTER', 'PURLIN', 'RAFTER', pr ? `${pr.boltsPerConnection}x M${pr.diameterMm} Gr.${pr.grade}` : '2x M12');
    box(3000, 'DETAIL B · RAFTER-COLUMN', 'RAFTER', 'COLUMN', rc ? `${rc.boltsPerConnection}x M${rc.diameterMm} Gr.${rc.grade}` : '2x M12');
    box(5500, 'DETAIL C · BASE PLATE', bp ? `PLATE ${bp.widthMm}x${bp.lengthMm}x${bp.thicknessMm}` : 'PLATE', 'ANCHOR', base ? `${base.boltsPerConnection}x M${base.diameterMm}` : (bp ? `${bp.anchorBolts}x M${bp.anchorDiameterMm}` : '4x M16'));

    // Schedule text.
    let y = 2600;
    pen.text('FAB_TITLE', 500, y, txt, 'CONNECTION SCHEDULE (IS 800):', 'left');
    y += 260;
    for (const b of groups) {
      pen.text('FAB_CONN', 500, y, txt * 0.85, `${labelize(b.connection)} — ${b.boltsPerConnection}x M${b.diameterMm} Gr.${b.grade} · interaction ${Math.round(b.interaction * 100)}% · ${b.status}`, 'left');
      y += 240;
    }
  });
}

// ── Module / purlin arrangement ──────────────────────────────────────────────

function drawArrangement(pen: Pen, ctx: Ctx, place: Place) {
  const grid = planGrid(ctx.subArray, ctx.moduleSpec);
  const { mw, mh, gap } = grid;
  const cols = Math.min(6, grid.cols);
  const totalW = cols * mw + (cols - 1) * gap;
  const nPurlins = purlinCount(ctx.config.structureType);
  const margin = 600, strip = 260, txt = Math.max(90, totalW / 40);
  const w = totalW + margin * 2 + 900;
  const h = strip + mh + 1400;

  place(w, h, 'MODULE & PURLIN ARRANGEMENT', () => {
    const top = strip + 500;
    for (let c = 0; c < cols; c++) {
      const x = margin + c * (mw + gap);
      pen.rect('FAB_PLAN', x, top, mw, mh);
      if (c > 0) pen.dimH(margin + (c - 1) * (mw + gap), margin + c * (mw + gap), top - 320, `${mw + gap}`, txt);
    }
    for (let i = 0; i < nPurlins; i++) {
      const y = top + (mh * (i + 1)) / (nPurlins + 1);
      pen.L('FAB_ELEV', margin - 250, y, margin + totalW + 250, y);
      pen.text('FAB_ELEV', margin + totalW + 300, y, txt, `PURLIN ${i + 1}`, 'left');
    }
    pen.dimV(top, top + mh, margin - 350, `MODULE ${mh}`, txt);
    pen.text('FAB_TITLE', margin, top + mh + 500, txt, `MODULE PITCH ${mw + gap} mm · 188.75 mm PURLIN OVERLAP AT SPLICES`, 'left');
  });
}

// ── BOM ──────────────────────────────────────────────────────────────────────

function drawBOM(pen: Pen, ctx: Ctx, place: Place) {
  const bom = ctx.assembly.bom || [];
  const txt = 120, rowH = 300;
  const w = 12000, h = 900 + (bom.length + 2) * rowH;
  const cols = [400, 1800, 6600, 8200, 9200, 10600];

  place(w, h, 'BILL OF MATERIAL', () => {
    let y = 700;
    const header = ['#', 'CATEGORY', 'DESCRIPTION', 'QTY', 'UNIT', 'WEIGHT kg'];
    header.forEach((hd, i) => pen.text('FAB_BOM', cols[i], y, txt, hd, 'left'));
    pen.L('FAB_FRAME', 300, y + 120, w - 300, y + 120);
    y += rowH;
    bom.forEach((b, i) => {
      const cells = [`${i + 1}`, labelize(b.category), clip(b.description, 60), `${round(b.quantity)}`, `${b.unit}`, b.totalWeightKg != null ? `${round(b.totalWeightKg)}` : '-'];
      cells.forEach((cv, ci) => pen.text('FAB_BOM', cols[ci], y, txt, cv, 'left'));
      y += rowH;
    });
  });
}

// ── Part fabrication sheet ───────────────────────────────────────────────────

function drawPart(pen: Pen, part: FabricationPart, place: Place) {
  const o = sectionOutline(part.profile);
  const L = part.lengthMm;
  const barH = Math.max(L / 22, 120);
  const secW = Math.max(o.widthMm, o.heightMm);
  const margin = 500, strip = 300;
  const secX = margin;
  const elevX = margin + secW + 1400;
  const txt = Math.max(90, L / 55);
  const dimBand = Math.max(barH * 1.4, L / 14);
  const w = elevX + L + margin + 400;
  const h = strip + Math.max(o.heightMm, barH + dimBand * 2) + dimBand * 2 + 1400;

  place(w, h, `PART ${part.partNo} · ${part.name.toUpperCase()}`, () => {
    const top = strip + dimBand + 300;
    // SECTION
    pen.text('FAB_TITLE', secX, top - 220, txt, `SECTION · ${part.profileLabel}`, 'left');
    for (const p of o.paths) pen.poly('FAB_SECTION', p.points.map(pt => [secX + pt[0], top + pt[1]] as [number, number]), p.closed);
    for (const c of o.circles) pen.circle('FAB_SECTION', secX + c[0], top + c[1], c[2]);
    pen.dimH(secX, secX + o.widthMm, top + o.heightMm + 350, `${o.widthMm}`, txt * 0.8);
    pen.dimV(top, top + o.heightMm, secX - 300, `${o.heightMm}`, txt * 0.8);

    // ELEVATION with holes
    const barTop = top, mid = barTop + barH / 2;
    pen.text('FAB_TITLE', elevX, top - 220, txt, 'DEVELOPED LENGTH', 'left');
    pen.rect('FAB_PART', elevX, barTop, L, barH);
    pen.L('FAB_PART', elevX, mid, elevX + L, mid);
    for (const hh of part.holes) pen.hole(elevX + hh.atMm, mid, hh.diaMm, hh.kind === 'slot' ? hh.slotLenMm : 0);

    // Dimension chain above + overall below.
    const stations = [0, ...part.holes.map(hh => hh.atMm), L].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    const chainY = barTop - dimBand * 0.55;
    for (let i = 1; i < stations.length; i++) pen.dimH(elevX + stations[i - 1], elevX + stations[i], chainY, `${Math.round(stations[i] - stations[i - 1])}`, txt * 0.75);
    pen.dimH(elevX, elevX + L, barTop + barH + dimBand * 0.7, `${L}`, txt);

    // Part meta text.
    const my = h - 900;
    const meta = [
      `PART ${part.partNo}: ${part.name}`,
      `PROFILE: ${part.profileLabel}   ·   LENGTH: ${L} mm   ·   QTY: ${part.qty}`,
      `MATERIAL: ${part.material}`,
      ...part.notes,
    ];
    meta.forEach((m, i) => pen.text('FAB_TITLE', margin, my + i * 220, txt * 0.7, m, 'left'));
  });
}

// ── public API ───────────────────────────────────────────────────────────────

/** DXF fabrication drawing set for one mounting sub-array (mm, R12 ASCII). */
export function exportFabricationDrawingSetDxf(
  assembly: StructuralAssembly,
  config: MountingConfig,
  moduleSpec: ModuleSpec,
  subArray: DesignSubArray,
  meta: FabDrawingMeta = {},
): string {
  const dxf = new DxfWriter(4); // 4 = millimetres (fabrication drawings)
  for (const [name, color] of LAYERS) dxf.addLayer(name, color);
  drawSet(dxf, makeCtx({ assembly, config, moduleSpec, subArray }, meta), 0, 0);
  return dxf.toDxf();
}

/** One DXF covering every sub-array, tiled in adjacent columns of model space. */
export function exportFabricationDrawingSetDxfForAll(subjects: FabDrawingSubject[], meta: FabDrawingMeta = {}): string {
  const dxf = new DxfWriter(4); // 4 = millimetres (fabrication drawings)
  for (const [name, color] of LAYERS) dxf.addLayer(name, color);
  let originX = 0;
  for (const s of subjects) {
    const ctx = makeCtx(s, meta);
    drawSet(dxf, ctx, originX, 0);
    // Widest sheet for this array drives the next column offset.
    const widest = Math.max(14000, ...ctx.parts.map(p => p.lengthMm + 3000));
    originX += widest + 3000;
  }
  if (subjects.length === 0) dxf.text('FAB_TITLE', { x: 0, y: 0 }, 100, 'No mounting sub-arrays', 'left');
  return dxf.toDxf();
}

// ── helpers ──────────────────────────────────────────────────────────────────

function round(n: number): number { return Math.round(n * 100) / 100; }
function clip(s: string, n: number): string { return s.length > n ? s.slice(0, n - 1) + '…' : s; }
