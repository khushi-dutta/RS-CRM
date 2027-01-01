// =============================================================================
// FabricationDrawingSet — printable multi-sheet MMS fabrication drawing set
//
// Composes a manufacturer-style A3 drawing set (HTML + inline SVG, print → PDF)
// from a real `StructuralAssembly`, matching the structure and drafting style of
// a Tata-Power-type MMS drawing package (TPSSL-RT-MEC-MMS):
//   Sheet 1  General Arrangement  (true plan + elevation + View A-A, NGL, piles)
//   Sheet 2  Isometric View       (shaded 3D frame, part balloons, details)
//   Sheet 3  Connection Details   (real section profiles, bolts, schedule)
//   Sheet 4  Module & Purlin Arrangement
//   Sheet 5  Bill of Material     (part-numbered steel table + fastener details)
//   Sheet 6… Part Fabrication     (section detail, extruded iso, hole callouts)
//
// Every sheet carries a zone-gridded CAD border, an IS 2102 deviation table,
// drafting notes and a full title block (DRG no, rev history, signatures,
// 3rd-angle projection, NTS). The generator is a pure function returning a
// self-contained HTML string so it is unit-testable and framework-free; render
// it through `openPrintableReport` (StructuralCalcReport.ts).
// =============================================================================

import type {
  StructuralAssembly,
  MountingConfig,
  ModuleSpec,
  DesignSubArray,
  BoltGroupDesign,
} from '../store/types';
import { SvgDraw, sectionOutline, type SectionOutline } from './SvgDraw';
import { deriveFabricationParts, type FabricationPart } from './fabricationParts';
import { STRUCT_NAME, STRUCT_ABBR, ROOF_TYPES, planGrid, purlinCount } from './fabricationGeometry';
import {
  drawIsoAssembly, drawAssemblyPlanView, drawAssemblyElevation, drawAssemblySection,
  drawIsoPart, drawIsoJointDetail, drawExplodedIso, jointFocusPoints, northArrow,
  shade, ROLE_COLOR, tablePlate, type OrthoCtx,
} from './fabricationViews';

// Re-export the shared structure-type constants so existing importers
// (FabricationDrawingSetDxf, tests) keep a single import site.
export { STRUCT_NAME, STRUCT_ABBR, ROOF_TYPES } from './fabricationGeometry';

export interface FabDrawingMeta {
  projectName?: string;
  location?: string;
  systemKwp?: number;
  engineer?: string;
  checker?: string;
  approver?: string;
  date?: string;
  revision?: string;
  /** Optional revision history rows for the title block. */
  revisions?: Array<{ rev: string; date: string; note: string }>;
}

/** One mounting sub-array's fully-resolved inputs for a drawing set. */
export interface FabDrawingSubject {
  assembly: StructuralAssembly;
  config: MountingConfig;
  moduleSpec: ModuleSpec;
  subArray: DesignSubArray;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

/** Render just the <section class="sheet"> markup (+ sheet count) for one array. */
function renderSheets(subject: FabDrawingSubject, meta: FabDrawingMeta): { html: string; count: number } {
  const { assembly, config, moduleSpec, subArray } = subject;
  const date = meta.date || new Date().toISOString().slice(0, 10);
  const rev = meta.revision || '0';
  const systemKwp = meta.systemKwp ?? round((subArray.modules.length * moduleSpec.wattage) / 1000, 1);
  const drgNo = `SS-MMS-${STRUCT_ABBR[config.structureType]}-${Math.round(systemKwp)}KWP`;
  const parts = deriveFabricationParts(assembly, config, moduleSpec, subArray);
  const grid = planGrid(subArray, moduleSpec);
  const ortho: OrthoCtx = {
    members: assembly.members,
    foundations: assembly.foundations,
    gridCols: grid.cols,
    gridRows: grid.rows,
    tiltDeg: config.tilt,
    azimuthDeg: config.azimuth,
    isRoof: ROOF_TYPES.includes(config.structureType),
    isBallasted: config.structureType === 'ballasted_roof' || /ballast/i.test(String(config.foundationType || '')),
  };

  const ctx: SheetCtx = { assembly, config, moduleSpec, subArray, meta, date, rev, systemKwp, drgNo, parts, grid, ortho };

  const builders: Array<{ title: string; build: (sheetNo: number, count: number) => string }> = [
    { title: 'GENERAL ARRANGEMENT', build: (n, c) => sheetGeneralArrangement(ctx, n, c) },
    { title: 'ISOMETRIC VIEW', build: (n, c) => sheetIsometric(ctx, n, c) },
    { title: 'CONNECTION DETAILS', build: (n, c) => sheetConnectionDetails(ctx, n, c) },
    { title: 'MODULE & PURLIN ARRANGEMENT', build: (n, c) => sheetArrangement(ctx, n, c) },
    { title: 'INSTALLATION / TORQUE', build: (n, c) => sheetInstallation(ctx, n, c) },
    { title: 'BILL OF MATERIAL', build: (n, c) => sheetBOM(ctx, n, c) },
    ...parts.map(p => ({
      title: `PART ${p.partNo} — ${p.name.toUpperCase()} (${p.profileLabel})`,
      build: (n: number, c: number) => sheetPart(ctx, p, n, c),
    })),
  ];
  const count = builders.length;
  const cover = coverSheet(ctx, builders.map(b => b.title));
  return { html: cover + builders.map((b, i) => b.build(i + 1, count)).join('\n'), count };
}

/** Cover / register sheet: project data, design criteria, drawing register. */
function coverSheet(ctx: SheetCtx, titles: string[]): string {
  const rows = titles.map((t, i) => `<tr><td class="num">${i + 1}</td><td>${esc(ctx.drgNo)}-S${String(i + 1).padStart(2, '0')}</td><td>${esc(t)}</td><td>${esc(ctx.rev)}</td></tr>`).join('');
  return `<section class="sheet divider"><div class="cover cover-doc">
    <div class="cover-idx">FABRICATION DRAWING PACKAGE</div>
    <div class="cover-title">${esc(STRUCT_NAME[ctx.config.structureType])}</div>
    <div class="cover-sub">${esc(ctx.meta.projectName || 'Solar Studio Project')} · ${esc(ctx.meta.location || '—')} ·
      ${esc(String(ctx.systemKwp))} kWp · ${esc(ctx.moduleSpec.brand ? `${ctx.moduleSpec.brand} ${ctx.moduleSpec.model}` : ctx.moduleSpec.wattage + 'Wp')} ·
      DRG No. ${esc(ctx.drgNo)} · REV ${esc(ctx.rev)} · ${esc(ctx.date)}</div>
    <div class="cover-grid">
      <div class="cover-box">
        <div class="cb-h">DESIGN CRITERIA</div>
        <div>Wind: IS 875 Part 3 — zone ${ctx.config.windZone}, Vb ${ctx.config.basicWindSpeedMs ?? '—'} m/s</div>
        <div>Steel design: IS 800:2007 · Material: IS 2062 / IS 15961</div>
        <div>Galvanizing: IS 4759 · Fabrication tolerance: IS 2102 (Medium)</div>
        <div>Tilt ${ctx.config.tilt}° · Azimuth ${ctx.config.azimuth}° · GC ${ctx.config.groundClearanceM} m ·
          Foundation: ${esc(labelize(ctx.config.foundationType))}</div>
        <div>Status: <b>ISSUED FOR REVIEW</b> — not for construction until signed.</div>
      </div>
      <div class="cover-box">
        <div class="cb-h">DRAWING REGISTER</div>
        <table class="tbl"><thead><tr><th>Sheet</th><th>Number</th><th>Title</th><th>Rev</th></tr></thead>
        <tbody>${rows}</tbody></table>
      </div>
    </div>
    <div class="cover-sign">DRAWN: ${esc(ctx.meta.engineer || '—')} · CHECKED: ${esc(ctx.meta.checker || '—')} · APPROVED: ${esc(ctx.meta.approver || '—')}</div>
  </div></section>`;
}

function wrapDocument(title: string, headline: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"/>
<title>${esc(title)}</title>
<style>${CSS}</style></head><body>
<div class="noprint bar">
  <strong>${esc(headline)}</strong> ·
  <button onclick="window.print()">Print / Save PDF</button>
</div>
${body}
</body></html>`;
}

/** Build the complete fabrication drawing-set HTML for one mounting sub-array. */
export function buildFabricationDrawingSetHtml(
  assembly: StructuralAssembly,
  config: MountingConfig,
  moduleSpec: ModuleSpec,
  subArray: DesignSubArray,
  meta: FabDrawingMeta = {},
): string {
  const { html, count } = renderSheets({ assembly, config, moduleSpec, subArray }, meta);
  return wrapDocument(
    `${STRUCT_NAME[config.structureType]} — Fabrication Drawing Set`,
    `${STRUCT_NAME[config.structureType]} · ${count} sheets`,
    html,
  );
}

/** Build one combined document covering every mounting sub-array in a project. */
export function buildFabricationDrawingSetHtmlForAll(subjects: FabDrawingSubject[], meta: FabDrawingMeta = {}): string {
  if (subjects.length === 0) return wrapDocument('Fabrication Drawing Set', 'No mounting sub-arrays', '<section class="sheet"><div class="callout">No mounting sub-arrays to draw.</div></section>');
  let total = 0;
  // Each array's set opens with its own cover / drawing-register sheet.
  const blocks = subjects.map(s => {
    const { html, count } = renderSheets(s, meta);
    total += count;
    return html;
  });
  return wrapDocument(
    'Project Fabrication Drawing Set — All Arrays',
    `${subjects.length} arrays · ${total} sheets total`,
    blocks.join('\n'),
  );
}

interface SheetCtx {
  assembly: StructuralAssembly;
  config: MountingConfig;
  moduleSpec: ModuleSpec;
  subArray: DesignSubArray;
  meta: FabDrawingMeta;
  date: string;
  rev: string;
  systemKwp: number;
  drgNo: string;
  parts: FabricationPart[];
  grid: ReturnType<typeof planGrid>;
  ortho: OrthoCtx;
}

// ── Sheet chrome: zone border, standards column, title block ─────────────────

const ZONE_COLS = ['1', '2', '3', '4', '5', '6', '7', '8'];
const ZONE_ROWS = ['A', 'B', 'C', 'D', 'E', 'F'];

function zoneStrips(): string {
  const cells = (v: string[]) => v.map(c => `<span>${c}</span>`).join('');
  return `<div class="zx zt">${cells(ZONE_COLS)}</div>
    <div class="zx zb">${cells(ZONE_COLS)}</div>
    <div class="zy zl">${cells(ZONE_ROWS)}</div>
    <div class="zy zr">${cells(ZONE_ROWS)}</div>`;
}

const DEVIATION = {
  over: ['0.5', '6', '30', '120', '315', '1000', '2000', '>4000'],
  upTo: ['6', '30', '120', '315', '1000', '2000', '4000', ''],
  rows: [
    ['MACHINING', '±0.1', '±0.2', '±0.3', '±0.5', '±0.8', '±1.2', '±2.0', '±3.0'],
    ['FABRICATION', '±0.3', '±0.5', '±1.0', '±2.0', '±3.0', '±4.0', '±6.0', '±8.0'],
    ['ANGULAR', "±1°", "±0°30'", "±0°20'", "±0°10'", "±0°5'", "±0°2'", "±0°1'", '—'],
  ],
};

const SHEET_NOTES = [
  'All dimensions are in mm unless otherwise specified.',
  'All fabrication tolerance as per IS: 2102 Standard (Medium Class).',
  'No welding, cutting, drilling operation permitted post galvanization.',
  'All burrs to be removed.',
  'Sharp corners and edges to be rounded off.',
  'For galvanization process follow IS: 4759 standards.',
  'GC: Ground Clearance · NGL: Natural Ground Level.',
  'For pile lengths and construction details refer separate pile drawings issued by engineering.',
];

function standardsBox(): string {
  const dev = DEVIATION;
  return `<div class="stdbox">
    <div class="std-ask">IF IN DOUBT, ASK <span class="std-gdt">⊥ ⌖ ∥ ○ ▱ ◎ ⌀ ∠</span></div>
    <div class="std-nts">NOT TO SCALE DRAWING · FABRICATION TOLERANCE — IS 2102 (MEDIUM) · SURFACE ▽▽ Ra 12.5 UNLESS NOTED</div>
    <table class="std-dev">
      <tr><th class="lft" rowspan="2">OVER<br/>UP TO</th>${dev.over.map((o, i) => `<td>${o}</td>${i === dev.over.length - 1 ? '' : ''}`).join('')}</tr>
      <tr>${dev.upTo.map(u => `<td>${u || '—'}</td>`).join('')}</tr>
      ${dev.rows.map(rw => `<tr><th class="lft">${rw[0]}</th>${rw.slice(1).map(v => `<td>${v}</td>`).join('')}</tr>`).join('')}
    </table>
    <div class="std-notes"><b>NOTES:</b>${SHEET_NOTES.map((n, i) => `<div>${i + 1}. ${esc(n)}</div>`).join('')}</div>
  </div>`;
}

const IMPORTANT_INSTRUCTIONS = [
  'Read the gaps given in the module arrangement in conjunction with the respective details. Maintaining the start and end gaps will result in proper spacing and alignment of the modules.',
  'The method and direction of bolting given in this document shall be followed. Do not attempt to change any bolting method.',
  'Do not weld, drill, grind or machine any part of the galvanized structure — this results in loss of surface coating and voids the structure warranty.',
  'Do not drag hat purlins one over the other when the purlins are stacked. To move a purlin, lift it up.',
  'Torque all fasteners to the specified values; re-check 10% of fasteners after 30 days of installation.',
];

function instructionsBox(): string {
  return `<div class="instr">
    <div class="instr-h">Important Instructions:<br/><span>Before planning and installing the structure please read these instructions:</span></div>
    ${IMPORTANT_INSTRUCTIONS.map((t, i) => `<p>${i + 1}) ${esc(t)}</p>`).join('')}
  </div>`;
}

function titleBlock(ctx: SheetCtx, sheetNo: number, count: number, sheetTitle: string): string {
  // Honest status: sets are review issues until named signatures are supplied.
  const rows = ctx.meta.revisions && ctx.meta.revisions.length
    ? ctx.meta.revisions
    : [{ rev: ctx.rev, date: ctx.date, note: 'Issued for review' }];
  const revRows = rows.map(r => `<tr><td>${esc(r.rev)}</td><td>${esc(r.date)}</td><td class="rl">${esc(r.note)}</td><td>${esc(ctx.meta.engineer || '—')}</td><td>${esc(ctx.meta.checker || '—')}</td><td>${esc(ctx.meta.approver || '—')}</td></tr>`).join('');
  return `<div class="tblock">
    <div class="tb-rev">
      <table>
        <tr class="hd"><td>REV</td><td>DATE</td><td class="rl">CHANGES TO DRAWING</td><td>BY</td><td>CHECKED</td><td>APPROVED</td></tr>
        ${revRows}
        <tr class="ft"><td colspan="6">REVISION HISTORY</td></tr>
      </table>
    </div>
    <div class="tb-sign">
      <table>
        <tr class="hd"><td></td><td>DATE</td><td>NAME</td></tr>
        <tr><td class="lb">DRAWN BY</td><td>${esc(ctx.date)}</td><td>${esc(ctx.meta.engineer || '—')}</td></tr>
        <tr><td class="lb">CHECKED</td><td>${esc(ctx.date)}</td><td>${esc(ctx.meta.checker || '—')}</td></tr>
        <tr><td class="lb">APPROVED</td><td>${esc(ctx.date)}</td><td>${esc(ctx.meta.approver || '—')}</td></tr>
      </table>
      <div class="tb-proj">UNLESS OTHERWISE STATED<br/>ALL DIMENSIONS IN mm<br/>3rd ANGLE PROJECTION ⊕◄ · SURFACE FINISH ✓</div>
    </div>
    <div class="tb-main">
      <div class="tb-logo">SOLAR STUDIO</div>
      <div class="tb-title">${esc(STRUCT_NAME[ctx.config.structureType])}_${esc(String(ctx.systemKwp))} kWp_${ctx.config.tilt}° TILT<span>${esc(sheetTitle)}</span></div>
      <div class="tb-projname">${esc(ctx.meta.projectName || 'Solar Studio Project')} · ${esc(ctx.meta.location || '—')} · MODULE: ${esc(ctx.moduleSpec.brand ? `${ctx.moduleSpec.brand} ${ctx.moduleSpec.model}` : ctx.moduleSpec.wattage + 'Wp')}</div>
    </div>
    <div class="tb-meta">
      <div class="tm"><label>DRG No.</label>${esc(ctx.drgNo)}</div>
      <div class="tm-row">
        <div class="tm"><label>SHEET</label>A3</div>
        <div class="tm rev"><label>REV.</label><span class="revtri">${esc(ctx.rev)}</span></div>
      </div>
      <div class="tm-row">
        <div class="tm"><label>SCALE</label>NTS</div>
        <div class="tm"><label>SHEET No.</label>${sheetNo} of ${count}</div>
      </div>
    </div>
  </div>`;
}

/** Standard sheet shell: zone border, body (with optional right column), title block. */
function sheet(ctx: SheetCtx, sheetNo: number, count: number, title: string, body: string, rightCol?: string): string {
  const main = rightCol == null
    ? `<div class="sheet-body">${body}</div>`
    : `<div class="sheet-cols"><div class="sheet-body">${body}</div><div class="stdcol">${standardsBox()}${rightCol}</div></div>`;
  return `<section class="sheet">${zoneStrips()}<div class="sheet-inner">${main}${titleBlock(ctx, sheetNo, count, title)}</div></section>`;
}

function viewport(title: string, svg: string, extraClass = ''): string {
  return `<div class="vp ${extraClass}"><div class="vp-t">${esc(title)}</div>${svg}</div>`;
}

// ── Sheet 1: General Arrangement ─────────────────────────────────────────────

function sheetGeneralArrangement(ctx: SheetCtx, sheetNo: number, count: number): string {
  const body = `
    ${viewport('PLAN VIEW', drawAssemblyPlanView(ctx.ortho), 'ga-plan')}
    ${viewport('ELEVATION', drawAssemblyElevation(ctx.ortho), 'ga-elev')}
    <div class="callout">
      <b>GENERAL ARRANGEMENT</b> — ${esc(STRUCT_NAME[ctx.config.structureType])} ·
      table ${ctx.grid.cols} × ${ctx.grid.rows} modules · tilt ${ctx.config.tilt}° · azimuth ${ctx.config.azimuth}° ·
      GC ${ctx.config.groundClearanceM} m · leg spacing ${ctx.config.legSpacingM} m ·
      foundation ${esc(labelize(ctx.config.foundationType))} · material ${esc(labelize(ctx.config.material))} ·
      wind zone ${ctx.config.windZone} (Vb ${ctx.config.basicWindSpeedMs ?? '—'} m/s).
    </div>`;
  const right = `${viewport('VIEW A-A', drawAssemblySection(ctx.ortho), 'ga-aa')}${instructionsBox()}`;
  return sheet(ctx, sheetNo, count, 'GENERAL ARRANGEMENT', body, right);
}

// ── Sheet 2: Isometric View ──────────────────────────────────────────────────

function sheetIsometric(ctx: SheetCtx, sheetNo: number, count: number): string {
  const details = jointFocusPoints(ctx.assembly.members);
  const iso = drawIsoAssembly(ctx.assembly.members, ctx.assembly.foundations, {
    gridCols: ctx.grid.cols,
    gridRows: ctx.grid.rows,
    parts: ctx.parts,
    details,
  });
  const detailPanels = details.map(det =>
    viewport(`DETAIL ${det.label} · ${esc(det.name)} (TYP)`,
      drawIsoJointDetail(ctx.assembly.members, det), 'jointdet'),
  ).join('');
  const body = `
    ${viewport('ISOMETRIC VIEW', iso, 'iso-main')}
    ${details.length ? `<div class="details-row">${detailPanels}</div>` : ''}
    <div class="callout">
      Balloon numbers refer to part numbers on the Bill of Material sheet. Dashed circles mark the
      engineered joints enlarged in details ${details.map(d => d.label).join(' / ') || '—'}.
      Column post orientation with respect to geographical direction shown at right — do not mirror.
    </div>`;
  const hasColumn = ctx.parts.some(p => p.role === 'column');
  const right = `
    ${viewport('DETAIL — PURLIN SPLICE (TYP)', drawPurlinOverlapDetail(ctx), 'small')}
    ${hasColumn
      ? viewport('COLUMN POST ORIENTATION', drawColumnOrientation(ctx), 'small')
      : viewport('DETAIL — RAIL FIXING / L-FOOT (TYP)', drawLFootDetail(ctx), 'small')}`;
  return sheet(ctx, sheetNo, count, 'ISOMETRIC VIEW', body, right);
}

/** Flush-roof rail fixing: rail section on an L-foot, anchored to the roof. */
function drawLFootDetail(ctx: SheetCtx): string {
  const railPart = ctx.parts.find(p => p.role === 'rail' || p.role === 'purlin');
  const o: SectionOutline = railPart ? sectionOutline(railPart.profile) : sectionOutline({ profile: 'c_channel', thicknessMm: 2, material: 'aluminum', source: 'preset', dimensionsMm: { width: 40, height: 40 } });
  const w = Math.max(o.widthMm, 40), h = Math.max(o.heightMm, 40);
  const footH = h * 1.6, footW = w * 1.5, t = 6;
  const d = new SvgDraw(-w * 2.2, -h * 2.4, w * 6, h + footH + h * 3.4);
  // Module laminate above the rail.
  d.polyFill([[-w * 1.8, -h * 0.9], [w * 3.2, -h * 0.9], [w * 3.2, -h * 0.28], [-w * 1.8, -h * 0.28]], '#cfe4ef', 'bold');
  // Rail section seated on the L-foot.
  traceOutline(d, o, 0, 0, 'bold', '#bfe0e9');
  // L-foot: vertical leg + base flange with anchor.
  d.polyFill([[w / 2 - t / 2, h], [w / 2 + t / 2, h], [w / 2 + t / 2, h + footH], [w / 2 - t / 2, h + footH]], '#9fb2bd', 'bold');
  d.polyFill([[w / 2 - footW / 2, h + footH], [w / 2 + footW / 2, h + footH], [w / 2 + footW / 2, h + footH + t], [w / 2 - footW / 2, h + footH + t]], '#8496a1', 'bold');
  boltSymbol(d, w / 2 + footW * 0.28, h + footH - 2, 8, t + 8);
  // Rail-to-foot bolt.
  boltSymbol(d, w / 2, h - 4, 8, 10);
  // Roof line + hatch.
  const ry = h + footH + t;
  d.line(-w * 1.9, ry, w * 3.4, ry, 'bold');
  d.hatch(-w * 1.9, w * 3.4, ry, w * 0.3);
  d.leader(w * 1.6, -h * 0.6, w * 3.6, -h * 1.9, 'PV MODULE');
  d.leader(w * 0.8, h * 0.5, w * 3.9, -h * 0.4, `RAIL ${railPart ? railPart.profileLabel : ''}`);
  d.leader(w / 2 + t, h + footH * 0.55, w * 4, h + footH * 0.4, 'L-FOOT BRACKET');
  d.leader(w / 2 + footW * 0.28, h + footH + t + 6, w * 3.8, h + footH + h * 1.6, 'CHEMICAL / J-ANCHOR');
  d.text(w / 2, ry + h * 2.6, 'SEAL ROOF PENETRATIONS WITH EPDM + SEALANT', 'middle', h * 0.34, 'note');
  return d.fit(h * 0.6).toSvg();
}

/** Hat-purlin splice: two overlapping sections, bolts, overlap dimension. */
function drawPurlinOverlapDetail(ctx: SheetCtx): string {
  const purlinPart = ctx.parts.find(p => p.role === 'purlin' || p.role === 'rail');
  const h = purlinPart ? Math.max(30, sectionOutline(purlinPart.profile).heightMm) : 45;
  const overlap = 188.75;
  const segLen = overlap * 2.1;
  const d = new SvgDraw(-40, -h * 1.9, segLen * 2 - overlap + 80, h * 4.6);
  // Two purlin side profiles (rectangles with lips), the right one overlapping the left.
  d.polyFill([[0, 0], [segLen, 0], [segLen, h], [0, h]], '#5bb3c4', 'bold');
  d.polyFill([[segLen - overlap, -6], [segLen * 2 - overlap, -6], [segLen * 2 - overlap, h - 6], [segLen - overlap, h - 6]], '#3a93a8', 'bold');
  // Splice bolts through the overlap.
  const bx = segLen - overlap / 2;
  for (const off of [-overlap * 0.22, overlap * 0.22]) {
    d.hole(bx + off, h / 2 - 3, 12, 0);
  }
  d.dimH(segLen - overlap, segLen, -h * 0.9, `${overlap} OVERLAP (±0.25)`);
  d.leader(bx - overlap * 0.22, h / 2 - 3, bx - overlap * 0.8, h * 2.1, 'M10 BOLT + SQ. WASHERS');
  d.text(segLen - overlap / 2, h * 3.2, 'LIFT PURLINS TO MOVE — DO NOT DRAG', 'middle', h * 0.34, 'note');
  return d.fit(h * 0.4).toSvg();
}

/** Column C-section in plan inside a compass ring (orientation w.r.t. north). */
function drawColumnOrientation(ctx: SheetCtx): string {
  const colPart = ctx.parts.find(p => p.role === 'column');
  const o: SectionOutline = colPart ? sectionOutline(colPart.profile) : sectionOutline({ profile: 'c_channel', thicknessMm: 2, material: 'steel_galv', source: 'preset', dimensionsMm: { width: 70, height: 170 } });
  const R = Math.max(o.widthMm, o.heightMm) * 1.15;
  const d = new SvgDraw(-R * 1.7, -R * 1.9, R * 3.4, R * 3.6);
  d.circle(0, 0, R, 'thin');
  // Section centred in the ring.
  const ox = -o.widthMm / 2, oy = -o.heightMm / 2;
  for (const p of o.paths) d.poly(p.points.map(([x, y]) => [x + ox, y + oy] as [number, number]), p.closed, 'bold');
  for (const c of o.circles) d.circle(c[0] + ox, c[1] + oy, c[2], 'bold');
  northArrow(d, 0, -R * 1.45, R * 0.16);
  d.text(0, R * 1.42, 'OPEN FACE TOWARDS NORTH (TYP)', 'middle', R * 0.1, 'note');
  return d.fit(R * 0.18).toSvg();
}

// ── Sheet 3: Connection Details ──────────────────────────────────────────────

function sheetConnectionDetails(ctx: SheetCtx, sheetNo: number, count: number): string {
  const groups = ctx.assembly.structuralReport?.connections?.boltGroups || [];
  const bp = ctx.assembly.structuralReport?.connections?.basePlate;
  const g = (c: string) => groups.find(x => x.connection === c);
  const rc = g('rafter_to_column');
  const pr = g('purlin_to_rafter');
  const base = g('base_plate');
  const spec = (b: BoltGroupDesign | undefined, fb: string) => b ? `${b.boltsPerConnection}× M${b.diameterMm} Gr.${b.grade}` : fb;

  const purlinPart = ctx.parts.find(p => p.role === 'purlin' || p.role === 'rail');
  const rafterPart = ctx.parts.find(p => p.role === 'rafter' || p.role === 'crossbeam' || p.role === 'torque_tube');
  const columnPart = ctx.parts.find(p => p.role === 'column');

  // One attachment system per package: roof structures anchor to the slab,
  // ground structures to the pile/pedestal — same numbers as the BOM sheet.
  const roofMode = ctx.ortho.isRoof;
  const anchorDia = bp?.anchorDiameterMm ?? base?.diameterMm ?? 12;
  const anchorsSpec = `${bp?.anchorBolts ?? base?.boltsPerConnection ?? 4}× M${anchorDia}`;
  const baseTitle = roofMode ? 'DETAIL D · POST BASE / ROOF ANCHOR' : 'DETAIL D · BASE PLATE / ANCHOR';

  const body = `<div class="grid2 grid2-3r">
    ${viewport('DETAIL A · MID CLAMP (TYP)', drawClampDetail(purlinPart), 'small')}
    ${viewport('DETAIL A2 · END CLAMP (TYP)', drawEndClampDetail(purlinPart), 'small')}
    ${viewport('DETAIL B · PURLIN TO RAFTER (TYP)', drawStackDetail(purlinPart, rafterPart, spec(pr, '2× M12 Gr.8.8'), 'HAT PURLIN', 'RAFTER'), 'small')}
    ${viewport('DETAIL C · RAFTER TO COLUMN (TYP)', drawStackDetail(rafterPart, columnPart, spec(rc, '2× M16 Gr.8.8'), 'RAFTER', 'COLUMN POST'), 'small')}
    ${viewport(baseTitle, drawBasePlateDetail(
      columnPart,
      bp ? `${bp.widthMm}×${bp.lengthMm}×${bp.thicknessMm}` : '—',
      anchorsSpec, roofMode), 'small')}
    ${viewport('DETAIL D2 · BASE PLATE — HOLE PATTERN', drawBasePlatePlan(bp, anchorDia), 'small')}
  </div>`;

  const schedule = groups.length ? `<table class="tbl"><thead><tr>
      <th>Connection</th><th>Fasteners</th><th>Shear<br/>D/C (kN)</th><th>Tension<br/>D/C (kN)</th><th>Util.</th><th>Status</th></tr></thead><tbody>${
    groups.map(b => `<tr><td>${esc(labelize(b.connection))}</td>
      <td>${b.boltsPerConnection}× M${b.diameterMm} Gr.${esc(b.grade)}</td>
      <td class="num">${round(b.shearDemandKN, 1)} / ${round(b.shearCapacityKN, 1)}</td>
      <td class="num">${round(b.tensionDemandKN, 1)} / ${round(b.tensionCapacityKN, 1)}</td>
      <td class="num">${Math.round(b.interaction * 100)}%</td><td>${esc(b.status)}</td></tr>`).join('')
  }</tbody></table>` : '<div class="callout">Connection schedule not available for this design.</div>';

  const anchorNotes = roofMode ? `<div class="callout"><b>ROOF ANCHORAGE</b> —
    M${anchorDia} chemical anchor (or approved equal) per manufacturer ETA; min embedment ${anchorDia * 9} mm in
    M25 concrete; edge distance ≥ ${Math.max(100, anchorDia * 8)} mm. Proof-test 5% of anchors to design pull-out.
    Existing slab thickness, reinforcement and capacity to be verified by others before installation.
    Seal every penetration with EPDM gasket + PU sealant.</div>` : `<div class="callout"><b>ANCHORAGE</b> —
    Anchors cast into pile/pedestal per the foundation drawings; grout 25 MPa non-shrink under plates.
    Verify pile set-out to the GA grid before erecting posts.</div>`;

  const right = `<div class="callout"><b>CONNECTION SCHEDULE (IS 800:2007 cl.10)</b></div>${schedule}
    <div class="callout">Demand/capacity from the governing IS 875 wind case — full checks in the
    Structural Calculation Report (same engine run as this drawing set).</div>
    ${anchorNotes}
    <div class="callout"><b>MODULE INTERFACE</b> — clamp only within the module manufacturer's approved
    clamp zones; verify with the module installation manual. Isolate aluminium/steel contact with EPDM
    pads or SS bimetallic washers; earth-bond rails per IS 3043.
    Each fastener: 1 bolt + 2 plain washers (IS 2016 A) + 1 spring washer (IS 3063) + 1 nut.</div>`;
  return sheet(ctx, sheetNo, count, 'CONNECTION DETAILS', body, right);
}

/** End clamp at the array edge: single module, L-shaped end clamp, bolt. */
function drawEndClampDetail(purlinPart?: FabricationPart): string {
  const o = purlinPart ? sectionOutline(purlinPart.profile) : sectionOutline({ profile: 'hat_channel', thicknessMm: 1.2, material: 'steel_galv', source: 'preset', dimensionsMm: { topWidth: 45, height: 40, bottomLip: 20 } });
  const w = o.widthMm, h = o.heightMm;
  const modT = 32;
  const d = new SvgDraw(-w * 1.4, -modT * 3.2, w * 3.8, h + modT * 5);
  // Single module laminate ending at the clamp.
  d.polyFill([[w * 0.62, -modT], [w * 2.4, -modT], [w * 2.4, 0], [w * 0.62, 0]], '#cfe4ef', 'bold');
  // L-shaped end clamp hooking the module edge.
  d.polyFill([[w * 0.3, -modT - 8], [w * 0.72, -modT - 8], [w * 0.72, -modT], [w * 0.44, -modT], [w * 0.44, 2], [w * 0.3, 2]], '#9aa8b2', 'bold');
  boltSymbol(d, w * 0.37, -modT - 8, 8, modT + 12);
  traceOutline(d, o, w * 0.5 - w / 2, 4, 'bold');
  d.leader(w * 1.5, -modT / 2, w * 2.9, -modT * 2.4, 'LAST MODULE');
  d.leader(w * 0.5, -modT - 6, -w * 0.9, -modT * 2.6, 'END CLAMP · M8 BOLT');
  d.leader(w * 0.62, h * 0.6, w * 2.9, h + modT * 1.4, 'HAT PURLIN');
  d.text(w * 0.5, h + modT * 3.4, 'END CLAMPS AT EVERY ARRAY EDGE — DO NOT SUBSTITUTE MID CLAMPS', 'middle', modT * 0.36, 'note');
  return d.fit(modT * 0.6).toSvg();
}

/** Base plate in plan: four-hole pattern with pitch and edge-distance dims. */
function drawBasePlatePlan(bp: { widthMm: number; lengthMm: number; thicknessMm: number; anchorBolts: number; anchorDiameterMm: number } | undefined, anchorDia: number): string {
  const W = bp?.widthMm ?? 200, L = bp?.lengthMm ?? 200, t = bp?.thicknessMm ?? 8;
  const dia = bp?.anchorDiameterMm ?? anchorDia;
  const e = Math.max(30, Math.round(1.8 * dia));           // edge distance
  const px2 = W - 2 * e, py2 = L - 2 * e;                  // hole pitch
  const d = new SvgDraw(-W * 0.5, -L * 0.42, W * 2, L * 1.9);
  d.rect(0, 0, W, L, 'bold');
  const hole = (x: number, y: number) => d.hole(x, y, dia + 2, 0);
  hole(e, e); hole(W - e, e); hole(e, L - e); hole(W - e, L - e);
  // Column footprint dashed in the middle.
  d.rect(W / 2 - W * 0.18, L / 2 - L * 0.18, W * 0.36, L * 0.36, 'hidden');
  d.dimH(0, W, L + L * 0.22, `${W}`);
  d.dimH(e, W - e, -L * 0.14, `${px2}`);
  d.dimV(0, L, -W * 0.16, `${L}`);
  d.dimV(e, L - e, W + W * 0.14, `${py2}`);
  d.dimH(0, e, L + L * 0.4, `${e}`);
  d.leader(W - e, e, W * 1.5, -L * 0.28, `${bp?.anchorBolts ?? 4}× ⌀${dia + 2} FOR M${dia}`);
  d.text(W / 2, L + L * 0.62, `PLATE ${W}×${L}×${t} THK — GR. E250 HDG`, 'middle', L * 0.08, 'note');
  return d.fit(L * 0.16).toSvg();
}

/** Trace a section outline at an offset with an optional soft fill. */
function traceOutline(d: SvgDraw, o: SectionOutline, ox: number, oy: number, cls = 'bold', fill?: string): void {
  for (const p of o.paths) {
    const pts = p.points.map(([x, y]) => [x + ox, y + oy] as [number, number]);
    if (fill && p.closed) d.polyFill(pts, fill, cls);
    else d.poly(pts, p.closed, cls);
  }
  for (const c of o.circles) d.circle(c[0] + ox, c[1] + oy, c[2], cls);
}

/** Side-view bolt symbol: hex head, shank, nut. */
function boltSymbol(d: SvgDraw, x: number, y: number, dia: number, grip: number): void {
  const hw = dia * 0.9;
  d.rect(x - hw, y - dia * 0.7, hw * 2, dia * 0.7, 'bold');               // head
  d.line(x - dia / 2, y, x - dia / 2, y + grip, 'bold');
  d.line(x + dia / 2, y, x + dia / 2, y + grip, 'bold');
  d.rect(x - hw, y + grip, hw * 2, dia * 0.7, 'bold');                    // nut
  d.line(x - hw * 1.25, y, x + hw * 1.25, y, 'thin');                     // washer
  d.line(x - hw * 1.25, y + grip, x + hw * 1.25, y + grip, 'thin');
}

function drawClampDetail(purlinPart?: FabricationPart): string {
  const o = purlinPart ? sectionOutline(purlinPart.profile) : sectionOutline({ profile: 'hat_channel', thicknessMm: 1.2, material: 'steel_galv', source: 'preset', dimensionsMm: { topWidth: 45, height: 40, bottomLip: 20 } });
  const w = o.widthMm, h = o.heightMm;
  const modT = 32;
  const d = new SvgDraw(-w * 1.4, -modT * 3.2, w * 3.8, h + modT * 5.4);
  // Two module laminates either side of the clamp gap.
  d.polyFill([[-w * 1.2, -modT], [w * 0.42, -modT], [w * 0.42, 0], [-w * 1.2, 0]], '#cfe4ef', 'bold');
  d.polyFill([[w * 0.58, -modT], [w * 2.2, -modT], [w * 2.2, 0], [w * 0.58, 0]], '#cfe4ef', 'bold');
  // Mid clamp T over the gap + bolt into the purlin top hat.
  d.polyFill([[w * 0.3, -modT - 8], [w * 0.7, -modT - 8], [w * 0.7, -modT], [w * 0.3, -modT]], '#9aa8b2', 'bold');
  boltSymbol(d, w * 0.5, -modT - 8, 8, modT + 10);
  // Purlin hat below the modules.
  traceOutline(d, o, w * 0.5 - w / 2, 2, 'bold');
  d.leader(-w * 0.6, -modT / 2, -w * 1.1, -modT * 2.4, 'PV MODULE');
  d.leader(w * 0.5, -modT - 6, w * 1.6, -modT * 2.6, 'MID CLAMP · M8 BOLT');
  d.leader(w * 0.62, h * 0.6, w * 2.1, h + modT * 1.6, 'HAT PURLIN');
  d.text(w * 0.5, h + modT * 3.6, '2 Nos. SQUARE WASHERS FOR MODULE-PURLIN CONNECTION', 'middle', modT * 0.42, 'note');
  return d.fit(modT * 0.6).toSvg();
}

/** Upper member seated on lower member, bolted through — real section profiles. */
function drawStackDetail(upper: FabricationPart | undefined, lower: FabricationPart | undefined, spec: string, upName: string, loName: string): string {
  const uo = upper ? sectionOutline(upper.profile) : sectionOutline({ profile: 'hat_channel', thicknessMm: 1.2, material: 'steel_galv', source: 'preset', dimensionsMm: { topWidth: 45, height: 40, bottomLip: 20 } });
  const lo = lower ? sectionOutline(lower.profile) : sectionOutline({ profile: 'c_channel', thicknessMm: 2, material: 'steel_galv', source: 'preset', dimensionsMm: { width: 70, height: 140 } });
  const W = Math.max(uo.widthMm, lo.widthMm);
  const d = new SvgDraw(-W * 1.15, -uo.heightMm * 1.6, W * 3.3, uo.heightMm + lo.heightMm + uo.heightMm * 3.2);
  const ux = (W - uo.widthMm) / 2, lx = (W - lo.widthMm) / 2;
  traceOutline(d, uo, ux, 0, 'bold', '#bfe0e9');
  traceOutline(d, lo, lx, uo.heightMm, 'bold', '#d7e4ea');
  boltSymbol(d, W / 2, -6, 10, uo.heightMm + 14);
  d.leader(ux + uo.widthMm * 0.2, uo.heightMm * 0.4, -W * 0.9, -uo.heightMm * 0.9, upName);
  d.leader(lx + lo.widthMm * 0.75, uo.heightMm + lo.heightMm * 0.5, W * 2.0, uo.heightMm + lo.heightMm * 0.2, loName);
  d.text(W / 2, uo.heightMm + lo.heightMm + uo.heightMm * 2.2, spec, 'middle', Math.max(8, W * 0.11), 'note');
  return d.fit(W * 0.12).toSvg();
}

function drawBasePlateDetail(columnPart: FabricationPart | undefined, plate: string, anchors: string, roofMode = false): string {
  const co = columnPart ? sectionOutline(columnPart.profile) : sectionOutline({ profile: 'c_channel', thicknessMm: 2, material: 'steel_galv', source: 'preset', dimensionsMm: { width: 70, height: 170 } });
  const cw = co.widthMm;
  const pw = cw * 2.6, pt = 12;
  const d = new SvgDraw(-pw, -cw * 2.6, pw * 2.6, cw * 5.4);
  const stubH = cw * 2.2;
  // Column stub (side view of the section width).
  d.polyFill([[-cw / 2, -stubH], [cw / 2, -stubH], [cw / 2, 0], [-cw / 2, 0]], '#9fb2bd', 'bold');
  // Base plate.
  d.polyFill([[-pw / 2, 0], [pw / 2, 0], [pw / 2, pt], [-pw / 2, pt]], '#8496a1', 'bold');
  // Anchors into concrete.
  for (const ax of [-pw * 0.34, pw * 0.34]) {
    d.line(ax, -8, ax, pt + cw * 0.9, 'bold');
    d.rect(ax - 6, -14, 12, 6, 'bold');
    d.line(ax - 10, pt + cw * 0.9, ax + 10, pt + cw * 0.9, 'bold');   // hooked end
  }
  // Concrete / pile top with hatch.
  d.line(-pw * 0.85, pt, pw * 0.85, pt, 'bold');
  d.hatch(-pw * 0.85, pw * 0.85, pt, cw * 0.16);
  d.leader(0, -stubH * 0.6, pw * 0.95, -stubH * 0.85, 'COLUMN POST');
  d.leader(pw * 0.4, pt / 2, pw * 1.05, -cw * 0.5, `PLATE ${plate}`);
  d.leader(-pw * 0.34, pt + cw * 0.5, -pw * 0.9, cw * 1.9,
    roofMode ? `CHEMICAL ANCHORS ${anchors}` : `ANCHORS ${anchors}`);
  d.text(0, cw * 2.6,
    roofMode ? 'RCC ROOF SLAB — CAPACITY VERIFIED BY OTHERS' : 'GROUT 25 MPa NON-SHRINK UNDER PLATE',
    'middle', cw * 0.16, 'note');
  return d.fit(cw * 0.3).toSvg();
}

// ── Sheet 4: Module & Purlin Arrangement ─────────────────────────────────────

function sheetArrangement(ctx: SheetCtx, sheetNo: number, count: number): string {
  const { mw, mh, gap } = ctx.grid;
  // Draw every bay — a partial arrangement silently contradicts the GA sheet.
  const cols = ctx.grid.cols;
  const totalW = cols * mw + (cols - 1) * gap;
  const nPurlins = purlinCount(ctx.config.structureType);
  const pad = totalW * 0.14 + 220;
  const d = new SvgDraw(-pad, -pad * 0.8, totalW + pad * 2, mh + pad * 1.8);

  // Purlin lines behind the modules with splice marks.
  for (let i = 0; i < nPurlins; i++) {
    const y = (mh * (i + 1)) / (nPurlins + 1);
    d.line(-pad * 0.35, y, totalW + pad * 0.35, y, 'center');
    d.text(totalW + pad * 0.4, y + 8, `MM PURLIN-${i + 1}`, 'start', pad * 0.1, 'note');
    // Splice (overlap) tick mid-span.
    const sx = totalW * 0.52;
    d.line(sx - 95, y - 14, sx + 95, y - 14, 'bold');
    d.line(sx - 95, y + 14, sx + 95, y + 14, 'bold');
  }
  // Modules with glass fill; module pitch as one collapsed chain, not n slivers.
  for (let c = 0; c < cols; c++) {
    const x = c * (mw + gap);
    d.polyFill([[x, 0], [x + mw, 0], [x + mw, mh], [x, mh]], '#dbeaf3', 'bold', 0.75);
  }
  if (cols > 1) {
    d.dimH(0, mw + gap, -pad * 0.42, `${mw + gap}`);
    if (cols > 2) d.dimH(mw + gap, totalW, -pad * 0.42, `${cols - 1} SPA @ ${mw + gap}`);
  }
  // Start/end gap dims + module height + splice label.
  d.dimH(-100, 0, -pad * 0.42, '100');
  d.dimH(totalW, totalW + 100, -pad * 0.42, '100');
  d.dimV(0, mh, -pad * 0.55, `${mh}`);
  d.leader(totalW * 0.52, (mh * 1) / (nPurlins + 1) - 14, totalW * 0.7, -pad * 0.62, '188.75 PURLIN OVERLAP (±0.25) AT SPLICES');
  d.dimH(0, totalW, mh + pad * 0.5, `${totalW}`, mh);

  const body = `${viewport('MODULE & PURLIN ARRANGEMENT', d.fit(pad * 0.4).toSvg(), 'arr-main')}
    <div class="callout">Read this arrangement together with the part sheets. Maintain the 100 mm start/end gaps and
    the purlin overlaps for correct module spacing. ${nPurlins} purlin line(s) per table ·
    module pitch ${mw + gap} mm · ${ctx.grid.cols} × ${ctx.grid.rows} modules per table.</div>`;
  const right = `${viewport('DETAIL A · MODULE FIXING (TYP)', drawClampDetail(ctx.parts.find(p => p.role === 'purlin' || p.role === 'rail')), 'small')}
    ${viewport('DETAIL B · START / END GAP (TYP)', drawGapDetail(ctx), 'tiny')}
    <div class="callout">Bolting direction: module clamp bolts driven from top. Square washers under both
    bolt head and nut at every module-to-purlin connection.</div>`;
  return sheet(ctx, sheetNo, count, 'MODULE & PURLIN ARRANGEMENT', body, right);
}

/** Start/end gap zoom: purlin end vs first module edge with the 100 mm gap. */
function drawGapDetail(ctx: SheetCtx): string {
  const gap = 100, modW = 320, purlH = 42;
  const d = new SvgDraw(-gap * 2.4, -140, gap * 2.4 + modW + 140, 320);
  // Purlin end running past the first module.
  d.polyFill([[-gap * 2, 60], [modW, 60], [modW, 60 + purlH], [-gap * 2, 60 + purlH]], '#5bb3c4', 'bold');
  // First module laminate starting `gap` in from the purlin end.
  d.polyFill([[-gap, 0], [modW, 0], [modW, 34], [-gap, 34]], '#dbeaf3', 'bold');
  d.dimH(-gap * 2, -gap, -46, `${gap}`);
  d.line(-gap * 2, 60, -gap * 2, -60, 'thin');
  d.line(-gap, 34, -gap, -60, 'thin');
  d.leader(modW * 0.5, 17, modW + 90, -70, 'FIRST / LAST MODULE');
  d.leader(modW * 0.4, 60 + purlH / 2, modW + 90, 120, `MM PURLIN-${purlinCount(ctx.config.structureType)}`);
  d.text((modW - gap * 2) / 2, 240, `MAINTAIN ${gap} mm START & END GAP — SEE ARRANGEMENT`, 'middle', 26, 'note');
  return d.fit(40).toSvg();
}

// ── Sheet 5: Installation, Row Spacing & Torque ──────────────────────────────

/** Standard tightening torque (Nm) for Gr 8.8 HDG bolts, lightly lubricated. */
const TORQUE_NM: Record<number, number> = { 6: 10, 8: 24, 10: 47, 12: 81, 16: 200, 20: 390 };

function sheetInstallation(ctx: SheetCtx, sheetNo: number, count: number): string {
  const groups = ctx.assembly.structuralReport?.connections?.boltGroups || [];
  const sizes = Array.from(new Set([8, ...groups.map(g => g.diameterMm)])).sort((a, b) => a - b);
  const torqueRows = sizes.map(dia => `<tr>
      <td>M${dia}</td><td>${esc(BOLT_PITCH[dia] || '—')}</td><td class="num">${TORQUE_NM[dia] ?? Math.round(dia * 12)}</td>
      <td class="num">±10%</td><td>Calibrated torque wrench</td></tr>`).join('');

  // Never instruct installers to fit bracing the designer did not draw: the
  // sequence only references members that exist in this assembly.
  const has = (t: string) => ctx.assembly.members.some(m => m.type === t);
  const steps: string[] = ['Set out and install foundations/anchors to the GA grid.'];
  if (has('column')) steps.push('Erect column posts, hand-tight.');
  if (has('rafter')) steps.push(has('brace')
    ? 'Fit rafters and bracing per the isometric and BOM; align and plumb the frame.'
    : 'Fit rafters; align and plumb the frame.');
  if (has('torque_tube')) steps.push('Mount bearings and torque tube; check free rotation before motor fit.');
  if (has('column') || has('rafter')) steps.push('Torque all frame bolts.');
  steps.push(has('purlin')
    ? 'Lay purlins with the specified splice overlaps; torque.'
    : 'Fix module rails to the supports; torque.');
  steps.push('Place modules row-wise from the lowest edge; clamp with square washers.');
  steps.push('Re-check 10% of fasteners after 30 days.');
  const braceNote = has('brace') ? ''
    : ' This structure is designed without supplementary bracing members — do not add or omit members without engineering approval.';
  const body = `
    ${viewport('EXPLODED VIEW — ERECTION ORDER', drawExplodedIso(ctx.assembly.members, ctx.assembly.foundations, ctx.grid.cols, ctx.grid.rows), 'exploded')}
    ${viewport('MULTIPLE ROW ARRANGEMENT — SIDE VIEW', drawMultiRowSideView(ctx), 'multirow')}
    <div class="callout"><b>INSTALLATION SEQUENCE</b> —
      ${steps.map((s, i) => `${i + 1}) ${s}`).join(' ')}${braceNote}</div>`;
  const right = `
    ${viewport('BOLTING METHOD — WASHER STACK (TYP)', drawWasherStack(), 'small')}
    <div class="callout"><b>TIGHTENING TORQUE (Gr 8.8 · IS 4000)</b></div>
    <table class="tbl">
      <thead><tr><th>Bolt</th><th>Pitch</th><th>Torque (Nm)</th><th>Tol.</th><th>Method</th></tr></thead>
      <tbody>${torqueRows}</tbody>
    </table>
    <div class="callout">Never re-use a spring washer. Do not lubricate module-clamp (SS) bolts.
      Bolting direction: head on the accessible face; nut + spring washer inside.</div>`;
  return sheet(ctx, sheetNo, count, 'INSTALLATION / TORQUE', body, right);
}

/** Two adjacent structure rows in side view with pitch / clear-spacing dims. */
function drawMultiRowSideView(ctx: SheetCtx): string {
  const { members } = ctx.ortho;
  // Side profile in (N, −Up) of the full bent silhouette.
  const px = (p: [number, number, number]): [number, number] => [p[2] * 1000, -p[1] * 1000];
  const prof = members.filter(m => m.type === 'column' || m.type === 'rafter' || m.type === 'brace'
    || m.type === 'rail' || m.type === 'purlin' || m.type === 'l_foot' || m.type === 'torque_tube');
  const plate = tablePlate(members);
  let minZ = Infinity, maxZ = -Infinity, minY = Infinity;
  for (const m of prof) {
    for (const p of [px(m.start), px(m.end)]) {
      minZ = Math.min(minZ, p[0]); maxZ = Math.max(maxZ, p[0]); minY = Math.min(minY, p[1]);
    }
  }
  if (plate) {
    for (const c of plate.corners) {
      minZ = Math.min(minZ, c[2]); maxZ = Math.max(maxZ, c[2]); minY = Math.min(minY, -c[1]);
    }
  }
  if (!isFinite(minZ)) return new SvgDraw(0, 0, 100, 100).toSvg();
  const depth = maxZ - minZ;
  const gapMm = Math.max(500, (ctx.subArray.rowSpacing || 2) * 1000);
  const pitch = depth + gapMm;
  const groundY = 0;
  const pad = Math.max(pitch * 1.6, 1800) * 0.12 + 260;
  const d = new SvgDraw(minZ - pad, minY - pad, pitch + depth + pad * 2, groundY - minY + pad * 2.2);

  // Draw the bent silhouette twice (row i and row i+1).
  for (const off of [0, pitch]) {
    // Module plane band (guarantees a visible profile even for rail-only roofs).
    if (plate) {
      const A: [number, number] = [plate.corners[0][2] + off, -plate.corners[0][1]];
      const B: [number, number] = [plate.corners[3][2] + off, -plate.corners[3][1]];
      const dx = B[0] - A[0], dy = B[1] - A[1];
      const l = Math.hypot(dx, dy) || 1;
      const nx = (-dy / l) * 25, ny = (dx / l) * 25;
      d.polyFill([[A[0] + nx, A[1] + ny], [B[0] + nx, B[1] + ny], [B[0] - nx, B[1] - ny], [A[0] - nx, A[1] - ny]], '#bcd9ea', 'bold');
    }
    for (const m of prof) {
      const a = px(m.start), b = px(m.end);
      const th = Math.max(35, (m.type === 'column' ? m.sectionW : m.sectionH) * 800);
      const cls = shade(ROLE_COLOR[m.type] || '#4b7a8f', 1.1);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy);
      if (l < 30) {
        // Member crossing the view (purlin/rail end-on): small section marker.
        d.rect(a[0] + off - th / 2, a[1] - th / 2, th, th, 'thin');
        continue;
      }
      const nx = (-dy / l) * th / 2, ny = (dx / l) * th / 2;
      d.polyFill([
        [a[0] + off + nx, a[1] + ny], [b[0] + off + nx, b[1] + ny],
        [b[0] + off - nx, b[1] - ny], [a[0] + off - nx, a[1] - ny],
      ], cls, 'thin');
    }
  }
  // Ground and dims.
  d.line(minZ - pad * 0.6, groundY, minZ + pitch + depth + pad * 0.6, groundY, 'bold');
  d.hatch(minZ - pad * 0.6, minZ + pitch + depth + pad * 0.6, groundY, pad * 0.06);
  d.text(minZ - pad * 0.65, groundY - pad * 0.05, ctx.ortho.isRoof ? 'ROOF LEVEL' : 'NGL', 'end', pad * 0.13, 'note');
  d.dimH(minZ, minZ + pitch, groundY + pad * 0.45, `${Math.round(pitch)} ROW PITCH`);
  d.dimH(maxZ, minZ + pitch, groundY + pad * 0.8, `${Math.round(gapMm)} CLEAR`);
  d.text(minZ + depth / 2, minY - pad * 0.45, 'ROW n', 'middle', pad * 0.14, 'note');
  d.text(minZ + pitch + depth / 2, minY - pad * 0.45, 'ROW n+1', 'middle', pad * 0.14, 'note');
  return d.fit(pad * 0.35).toSvg();
}

/** Fastener stack: bolt head / plain washer / plies / plain + spring washer / nut. */
function drawWasherStack(): string {
  const W = 130, ply = 12;
  const d = new SvgDraw(-W, -60, W * 3.2, 210);
  const cx = W / 2;
  // Bolt shank + head.
  d.polyFill([[cx - 9, -34], [cx + 9, -34], [cx + 9, -20], [cx - 9, -20]], '#5d6f7b', 'bold'); // head
  d.line(cx - 5, -20, cx - 5, 96, 'bold');
  d.line(cx + 5, -20, cx + 5, 96, 'bold');
  // Plain washer under head.
  d.polyFill([[cx - 16, -20], [cx + 16, -20], [cx + 16, -15], [cx - 16, -15]], '#8ba0ac', 'thin');
  // Two joined plies.
  d.polyFill([[cx - W / 2, -15], [cx + W / 2, -15], [cx + W / 2, -15 + ply], [cx - W / 2, -15 + ply]], '#bfe0e9', 'bold');
  d.polyFill([[cx - W / 2, -15 + ply], [cx + W / 2, -15 + ply], [cx + W / 2, -15 + 2 * ply], [cx - W / 2, -15 + 2 * ply]], '#d7e4ea', 'bold');
  const yb = -15 + 2 * ply;
  // Plain washer + spring washer + nut on the far side.
  d.polyFill([[cx - 16, yb], [cx + 16, yb], [cx + 16, yb + 5], [cx - 16, yb + 5]], '#8ba0ac', 'thin');
  d.line(cx - 13, yb + 9, cx - 2, yb + 5, 'bold');
  d.line(cx + 2, yb + 9, cx + 13, yb + 5, 'bold');                                    // spring washer
  d.polyFill([[cx - 12, yb + 9], [cx + 12, yb + 9], [cx + 12, yb + 22], [cx - 12, yb + 22]], '#5d6f7b', 'bold'); // nut
  d.leader(cx, -30, cx + W * 1.2, -46, 'HEX BOLT Gr 8.8 HDG');
  d.leader(cx + 14, -17, cx + W * 1.3, -14, 'PLAIN WASHER (IS 2016 A)');
  d.leader(cx + W / 2 - 10, -8, cx + W * 1.4, 14, 'JOINED MEMBERS');
  d.leader(cx + 14, yb + 2, cx + W * 1.3, yb + 26, 'PLAIN WASHER');
  d.leader(cx + 9, yb + 7, cx + W * 1.35, yb + 52, 'SPRING WASHER (IS 3063)');
  d.leader(cx + 10, yb + 16, cx + W * 1.3, yb + 80, 'HEX NUT — TORQUE PER TABLE');
  return d.fit(24).toSvg();
}

// ── Sheet 6: Bill of Material ────────────────────────────────────────────────

const SECTION_FORM: Record<string, string> = {
  c_channel: 'C-Lip', hat_channel: 'HAT', shs: 'SHS', chs: 'CHS', l_angle: 'Angle',
};

const DENSITY: Record<string, number> = { steel_galv: 7850, aluminum: 2700, stainless: 8000 };

const GRADE_LABEL: Record<string, string> = {
  steel_galv: 'Gr. E350, IS 2062 / IS 15961',
  aluminum: 'Al 6063-T6, IS 733',
  stainless: 'SS-304, IS 6911',
};

const FINISH_LABEL: Record<string, string> = {
  steel_galv: 'HDG 80 micron (min) per IS 4759 / AZ150 per IS 15961',
  aluminum: 'Mill finish / anodized 15 micron',
  stainless: 'Bare (pickled & passivated)',
};

function materialKey(label: string): string {
  if (/alumin/i.test(label)) return 'aluminum';
  if (/stainless|ss/i.test(label)) return 'stainless';
  return 'steel_galv';
}

function sectionSize(p: FabricationPart): string {
  const d = p.profile.dimensionsMm;
  const t = p.profile.thicknessMm;
  switch (p.profile.profile) {
    case 'c_channel': return `${d.width}X${d.height}X${t}`;
    case 'hat_channel': return `${(d.topWidth || 0) + 2 * (d.bottomLip || 0)}X${d.height}X${d.bottomLip}X${t}`;
    case 'shs': return `${d.width}X${d.height}X${t}`;
    case 'chs': return `⌀${d.diameter}X${t}`;
    case 'l_angle': return `${d.leg1}X${d.leg2}X${t}`;
    default: return `${t} THK`;
  }
}

/** Thin-walled developed length (mm) for kg/m estimation. */
function developedLen(p: FabricationPart): number {
  const d = p.profile.dimensionsMm;
  switch (p.profile.profile) {
    case 'c_channel': return 2 * (d.width || 50) + (d.height || 80);
    case 'hat_channel': return (d.topWidth || 40) + 2 * (d.height || 30) + 2 * (d.bottomLip || 20);
    case 'shs': return 2 * ((d.width || 80) + (d.height || 80));
    case 'chs': return Math.PI * (d.diameter || 80);
    case 'l_angle': return (d.leg1 || 50) + (d.leg2 || 50);
    default: return 150;
  }
}

function kgPerM(p: FabricationPart): number {
  const rho = DENSITY[materialKey(p.material)] || 7850;
  return developedLen(p) * p.profile.thicknessMm * 1e-6 * rho;
}

const BOLT_PITCH: Record<number, string> = { 6: '1', 8: '1.25', 10: '1.5', 12: '1.75', 16: '2', 20: '2.5' };
const BOLT_LEN: Record<number, number> = { 6: 20, 8: 25, 10: 25, 12: 35, 16: 40, 20: 50 };

const CONN_LOCATION: Record<string, string> = {
  base_plate: 'Column Post to Foundation / Base Plate',
  rafter_to_column: 'Column Post to Rafter',
  purlin_to_rafter: 'MM Purlin to Rafter',
};

interface FastenerRow {
  location: string; spec: string; lenMm: number; grade: string; standard: string; qty: number;
}

/**
 * Fastener schedule reconciled with the engine BOM: every quantity is read
 * from the same BOM line items shown on this sheet (single source of truth),
 * with a structural joint-count fallback — never an independent third count.
 */
function fastenerRows(ctx: SheetCtx): FastenerRow[] {
  const groups = ctx.assembly.structuralReport?.connections?.boltGroups || [];
  const bp = ctx.assembly.structuralReport?.connections?.basePlate;
  const bom = ctx.assembly.bom || [];
  const bomQty = (re: RegExp): number | null => {
    const it = bom.find(b => b.category === 'fasteners' && re.test(b.description));
    return it ? Math.round(it.quantity) : null;
  };
  const nCols = ctx.assembly.members.filter(m => m.type === 'column').length;
  const nSupports = ctx.assembly.foundations.length || nCols || 1;
  const holeCount = (purpose: string) =>
    ctx.assembly.members.reduce((s, m) => s + (m.holes?.filter(h => h.purpose === purpose).length || 0), 0);

  const rows: FastenerRow[] = groups.map(gr => {
    let qty: number;
    let location = CONN_LOCATION[gr.connection] || labelize(gr.connection);
    if (gr.connection === 'base_plate') {
      qty = bomQty(/base plate anchor|l-foot roof anchor/i)
        ?? (bp?.anchorBolts ?? gr.boltsPerConnection) * nSupports;
      if (ctx.ortho.isRoof) location = 'Column Post to Roof Anchor Plate';
    } else if (gr.connection === 'rafter_to_column') {
      qty = bomQty(/rafter-to-column/i) ?? gr.boltsPerConnection * Math.max(nCols, 1);
      // Rail-on-post structures have no rafters — name the real joint.
      const hasRafter = ctx.assembly.members.some(m => m.type === 'rafter' || m.type === 'torque_tube');
      if (!hasRafter) location = 'Column Post to Module Rail';
    } else {
      qty = bomQty(/purlin-to-rafter/i)
        ?? Math.max(holeCount('purlin_to_rafter'), gr.boltsPerConnection * 4);
    }
    return {
      location,
      spec: `M${gr.diameterMm}X${BOLT_PITCH[gr.diameterMm] || '1.5'}`,
      lenMm: BOLT_LEN[gr.diameterMm] || Math.round(gr.diameterMm * 2.5 / 5) * 5,
      grade: `Gr. ${gr.grade} & HDG 35 micron (min)`,
      standard: 'IS 4000 · IS 1367 Part-13',
      qty,
    };
  });
  // Clamp bolts: one per clamp, straight off the BOM clamp counts.
  const clampQty = (bomQty(/mid clamps/i) ?? 0) + (bomQty(/end clamps/i) ?? 0);
  rows.push({
    location: 'MM Purlin to Module (mid + end clamps)',
    spec: 'M8X1.25',
    lenMm: 25,
    grade: 'SS-304 (A2-70), bare',
    standard: 'IS 1367 Part-14-3',
    qty: clampQty || ctx.subArray.modules.length * 4,
  });
  return rows;
}

function sheetBOM(ctx: SheetCtx, sheetNo: number, count: number): string {
  // Structural (fabricated) parts — Tata-format table.
  let totalSteel = 0;
  const partRows = ctx.parts.map(p => {
    const kpm = kgPerM(p);
    const wt = kpm * (p.lengthMm / 1000);
    const tot = wt * p.qty;
    totalSteel += tot;
    const mk = materialKey(p.material);
    return `<tr>
      <td class="num">${p.partNo}</td>
      <td>${esc(`${ctx.drgNo}-P${String(p.partNo).padStart(2, '0')}`)}</td>
      <td>${esc(p.name)}</td>
      <td>${esc(SECTION_FORM[p.profile.profile] || p.profile.profile)}</td>
      <td>${esc(sectionSize(p))}</td>
      <td class="num">${p.lengthMm}</td>
      <td class="num">${round(kpm, 2)}</td>
      <td class="num">${round(wt, 2)}</td>
      <td class="num">${p.qty}</td>
      <td class="num">${round(tot, 2)}</td>
      <td>${esc(GRADE_LABEL[mk])}</td>
      <td>${esc(FINISH_LABEL[mk])}</td>
    </tr>`;
  }).join('');

  const fasteners = fastenerRows(ctx);
  const fastRows = fasteners.map((f, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(f.location)}</td>
      <td>${esc(f.spec)}</td>
      <td class="num">${f.lenMm}</td>
      <td>Hexagonal</td>
      <td>Standard</td>
      <td>${esc(f.grade)}</td>
      <td>${esc(f.standard)}</td>
      <td class="num">${f.qty}</td>
    </tr>`).join('');

  const bom = ctx.assembly.bom || [];
  const totalKg = round(bom.reduce((s, b) => s + (b.totalWeightKg || 0), 0), 1);
  const bomRows = bom.map((b, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(labelize(b.category))}</td>
      <td>${esc(b.description)}</td>
      <td class="num">${round(b.quantity, 2)}</td>
      <td>${esc(b.unit)}</td>
      <td class="num">${b.totalWeightKg != null ? round(b.totalWeightKg, 1) : '—'}</td>
      <td>${esc(b.notes || '')}</td>
    </tr>`).join('');

  const body = `
    <div class="callout"><b>${esc(ctx.drgNo)} — ${esc(STRUCT_NAME[ctx.config.structureType])} · STRUCTURAL STEEL</b></div>
    <table class="tbl bom">
      <thead><tr><th>Sl.<br/>No.</th><th>Part No.</th><th>Description</th><th>Section<br/>Form</th><th>Section Size</th>
      <th>Length<br/>(mm)</th><th>Specific Wt.<br/>(kg/m)</th><th>Weight<br/>(kg)</th><th>Qty./Set<br/>(Nos.)</th>
      <th>Total Wt./Set<br/>(kg)</th><th>Material Grade &amp; Standard</th><th>Finish</th></tr></thead>
      <tbody>${partRows}
      <tr class="tot"><td colspan="9"><b>NOTE:</b> Section thickness should not have negative tolerance.</td>
      <td class="num"><b>${round(totalSteel, 2)}</b></td><td colspan="2"></td></tr></tbody>
    </table>
    <div class="callout"><b>FASTENER DETAILS</b> — each fastener includes 1 No. bolt, 2 Nos. plain washers, 1 No. spring washer and 1 No. nut.
    Plain washers per IS 2016 A · spring washers per IS 3063.</div>
    <table class="tbl">
      <thead><tr><th>Sl.<br/>No.</th><th>Fastener Location</th><th>Fastener<br/>Specs</th><th>Bolt Length<br/>(mm)</th>
      <th>Nut</th><th>Washers</th><th>Material Grade</th><th>Standard</th><th>Qty. (Nos.)</th></tr></thead>
      <tbody>${fastRows}</tbody>
    </table>
    <div class="callout"><b>CONSOLIDATED BILL OF MATERIAL (ALL ITEMS)</b> — ${bom.length} line items · total ≈ ${totalKg} kg ·
    fastener quantities in the table above are reconciled to these line items (single source).</div>
    <table class="tbl bom">
      <thead><tr><th>#</th><th>Category</th><th>Description</th><th>Qty</th><th>Unit</th><th>Weight (kg)</th><th>Notes</th></tr></thead>
      <tbody>${bomRows || '<tr><td colspan="7">No BOM items.</td></tr>'}</tbody>
    </table>`;
  return sheet(ctx, sheetNo, count, 'BILL OF MATERIAL', body);
}

// ── Sheet 6…: Part Fabrication ───────────────────────────────────────────────

function sheetPart(ctx: SheetCtx, part: FabricationPart, sheetNo: number, count: number): string {
  const body = `<div class="part-top">
      ${viewport(`DETAIL A · SECTION ${esc(part.profileLabel)}`, drawSection(part), 'section')}
      ${viewport('ISOMETRIC VIEW', drawIsoPart(part.profile, part.lengthMm, part.holes.map(h => h.atMm)), 'partiso')}
    </div>
    ${viewport('PLAN VIEW · ELEVATION', drawPartViews(part), 'partelev')}`;
  const right = `
    ${viewport('DETAIL B · TYP', drawHoleDetail(part), 'tiny')}
    <div class="part-meta">
      <div><label>PART No.</label>${part.partNo}. ${esc(part.name)}</div>
      <div><label>PROFILE</label>${esc(part.profileLabel)}</div>
      <div><label>LENGTH</label>${part.lengthMm} mm</div>
      <div><label>QTY / ARRAY</label>${part.qty}</div>
      <div><label>MATERIAL</label>${esc(part.material)}</div>
      <div><label>HOLES / SLOTS</label>${part.holes.length}</div>
    </div>
    <div class="callout small-notes">${part.notes.map(n => `<div>${esc(n)}</div>`).join('')}</div>`;
  return sheet(ctx, sheetNo, count, `PART ${part.partNo} · ${part.name.toUpperCase()}`, body, right);
}

/**
 * Round internal corners of a section polyline with a small bend radius so
 * DETAIL A reads like a brake-pressed part, not a sharp-cornered sketch.
 */
function filletPath(points: Array<[number, number]>, closed: boolean, rad: number): Array<[number, number]> {
  const n = points.length;
  if (rad <= 0.2 || n < 3) return points;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) { out.push(points[i]); continue; }
    const prev = points[(i - 1 + n) % n];
    const cur = points[i];
    const next = points[(i + 1) % n];
    const v1 = [cur[0] - prev[0], cur[1] - prev[1]];
    const v2 = [next[0] - cur[0], next[1] - cur[1]];
    const l1 = Math.hypot(v1[0], v1[1]), l2 = Math.hypot(v2[0], v2[1]);
    const rr = Math.min(rad, l1 / 2.6, l2 / 2.6);
    if (rr < 0.4 || l1 < 0.1 || l2 < 0.1) { out.push(cur); continue; }
    const p1: [number, number] = [cur[0] - (v1[0] / l1) * rr, cur[1] - (v1[1] / l1) * rr];
    const p2: [number, number] = [cur[0] + (v2[0] / l2) * rr, cur[1] + (v2[1] / l2) * rr];
    // Quadratic bezier through the corner, sampled as 4 points.
    for (const t of [0, 0.34, 0.67, 1]) {
      const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      out.push([a * p1[0] + b * cur[0] + c * p2[0], a * p1[1] + b * cur[1] + c * p2[1]]);
    }
  }
  return out;
}

function drawSection(part: FabricationPart): string {
  const o = sectionOutline(part.profile);
  const pad = Math.max(o.widthMm, o.heightMm) * 0.55 + 14;
  const bendR = Math.max(3, part.profile.thicknessMm * 1.5);
  const d = new SvgDraw(-pad, -pad, o.widthMm + pad * 2.3, o.heightMm + pad * 2.4);
  for (const p of o.paths) d.poly(filletPath(p.points, p.closed, bendR), p.closed, 'bold');
  for (const c of o.circles) d.circle(c[0], c[1], c[2], 'bold');
  d.dimH(0, o.widthMm, o.heightMm + pad * 0.8, `${o.widthMm}`);
  d.dimV(0, o.heightMm, -pad * 0.6, `${o.heightMm}`);
  // Profile-specific dims so the section is fully defined for the brake press.
  const dims = part.profile.dimensionsMm;
  if (part.profile.profile === 'hat_channel') {
    const bl = dims.bottomLip || 20;
    const tw = dims.topWidth || Math.max(20, o.widthMm - 2 * bl);
    d.dimH(bl, bl + tw, -pad * 0.28, `${tw} CROWN`);
    d.dimH(0, bl, o.heightMm + pad * 0.45, `${bl} LIP`);
  } else if (part.profile.profile === 'c_channel') {
    d.dimH(0, o.widthMm, -pad * 0.28, `${o.widthMm} FLANGE`);
  } else if (part.profile.profile === 'l_angle') {
    d.text(o.widthMm / 2, o.heightMm + pad * 0.5, `LEGS ${dims.leg1}×${dims.leg2}`, 'middle', pad * 0.2, 'note');
  }
  d.leader(o.widthMm * 0.05, o.heightMm * 0.5, o.widthMm + pad * 0.7, o.heightMm * 0.28, `${part.profile.thicknessMm} THK`);
  d.text(o.widthMm / 2, -pad * 0.62, `R${Math.round(bendR)} TYP (INTERNAL BENDS)`, 'middle', pad * 0.2, 'note');
  return d.fit(pad * 0.35).toSvg();
}

/** Zig-zag break-line pair across a bar (drafting symbol; scale unchanged). */
function breakMark(d: SvgDraw, x: number, yTop: number, yBot: number): void {
  const h = yBot - yTop;
  const zig = Math.max(8, h * 0.16);
  for (const off of [-zig * 0.9, zig * 0.9]) {
    d.poly([
      [x + off, yTop - h * 0.12],
      [x + off - zig * 0.5, yTop + h * 0.3],
      [x + off + zig * 0.5, yTop + h * 0.62],
      [x + off, yBot + h * 0.12],
    ], false, 'thin');
  }
}

/** PLAN (slots on the fixing face) + ELEVATION (holes on the web) with chain dims. */
function drawPartViews(part: FabricationPart): string {
  const L = part.lengthMm;
  const o = sectionOutline(part.profile);
  const planH = Math.max(50, o.widthMm);
  const elevH = Math.max(60, o.heightMm);
  const gapY = Math.max(planH, elevH) * 1.1 + L / 26;
  const dimBand = Math.max(planH, L / 18);
  const pad = L * 0.055 + 140;
  const d = new SvgDraw(-pad, -dimBand * 2.1, L + pad * 2.2, gapY + elevH + dimBand * 3.4);

  const slots = part.holes.filter(h => h.kind === 'slot');
  const holes = part.holes.filter(h => h.kind === 'hole');
  const planFeats = slots.length ? slots : part.holes;
  const elevFeats = holes.length ? holes : part.holes;

  // PLAN bar (fixing face).
  d.rect(0, 0, L, planH, 'bold');
  d.line(0, planH / 2, L, planH / 2, 'center');
  for (const h of planFeats) d.hole(h.atMm, planH / 2, h.diaMm, h.slotLenMm);
  d.text(L / 2, planH + dimBand * 0.62, 'PLAN VIEW — FIXING FACE', 'middle', dimBand * 0.3, 'note');

  // Chain dims above the plan bar, staggered on two levels so short segments
  // never overprint each other.
  const stations = [0, ...planFeats.map(h => h.atMm), L].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
  for (let i = 1; i < stations.length; i++) {
    const lvl = i % 2 === 0 ? -dimBand * 1.05 : -dimBand * 0.55;
    d.dimH(stations[i - 1], stations[i], lvl, `${Math.round(stations[i] - stations[i - 1])}`, 0);
  }

  // ELEVATION bar.
  const ey = gapY;
  d.rect(0, ey, L, elevH, 'bold');
  d.line(0, ey + elevH / 2, L, ey + elevH / 2, 'center');
  for (const h of elevFeats) d.hole(h.atMm, ey + elevH / 2, h.diaMm, h.kind === 'slot' ? h.slotLenMm : 0);
  d.text(L / 2, ey + elevH + dimBand * 0.62, 'ELEVATION — WEB FACE', 'middle', dimBand * 0.3, 'note');
  // Station chain for the elevation-face features (when distinct from plan's).
  if (elevFeats !== planFeats) {
    const est = [0, ...elevFeats.map(h => h.atMm), L].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
    for (let i = 1; i < est.length; i++) {
      const lvl = i % 2 === 0 ? ey - dimBand * 0.85 : ey - dimBand * 0.4;
      d.dimH(est[i - 1], est[i], lvl, `${Math.round(est[i] - est[i - 1])}`, ey);
    }
  }
  d.dimH(0, L, ey + elevH + dimBand * 1.35, `${L}`, ey + elevH);

  // Break-line symbols in the longest featureless run (scale is unchanged —
  // the marks tell the reader the middle is repetitive, like the reference).
  if (L > 1800) {
    const all = [0, ...part.holes.map(h => h.atMm), L].sort((a, b) => a - b);
    let gx = 0, best = 0;
    for (let i = 1; i < all.length; i++) {
      if (all[i] - all[i - 1] > best) { best = all[i] - all[i - 1]; gx = (all[i] + all[i - 1]) / 2; }
    }
    if (best > L * 0.22) {
      breakMark(d, gx, 0, planH);
      breakMark(d, gx, ey, ey + elevH);
    }
  }

  // Grouped leader callouts (Tata style: "SLOTS Ø12X20 - Through, 3 Nos.").
  const groups = new Map<string, { h: typeof part.holes[number]; n: number }>();
  for (const h of part.holes) {
    const k = `${h.kind}:${h.diaMm}:${h.slotLenMm}`;
    const g = groups.get(k);
    if (g) g.n++; else groups.set(k, { h, n: 1 });
  }
  let gi = 0;
  for (const { h, n } of groups.values()) {
    const label = h.kind === 'slot'
      ? `SLOTS ⌀${h.diaMm}X${h.slotLenMm} — THROUGH, ${n} Nos.`
      : `HOLES ⌀${h.diaMm} — THROUGH, ${n} Nos.`;
    const onPlan = h.kind === 'slot' ? planFeats.includes(h) : elevFeats.includes(h);
    const ty = onPlan ? planH / 2 : ey + elevH / 2;
    const ex = h.atMm < L / 2 ? -pad * 0.35 : L + pad * 0.35;
    const eyy = (onPlan ? planH : ey + elevH) + dimBand * (1.15 + gi * 0.55);
    d.leader(h.atMm, ty, ex, eyy, label, dimBand * 0.3);
    gi++;
  }
  return d.fit(pad * 0.5).toSvg();
}

/** Close-up of the part's governing slot/hole with its own dimensions. */
function drawHoleDetail(part: FabricationPart): string {
  const h = part.holes.find(x => x.kind === 'slot') || part.holes[0];
  if (!h) {
    const d = new SvgDraw(0, 0, 200, 90);
    d.text(100, 48, 'NO HOLES ON THIS PART', 'middle', 11, 'note');
    return d.toSvg();
  }
  const dia = h.diaMm, slot = Math.max(h.slotLenMm, dia);
  const w = slot * 3.2, hh = dia * 4.4;
  const d = new SvgDraw(-w * 0.35, -hh * 0.42, w * 1.7, hh * 1.35);
  d.rect(0, 0, w, hh * 0.62, 'bold');
  d.hole(w / 2, hh * 0.31, dia, h.slotLenMm);
  if (h.kind === 'slot') {
    d.dimH(w / 2 - slot / 2, w / 2 + slot / 2, -hh * 0.16, `${slot}`);
    d.dimV(hh * 0.31 - dia / 2, hh * 0.31 + dia / 2, w / 2 + slot * 0.95, `⌀${dia}`);
  } else {
    d.dimH(w / 2 - dia / 2, w / 2 + dia / 2, -hh * 0.16, `⌀${dia}`);
  }
  d.text(w / 2, hh * 0.88, h.note ? h.note.toUpperCase() : 'TYP', 'middle', hh * 0.09, 'note');
  return d.fit(dia * 0.6).toSvg();
}

// ── helpers ──────────────────────────────────────────────────────────────────

function labelize(s: string | undefined): string {
  return String(s ?? '').replace(/_/g, ' ');
}

function round(n: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

const CSS = `
  * { box-sizing: border-box; }
  @page { size: A3 landscape; margin: 5mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; background: #e8ebee; }
  .bar { position: sticky; top: 0; background: #0e7490; color: #fff; padding: 8px 14px; font-size: 13px; z-index: 5; }
  .bar button { margin-left: 10px; padding: 4px 12px; cursor: pointer; }

  /* ── sheet + zone border ─────────────────────────────────────────────── */
  .sheet { position: relative; width: 410mm; height: 287mm; margin: 8px auto; background: #fff;
           border: 0.5px solid #667; padding: 5mm; overflow: hidden; page-break-after: always;
           break-after: page; display: flex; }
  .zx, .zy { position: absolute; display: flex; font-size: 7.5px; color: #334; }
  .zx { left: 5mm; right: 5mm; height: 4mm; flex-direction: row; }
  .zy { top: 5mm; bottom: 5mm; width: 4mm; flex-direction: column; }
  .zt { top: 1mm; } .zb { bottom: 1mm; } .zl { left: 1mm; } .zr { right: 1mm; }
  .zx span, .zy span { flex: 1; display: flex; align-items: center; justify-content: center;
                       border-left: 0.5px solid #99a; }
  .zy span { border-left: none; border-top: 0.5px solid #99a; }
  .zx span:first-child { border-left: none; } .zy span:first-child { border-top: none; }
  .sheet-inner { flex: 1; display: flex; flex-direction: column; border: 1.4px solid #111; padding: 2mm; gap: 2mm; }
  .sheet-cols { flex: 1; display: grid; grid-template-columns: 1fr 116mm; gap: 3mm; min-height: 0; overflow: hidden; }
  .sheet-body { flex: 1; display: flex; flex-direction: column; gap: 3mm; min-height: 0; min-width: 0; }
  .stdcol { display: flex; flex-direction: column; gap: 2mm; min-width: 0; min-height: 0; overflow: hidden; }

  /* ── standards box (deviation table + notes) ─────────────────────────── */
  .stdbox { border: 1px solid #111; font-size: 7.5px; }
  .std-ask { font-weight: 800; font-size: 9px; padding: 1px 5px; border-bottom: 0.5px solid #111; display: flex; justify-content: space-between; }
  .std-gdt { font-weight: 400; font-size: 8px; letter-spacing: 2px; color: #223; }
  .std-nts { padding: 1px 5px; border-bottom: 0.5px solid #111; font-size: 6.8px; }
  .std-dev { border-collapse: collapse; width: 100%; }
  .std-dev td, .std-dev th { border: 0.5px solid #556; padding: 0 2px; text-align: center; font-size: 6.6px; font-weight: 400; }
  .std-dev th.lft { text-align: left; font-weight: 700; padding-left: 4px; }
  .std-notes { padding: 2px 5px; line-height: 1.45; }
  .std-notes b { display: block; }

  .instr { border: 1.2px solid #111; padding: 3px 7px; font-size: 8.6px; line-height: 1.45; }
  .instr-h { font-weight: 800; font-size: 10px; text-decoration: underline; margin-bottom: 2px; }
  .instr-h span { font-size: 8.6px; }
  .instr p { margin: 3px 0; }

  /* ── viewports ───────────────────────────────────────────────────────── */
  .vp { border: 0.8px solid #445; display: flex; flex-direction: column; min-height: 0; background: #fff; overflow: hidden; }
  .vp.small { min-height: 44mm; }
  .vp.tiny { min-height: 34mm; }
  .vp.section { min-height: 62mm; }
  .vp.partiso { min-height: 62mm; }
  .vp.partelev { min-height: 88mm; flex: 1; }
  .vp.iso-main { flex: 1; min-height: 118mm; }
  .vp.jointdet { min-height: 46mm; }
  .vp.multirow { flex: 1; min-height: 120mm; }
  .details-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
  .vp.ga-plan { flex: 1.15; min-height: 80mm; }
  .vp.ga-elev { flex: 1; min-height: 66mm; }
  .vp.ga-aa { min-height: 74mm; }
  .vp.arr-main { flex: 1; min-height: 120mm; }
  .part-top { display: grid; grid-template-columns: 1fr 1.5fr; gap: 3mm; }
  .vp-t { background: #eef2f6; border-bottom: 0.8px solid #445; font-size: 9.5px; font-weight: 800;
          padding: 2px 7px; letter-spacing: .5px; }
  .fab-svg { width: 100%; flex: 1; min-height: 0; padding: 4px; }
  .fab-svg .thin   { stroke: #16222c; stroke-width: .8; fill: none; }
  .fab-svg .bold   { stroke: #10202b; stroke-width: 1.6; fill: none; }
  .fab-svg .dim    { stroke: #b91c1c; stroke-width: .9; fill: none; color: #b91c1c; }
  .fab-svg .center { stroke: #2563eb; stroke-width: .8; stroke-dasharray: 8 4 1.5 4; fill: none; }
  .fab-svg .hidden { stroke: #475569; stroke-width: .9; stroke-dasharray: 6 4; fill: none; }
  .fab-svg .hole   { stroke: #b91c1c; stroke-width: 1; fill: none; }
  .fab-svg .iso-edge { stroke: #0d2b36; stroke-width: .55; }
  .fab-svg .iso-plate { stroke: #35708e; stroke-width: .9; }
  .fab-svg .iso-plate-edge { stroke: #24586f; stroke-width: 1.2; fill: none; }
  .fab-svg .iso-grid { stroke: #42708c; stroke-width: .55; fill: none; }
  .fab-svg .cell    { stroke: #a9c3d2; stroke-width: .4; fill: none; }
  .fab-svg .detailc { stroke: #b91c1c; stroke-width: 1.1; stroke-dasharray: 7 4; fill: none; }
  .fab-svg .iso-shadow { stroke: none; }
  .vp.exploded { flex: 1.25; min-height: 96mm; }
  .fab-svg text.lbl    { fill: #111; font-family: Consolas, monospace; }
  .fab-svg text.note   { fill: #111; font-weight: 600; }
  .fab-svg text.dimtxt { fill: #b91c1c; font-family: Consolas, monospace; }

  .callout { font-size: 9.5px; line-height: 1.5; border: 0.8px solid #94a3b8; background: #f8fafc; padding: 3px 8px; }
  .callout.small-notes { font-size: 8.6px; }
  .tbl { width: 100%; border-collapse: collapse; font-size: 9px; }
  .tbl th, .tbl td { border: 0.6px solid #445; padding: 1.5px 5px; text-align: left; vertical-align: middle; }
  .tbl th { background: #e2e8f0; text-align: center; font-size: 8.2px; }
  .tbl .num, .tbl td.num { text-align: right; font-family: Consolas, monospace; }
  .tbl tr.tot td { background: #f1f5f9; }
  .part-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; font-size: 9.5px;
               border: 0.8px solid #94a3b8; padding: 5px 8px; }
  .part-meta label { display: inline-block; min-width: 62px; color: #475569; font-weight: 700; font-size: 8px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; gap: 3mm; flex: 1; min-height: 0; }
  .grid2.grid2-3r { grid-template-rows: repeat(3, 1fr); }
  .sheet-body { overflow: hidden; }
  .part-top { min-height: 0; }

  /* ── title block ─────────────────────────────────────────────────────── */
  .tblock { display: grid; grid-template-columns: 2.1fr 1.15fr 1.9fr 1fr; border: 1.4px solid #111; font-size: 8px; min-height: 26mm; }
  .tblock > div { border-left: 1px solid #111; padding: 1.5px 4px; min-width: 0; }
  .tblock > div:first-child { border-left: none; }
  .tb-rev table, .tb-sign table { border-collapse: collapse; width: 100%; }
  .tb-rev td, .tb-sign td { border: 0.5px solid #667; padding: 0 3px; font-size: 7.2px; text-align: center; }
  .tb-rev td.rl { text-align: left; }
  .tb-rev tr.hd td, .tb-sign tr.hd td { font-weight: 700; background: #eef2f7; }
  .tb-rev tr.ft td { font-weight: 700; text-align: center; background: #eef2f7; }
  .tb-sign td.lb { font-weight: 700; text-align: left; }
  .tb-proj { margin-top: 2px; font-size: 6.8px; font-weight: 700; line-height: 1.5; color: #223; }
  .tb-main { display: flex; flex-direction: column; justify-content: center; gap: 1.5px; }
  .tb-logo { font-weight: 900; font-size: 13px; letter-spacing: 2.5px; color: #0e7490; }
  .tb-title { font-weight: 800; font-size: 10px; line-height: 1.25; }
  .tb-title span { display: block; font-weight: 700; font-size: 9px; color: #0e7490; }
  .tb-projname { font-size: 7.6px; color: #334; }
  .tb-meta { display: flex; flex-direction: column; justify-content: space-between; }
  .tm { font-size: 8.6px; padding: 1px 0; }
  .tm label { display: block; font-size: 6.4px; font-weight: 700; color: #556; }
  .tm-row { display: flex; gap: 8px; }
  .tm-row .tm { flex: 1; }
  .revtri { display: inline-block; border: 1px solid #111; padding: 0 6px; font-weight: 800; }

  .sheet.divider { justify-content: center; align-items: center; }
  .cover { text-align: center; margin: auto; }
  .cover-idx { font-size: 12px; letter-spacing: 3px; color: #0e7490; font-weight: 700; }
  .cover-title { font-size: 26px; font-weight: 800; margin: 8px 0; }
  .cover-sub { font-size: 12px; color: #475569; }
  .cover-doc { width: 92%; }
  .cover-grid { display: grid; grid-template-columns: 1fr 1.5fr; gap: 8mm; margin-top: 8mm; text-align: left; }
  .cover-box { border: 1px solid #64748b; padding: 4mm 5mm; font-size: 10.5px; line-height: 1.7; }
  .cb-h { font-weight: 800; font-size: 11px; border-bottom: 1px solid #64748b; margin-bottom: 2mm; letter-spacing: 1px; }
  .cover-sign { margin-top: 8mm; font-size: 11px; color: #334; border-top: 1px solid #64748b; padding-top: 3mm; }
  @media print { .noprint { display: none; } .sheet { margin: 0; box-shadow: none; } body { background: #fff; } }
`;
