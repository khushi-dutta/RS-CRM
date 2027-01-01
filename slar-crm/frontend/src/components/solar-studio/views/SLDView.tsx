// =============================================================================
// SLD View — CAD-style Landscape Single-Line Diagram (SVG)
// Modelled on a professional AutoCAD SLD sheet: real equipment photographs
// (DCDB / inverter / ACDB / meters / lightning arrestor), realistic PV module
// tables with circled string numbers, thin colour-coded cable runs with size
// tags, earthing runs, and a full title strip (key plan, notes, legends,
// summary, approval status, revision table, project / client / vendor block).
// All ratings/materials are computed from the live design store per
// CEA 2013 / IEC 62446 / IS 732 / IS 3043 / IEC 60269-6 conventions.
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { useEffect, useMemo, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { jsPDF } from 'jspdf';
import { svg2pdf } from 'svg2pdf.js';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE } from '../store/designStore';
import { acBreakerType, dcSystemVoltage, sizeAcBreaker } from '../../../utils/sld-calculator';
import { cableLabel } from '../engine/AcCableSizing';
import { getEngineeringStudy, type AcPlan, type DcPlan } from '../engine/UnifiedBOMEngine';

import type { ModuleSpec, InverterSpec, DesignInverter } from '../store/types';
import {
  toStringSources,
  buildProjectTotals,
  buildInverterScope,
  buildArraySummary,
  buildStringElectricals,
  validateStringVoltages,
  layoutPanels,
  computeArrayGroupLayout,
  arrayGroupHeight,
  type StringSource,
  type ArrayGroupLayoutOptions,
} from './sldModel';
import {
  lightningArrestorPhoto,
  dcdbPhoto,
  inverterPhoto,
  solarMeterPhoto,
  lotoBoxPhoto,
  netMeterPhoto,
  acdbPhoto,
} from './sldPhotoAssets';

// ─── Engineering helpers ─────────────────────────────────────────────────────

interface InverterCalc {
  inv: DesignInverter;
  invSpec: InverterSpec;
  modSpec: ModuleSpec;
  totalStrings: number;
  totalModules: number;
  /** Per-string SOURCE data ({ id, moduleCount, mpptId }); carries NO voltages.
   *  Electrical figures are derived on demand via `calculateElectrical`. */
  strings: StringSource[];
  stringIsc: number;
  stringImpp: number;
  arrayKwp: number;
  arrayDcCurrent: number;   // nominal combined Impp
  acNominalA: number;       // nominal AC current
  dcDevices: ReturnType<DcPlan['devicesFor']>;
  dcStringCable: string;
  dcMainCable: { text: string; kind: string };
  acBox: AcPlan['boxes'][string];
}

/** One displayed array group: the module count of each of its strings. */
interface ArrayGroup {
  stringSizes: number[];
  stringStart: number;      // 1-based number of its first string
}

interface SldData {
  ac: AcPlan;
  calcs: InverterCalc[];
  systemKwp: number;
  totalModules: number;
  totalStrings: number;
  totalInverterKw: number;
  isThree: boolean;
  laRequired: boolean;
  earthPits: number;
  /** The currently-selected inverter's calc — drives the single drawn sheet.
   *  (Replaces the old `primary = calcs[0]`; selection comes from `selectedInverter`.) */
  selectedCalc: InverterCalc;
  /** The clamped index of `selectedCalc` within `calcs`. Kept alongside
   *  `selectedCalc` so the drawn scope label ("INVERTER-03") stays consistent
   *  with the selector ("INVERTER 3 of 66"). */
  selectedIndex: number;
  tiltText: string;
  orientText: string;
  tableText: string;
  arrays: ArrayGroup[];
}

/**
 * Index-INDEPENDENT sheet inputs — everything that does NOT change with which
 * inverter is selected: the full per-inverter `calcs` list, the whole-project
 * totals, and the mounting summary text. `buildSheetData(base, index)` combines
 * this with a chosen index to produce the per-sheet {@link SldData}. Computing
 * this once and re-deriving per index is what lets the live render and the
 * multi-page export share the exact same per-sheet derivation.
 */
interface SldBase {
  ac: AcPlan;
  calcs: InverterCalc[];
  systemKwp: number;
  totalModules: number;
  totalStrings: number;
  totalInverterKw: number;
  laRequired: boolean;
  earthPits: number;
  tiltText: string;
  orientText: string;
  tableText: string;
}

/**
 * `buildSheetData(base, index)` — derive the per-sheet {@link SldData} for an
 * ARBITRARY inverter index from the index-independent {@link SldBase}. The index
 * is clamped into range so the function is total. The live memo calls it with
 * `selectedInverter`; the "Export All" loop calls it with every index
 * `0..calcs.length-1`, so on-screen selection never affects the exported sheets.
 *
 * Pure w.r.t. `base` + `index` — no React, no DOM, no store access.
 */
function buildSheetData(base: SldBase, index: number): SldData {
  const selectedIndex = Math.min(Math.max(0, index), base.calcs.length - 1);
  const selectedCalc = base.calcs[selectedIndex];
  const isThree = (selectedCalc.invSpec.phase || '').includes('Three');

  // Split the selected inverter's strings into two displayed array groups
  // (matching the reference sheet layout). One group when only one string.
  const sizes = selectedCalc.inv.strings.map(s => s.moduleIds.length);
  const half = Math.ceil(sizes.length / 2);
  const arrays: ArrayGroup[] =
    sizes.length > 1
      ? [
          { stringSizes: sizes.slice(0, half), stringStart: 1 },
          { stringSizes: sizes.slice(half), stringStart: half + 1 },
        ]
      : [{ stringSizes: sizes, stringStart: 1 }];

  return {
    ac: base.ac,
    calcs: base.calcs,
    systemKwp: base.systemKwp,
    totalModules: base.totalModules,
    totalStrings: base.totalStrings,
    totalInverterKw: base.totalInverterKw,
    isThree,
    laRequired: base.laRequired,
    earthPits: base.earthPits,
    selectedCalc,
    selectedIndex,
    tiltText: base.tiltText,
    orientText: base.orientText,
    tableText: base.tableText,
    arrays,
  };
}

/**
 * A single, standalone SLD sheet as a serializable `<svg>` — the SAME children
 * the live render uses, wrapped in an `<svg viewBox="0 0 2380 1684">`. Used by
 * "Export All" to render each inverter's sheet offscreen via
 * `renderToStaticMarkup`, so export does not depend on the visible selection.
 */
function SldSheet({ data, projectName }: { data: SldData; projectName: string }) {
  return (
    <svg
      viewBox="0 0 2380 1684"
      preserveAspectRatio="xMidYMid meet"
      xmlns="http://www.w3.org/2000/svg"
      xmlnsXlink="http://www.w3.org/1999/xlink"
      fontFamily="Arial, Helvetica, sans-serif"
    >
      <SldDefs />
      <DrawingFrame />
      <MainDiagram data={data} />
      <TitleStrip data={data} projectName={projectName} />
      <BottomTitleBar data={data} />
    </svg>
  );
}

// =============================================================================

export default function SLDView() {
  const store = useStudioStore();

  // Index into `calcs` selecting which inverter's sheet is drawn. Every inverter
  // with strings is a first-class sheet; selection drives the diagram body,
  // DCDB label, DC/AC cable tags, and the inverter photo.
  const [selectedInverter, setSelectedInverter] = useState(0);

  // Export-in-progress indicator: { current, total } while "Export All PDF" is
  // running, otherwise null. Drives the progress text and disables the export
  // buttons so a second export cannot be launched mid-run.
  const [exportProgress, setExportProgress] = useState<{ current: number; total: number } | null>(null);

  // ── Index-INDEPENDENT base ─────────────────────────────────────────────────
  // All per-inverter `calcs` plus the whole-project totals and the mounting
  // summary text — none of which depend on which inverter is selected. Computed
  // ONCE here; `buildSheetData(base, index)` (a pure module-level helper) then
  // derives the per-sheet `SldData` for ANY index. This lets both the live memo
  // (using `selectedInverter`) and the export loop (iterating 0..N-1) share the
  // exact same per-sheet derivation.
  const base = useMemo<SldBase | null>(() => {
    const inverters = store.inverters.filter(i => i.strings.length > 0);
    if (inverters.length === 0) return null;

    const { ac, dc } = getEngineeringStudy(useDesignStore.getState());
    if (!ac || !dc) return null;
    const { stringCable } = dc;
    const dcStringCable = `${stringCable.sizeMm2} SQMM (VD: ${stringCable.voltageDropPct.toFixed(2)}% @ ${stringCable.lengthM}m)`;

    const calcs: InverterCalc[] = [];

    for (const inv of inverters) {
      const invSpec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
      if (!invSpec) continue;

      // Resolve the module spec used by this inverter's strings.
      let modSpec: ModuleSpec =
        MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) || MODULE_DATABASE[0];
      for (const sa of store.subArrays) {
        if (inv.strings.some(s => s.moduleIds.some(id => sa.modules.find(m => m.id === id)))) {
          modSpec = MODULE_DATABASE.find(ms => ms.id === sa.moduleSpecId) || modSpec;
          break;
        }
      }

      const totalStrings = inv.strings.length;
      const totalModules = inv.strings.reduce((a, s) => a + s.moduleIds.length, 0);

      // Carry per-string SOURCE data only. Electrical figures (Voc/Vmpp) are
      // derived on demand from each string's ACTUAL module count via
      // `calculateElectrical`, never from an averaged modulesPerString.
      const strings = toStringSources(inv);
      const stringIsc = modSpec.isc;
      const stringImpp = modSpec.impp;

      const arrayKwp = (modSpec.wattage * totalModules) / 1000;
      const arrayDcCurrent = stringImpp * totalStrings;

      const isThree = (invSpec.phase || '').includes('Three');
      const acNominalA = isThree
        ? (invSpec.capacityKw * 1000) / (Math.sqrt(3) * 400 * 0.98)
        : (invSpec.capacityKw * 1000) / (230 * 0.98);

      const stringsPerUnit = Math.ceil(totalStrings / (inv.quantity || 1));
      const mainCable = dc.mainCableFor(invSpec, stringsPerUnit, totalModules / totalStrings || 14);
      const dcMainCable = mainCable
        ? { text: `${cableLabel(mainCable.runs, mainCable.sizeMm2, 'SQMM')} (VD: ${mainCable.voltageDropPercent.toFixed(2)}% @ ${mainCable.lengthM}m)`, kind: 'DC CABLE' }
        : { text: `${stringCable.sizeMm2} SQMM`, kind: 'EACH STRING' };

      // The AC side is the parts list's own. Until every panel is wired, that list
      // can hold another inverter than this one, which is then sized the same way.
      const ownBreaker = sizeAcBreaker(acNominalA, ac.tail.ratedCurrentA);
      const acBox = ac.boxes[invSpec.id] ?? {
        ...ownBreaker, type: acBreakerType(ownBreaker.ratingA), rccb: `${ownBreaker.ratingA}A, 300mA, ${isThree ? '4-pole' : '2-pole'}`,
      };

      calcs.push({
        inv, invSpec, modSpec,
        totalStrings, totalModules, strings,
        stringIsc, stringImpp,
        arrayKwp, arrayDcCurrent, acNominalA,
        dcDevices: dc.devicesFor(invSpec, stringsPerUnit),
        dcStringCable, dcMainCable, acBox,
      });
    }

    if (calcs.length === 0) return null;

    // Whole-project totals as an explicit, distinct object (never conflated with
    // a single inverter's scope).
    const { systemKwp, totalModules, totalStrings, totalInverterKw } =
      buildProjectTotals(calcs);

    const laRequired = systemKwp >= 5;            // rooftop LA per IS/IEC 62305
    const earthPits = laRequired ? 3 : 2;          // DC, AC (+ LA)

    // Mounting summary from sub-arrays (index-independent).
    const tilts = Array.from(new Set(store.subArrays.map(s => Math.round(s.tilt))));
    const orientations = Array.from(new Set(store.subArrays.map(s => s.orientation)));
    const tiltText = tilts.length ? `${tilts.join(' / ')}°` : '—';
    const orientText =
      orientations.length > 1 ? 'MIX' : (orientations[0] || '—').toString().toUpperCase();
    const firstSa = store.subArrays[0];
    const tableText = firstSa
      ? `TABLE ${firstSa.tableCols}C x ${firstSa.tableRows}R`
      : 'TABLE —';

    return {
      ac, calcs, systemKwp, totalModules, totalStrings, totalInverterKw,
      laRequired, earthPits, tiltText, orientText, tableText,
    };
  }, [store.inverters, store.subArrays, store.projectConfig, store.roofs]);

  // The live sheet for the currently-selected inverter — derived from `base` via
  // the SAME `buildSheetData` helper the export loop uses.
  const data = useMemo<SldData | null>(
    () => (base ? buildSheetData(base, selectedInverter) : null),
    [base, selectedInverter],
  );

  // Reset the selection to the first inverter whenever the number of inverters
  // with strings changes, so the selected index never points out of range.
  const inverterCount = base?.calcs.length ?? 0;
  useEffect(() => {
    setSelectedInverter(prev => (prev > inverterCount - 1 ? 0 : prev));
  }, [inverterCount]);

  const handleExport = () => {
    const svgEl = document.getElementById('sld-svg');
    if (!svgEl) return;
    const svgData = new XMLSerializer().serializeToString(svgEl);
    const blob = new Blob([svgData], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SLD_${store.projectName || 'design'}_${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * "Export All PDF" — produce ONE PDF page per inverter with strings using
   * `jspdf` + `svg2pdf.js`. The page count always equals the number of inverters
   * with strings (`base.calcs.length`), independent of the on-screen selection.
   *
   * Memory strategy: a strict render → add-page → discard loop holding AT MOST
   * ONE SVG in memory at a time. Each iteration builds the sheet's SVG string via
   * `renderToStaticMarkup`, parses it to a DOM element, embeds it with `svg2pdf`,
   * then lets the element/string go out of scope before the next iteration. No
   * array of all SVGs is ever retained, so peak memory stays roughly flat
   * regardless of page count. A yield between pages keeps the UI responsive.
   */
  const handleExportAll = async () => {
    if (!base || base.calcs.length === 0) return;   // guard: nothing to export
    if (exportProgress) return;                       // already running

    const total = base.calcs.length;

    // A4 landscape in points. The sheet's own viewBox (2380 × 1684) is scaled to
    // fit this page below via the svg2pdf width/height options.
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    // Fit the 2380×1684 sheet into the page preserving aspect ratio, centered.
    const SHEET_W = 2380;
    const SHEET_H = 1684;
    const scale = Math.min(pageW / SHEET_W, pageH / SHEET_H);
    const drawW = SHEET_W * scale;
    const drawH = SHEET_H * scale;
    const offsetX = (pageW - drawW) / 2;
    const offsetY = (pageH - drawH) / 2;

    setExportProgress({ current: 0, total });
    // Let React paint the progress indicator before the (blocking) render work.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

    try {
      for (let i = 0; i < total; i++) {
        setExportProgress({ current: i + 1, total });

        // Build exactly ONE sheet's SVG at a time (render → embed → discard).
        const sheetData = buildSheetData(base, i);
        const svgString = renderToStaticMarkup(
          <SldSheet data={sheetData} projectName={store.projectName || 'design'} />,
        );
        const svgElement = new DOMParser()
          .parseFromString(svgString, 'image/svg+xml')
          .documentElement;

        await svg2pdf(svgElement as unknown as Element, doc, {
          x: offsetX,
          y: offsetY,
          width: drawW,
          height: drawH,
        });

        if (i < total - 1) doc.addPage();

        // Yield so the discarded SVG can be collected and the UI stays
        // responsive across hundreds of pages. (svgString / svgElement fall out
        // of scope on the next iteration — no array of SVGs is retained.)
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      }

      doc.save(`SLD_${store.projectName || 'design'}_ALL_${Date.now()}.pdf`);
    } finally {
      setExportProgress(null);
    }
  };

  const isExporting = exportProgress !== null;

  return (
    <div className="studio-canvas-area" style={{ background: '#0f1117', overflow: 'auto' }}>
      <div style={{ position: 'absolute', top: 12, right: 12, maxWidth: 'calc(100% - 24px)', zIndex: 30, display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, alignItems: 'center' }}>
        {data && data.calcs.length > 1 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '4px 6px',
              maxWidth: '100%',
              boxSizing: 'border-box',
            }}
          >
            <button
              className="topbar-action-btn"
              aria-label="Previous inverter"
              disabled={selectedInverter <= 0}
              onClick={() => setSelectedInverter(i => Math.max(0, i - 1))}
              style={{ padding: '2px 8px', opacity: selectedInverter <= 0 ? 0.4 : 1 }}
            >
              ◀
            </button>
            <span style={{ color: '#e2e8f0', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>
              INVERTER {selectedInverter + 1} of {data.calcs.length}
            </span>
            <button
              className="topbar-action-btn"
              aria-label="Next inverter"
              disabled={selectedInverter >= data.calcs.length - 1}
              onClick={() => setSelectedInverter(i => Math.min(data.calcs.length - 1, i + 1))}
              style={{ padding: '2px 8px', opacity: selectedInverter >= data.calcs.length - 1 ? 0.4 : 1 }}
            >
              ▶
            </button>
            <select
              aria-label="Jump to inverter"
              value={selectedInverter}
              onChange={e => setSelectedInverter(Number(e.target.value))}
              style={{
                background: '#0f172a',
                color: '#e2e8f0',
                border: '1px solid #334155',
                borderRadius: 4,
                fontSize: 12,
                padding: '3px 4px',
                maxWidth: 320,
                minWidth: 0,
                flexShrink: 1,
              }}
            >
              {data.calcs.map((calc, i) => {
                const scope = buildInverterScope(calc, i);
                return (
                  <option key={i} value={i}>
                    {scope.inverterLabel} — {scope.modules} modules, {scope.strings} strings,{' '}
                    {scope.arrayKwp.toFixed(1)} kWp
                  </option>
                );
              })}
            </select>
          </div>
        )}
        {exportProgress && (
          <span
            role="status"
            aria-live="polite"
            style={{
              color: '#fbbf24',
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '5px 10px',
            }}
          >
            Generating sheet {exportProgress.current} of {exportProgress.total}…
          </span>
        )}
        {data && data.calcs.length > 1 && (
          <button
            className="topbar-action-btn"
            onClick={handleExportAll}
            disabled={isExporting}
            style={{
              background: '#2563eb',
              color: '#fff',
              opacity: isExporting ? 0.5 : 1,
              cursor: isExporting ? 'default' : 'pointer',
            }}
          >
            🧾 Export All PDF
          </button>
        )}
        <button
          className="topbar-action-btn"
          onClick={handleExport}
          disabled={isExporting}
          style={{ opacity: isExporting ? 0.5 : 1, cursor: isExporting ? 'default' : 'pointer' }}
        >
          📥 Export SVG
        </button>
      </div>

      {!data ? (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          height: '100%', color: '#64748b', fontSize: 14,
        }}>
          No inverters/strings placed. Add an inverter and string the modules to generate the SLD.
        </div>
      ) : (
        <svg
          id="sld-svg"
          width="100%"
          viewBox="0 0 2380 1684"
          preserveAspectRatio="xMidYMid meet"
          style={{ background: 'white', display: 'block', minHeight: '100%' }}
          xmlns="http://www.w3.org/2000/svg"
          xmlnsXlink="http://www.w3.org/1999/xlink"
          fontFamily="Arial, Helvetica, sans-serif"
        >
          <SldDefs />
          <DrawingFrame />
          <MainDiagram data={data} />
          <TitleStrip data={data} projectName={store.projectName} />
          <BottomTitleBar data={data} />
        </svg>
      )}
    </div>
  );
}

// =============================================================================
// Shared defs — PV cell pattern, earth symbol, hatches
// =============================================================================

function SldDefs() {
  return (
    <defs>
      {/* PV module cell texture */}
      <pattern id="pv-cells" width="7" height="8" patternUnits="userSpaceOnUse">
        <rect width="7" height="8" fill="#1e3d8f" />
        <path d="M0 0 H7 M0 4 H7" stroke="#4f74d9" strokeWidth="0.55" />
        <path d="M0 0 V8 M3.5 0 V8" stroke="#4f74d9" strokeWidth="0.55" />
      </pattern>

      {/* Earth / ground */}
      <g id="sym-earth">
        <line x1="0" y1="-9" x2="0" y2="0" stroke="#16a34a" strokeWidth="1.6" />
        <line x1="-9" y1="0" x2="9" y2="0" stroke="#16a34a" strokeWidth="1.8" />
        <line x1="-6" y1="3.5" x2="6" y2="3.5" stroke="#16a34a" strokeWidth="1.5" />
        <line x1="-3" y1="7" x2="3" y2="7" stroke="#16a34a" strokeWidth="1.3" />
      </g>

      {/* Earth pit — hatched circle with rod */}
      <g id="sym-earthpit">
        <circle cx="0" cy="0" r="16" fill="none" stroke="#16a34a" strokeWidth="1.6" />
        <path d="M-11 -11 L11 11 M-14 -4 L4 14 M-4 -14 L14 4" stroke="#16a34a" strokeWidth="0.9" />
        <line x1="0" y1="-30" x2="0" y2="-16" stroke="#16a34a" strokeWidth="1.6" />
      </g>

      <marker id="sld-arrow" markerWidth="9" markerHeight="9" refX="7" refY="3" orient="auto">
        <polygon points="0 0, 8 3, 0 6" fill="#334155" />
      </marker>
    </defs>
  );
}

// =============================================================================
// Sheet frame
// =============================================================================

function DrawingFrame() {
  return (
    <g>
      <rect x="0" y="0" width="2380" height="1684" fill="white" />
      <rect x="14" y="14" width="2352" height="1656" fill="none" stroke="#111" strokeWidth="2.2" />
      <rect x="22" y="22" width="2336" height="1640" fill="none" stroke="#111" strokeWidth="0.8" />
    </g>
  );
}

// ─── Small primitives ────────────────────────────────────────────────────────

function Wire({ d, color, width = 1.7, dash }: { d: string; color: string; width?: number; dash?: string }) {
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeDasharray={dash} />;
}

function Tag({ x, y, text, size = 13, anchor = 'middle', bold = false, color = '#111' }: {
  x: number; y: number; text: string; size?: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; color?: string;
}) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={size} fontStyle="italic"
      fontWeight={bold ? 'bold' : 'normal'} fill={color}>
      {text}
    </text>
  );
}

function VTag({ x, y, text, size = 12 }: { x: number; y: number; text: string; size?: number }) {
  return (
    <text x={x} y={y} textAnchor="middle" fontSize={size} fontStyle="italic" fill="#111"
      transform={`rotate(-90 ${x} ${y})`}>
      {text}
    </text>
  );
}

/** A cable label as short lines that end at `y`, for the narrow gaps between two pieces of equipment. */
function CableTag({ x, y, cable, kind }: { x: number; y: number; cable: string; kind: string }) {
  const [size, drop] = cable.split(' (');
  const lines = [size, drop?.replace(')', ''), kind].filter(Boolean) as string[];
  return (
    <>
      {lines.map((line, i) => (
        <Tag key={i} x={x} y={y - (lines.length - 1 - i) * 13} text={line} size={11} bold />
      ))}
    </>
  );
}

/** The AC cables as the parts list has them, such as "2 × 4 CORE 95 SQMM" */
function acCableTexts({ tail, main }: AcPlan, isThree: boolean) {
  const size = (cable: { runs: number; sizeMm2: number }) =>
    `${cable.runs > 1 ? `${cable.runs} × ` : ''}${isThree ? 4 : 3} CORE ${cable.sizeMm2} SQMM`;
  return {
    tail: size(tail), tailDrop: `(VD: ${tail.voltageDropPct.toFixed(2)}% @ ${tail.lengthM}m)`,
    main: size(main.cable), mainDrop: `(VD: ${main.cable.voltageDrop.voltageDropPct.toFixed(2)}% @ ${main.lengthM}m)`,
  };
}

const tripText = ({ ratingA, tripA }: { ratingA: number; tripA: number }) => (tripA < ratingA ? `, SET TO ${tripA}A` : '');

/** Splits a text near its middle when it is longer than the space for it. */
function fitLines(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const middle = text.length / 2;
  const spaces = [...text].flatMap((c, i) => (c === ' ' ? [i] : []));
  if (!spaces.length) return [text];
  const at = spaces.reduce((best, i) => (Math.abs(i - middle) < Math.abs(best - middle) ? i : best));
  return [text.slice(0, at), text.slice(at + 1)];
}

/** A real photograph with a hairline frame and an italic label above/below. */
function Photo({ href, x, y, w, h, label, labelPos = 'top', labelSize = 15 }: {
  href: string; x: number; y: number; w: number; h: number;
  label?: string[]; labelPos?: 'top' | 'bottom'; labelSize?: number;
}) {
  return (
    <g>
      <image href={href} x={x} y={y} width={w} height={h} preserveAspectRatio="xMidYMid meet" />
      <rect x={x} y={y} width={w} height={h} fill="none" stroke="#94a3b8" strokeWidth="0.6" />
      {label?.map((line, i) => (
        <text
          key={i}
          x={x + w / 2}
          y={labelPos === 'top' ? y - 10 - (label.length - 1 - i) * 19 : y + h + 19 + i * 19}
          textAnchor="middle" fontSize={labelSize} fontStyle="italic" fontWeight="bold" fill="#111"
        >
          {line}
        </text>
      ))}
    </g>
  );
}

// =============================================================================
// PV ARRAY — realistic module tables with circled string numbers
// =============================================================================

const PANEL_W = 15;
const PANEL_H = 40;
const PANEL_GAP = 1.6;
const GROUP_GAP = 7;          // extra gap every 4 panels (separate tables)

/** Vertical gap between wrapped rows of panels (px). */
const PANEL_ROW_GAP = 8;

/** Panels per row before a string wraps onto the next row. */
const PANELS_PER_ROW = 16;

/**
 * Shared panel-grid + array-box geometry. `PanelString`, `ArrayGroupBlock`, and
 * `MainDiagram` all derive their layout from THIS one object (via `layoutPanels`
 * / `computeArrayGroupLayout` / `arrayGroupHeight`) so the drawn rectangles, the
 * box height, and the DC-run placement always agree — no averaging, no
 * `min(size, 16)` truncation anywhere.
 */
const ARRAY_LAYOUT_OPTS: ArrayGroupLayoutOptions = {
  panelWidth: PANEL_W,
  panelHeight: PANEL_H,
  panelGap: PANEL_GAP,
  groupGap: GROUP_GAP,
  groupSize: 4,
  rowGap: PANEL_ROW_GAP,
  colsPerRow: PANELS_PER_ROW,
  headerSpace: 46,
  stringGap: 18,
  bottomPad: 34,
  leftMargin: 46,
  rightMargin: 76,
  minWidth: 300,
};

/**
 * One string of PV modules drawn as table(s) of portrait panels. Every panel is
 * drawn (no truncation): the layout helper wraps panels beyond `colsPerRow` onto
 * subsequent rows so the drawn rectangle count always equals `count`. A small
 * "= N" label restates the exact total for quick verification.
 */
function PanelString({ x, y, count }: { x: number; y: number; count: number }) {
  const layout = layoutPanels(count, PANELS_PER_ROW, ARRAY_LAYOUT_OPTS);
  return (
    <g transform={`translate(${x}, ${y})`}>
      {layout.positions.map((p) => (
        <g key={p.index} transform={`translate(${p.x}, ${p.y})`}>
          <rect x="0" y="0" width={PANEL_W} height={PANEL_H} fill="url(#pv-cells)" stroke="#0b1f4d" strokeWidth="0.9" />
        </g>
      ))}
      <text x={layout.width + 6} y={PANEL_H / 2 + 4} fontSize="11" fontStyle="italic" fill="#334155">
        = {count}
      </text>
    </g>
  );
}

function ArrayGroupBlock({ calc, group, index, x, y }: {
  calc: InverterCalc; group: ArrayGroup; index: number; x: number; y: number;
}) {
  const { modSpec } = calc;
  const moduleName = `${modSpec.brand} ${modSpec.model}`.toUpperCase();
  const stringCount = group.stringSizes.length;

  // Derive per-string rows and the box dimensions from the ACTUAL module counts
  // and the wrapped row layout — NO averaging, NO `min(size, 16)` truncation. A
  // string of >16 modules occupies its true `rowCount` rows and the box grows to
  // contain every drawn panel. `MainDiagram` uses the SAME helper for DC-run
  // placement, so the box heights always agree.
  const groupLayout = computeArrayGroupLayout(group.stringSizes, ARRAY_LAYOUT_OPTS);
  const { boxW, boxH } = groupLayout;
  const panels = group.stringSizes.reduce((a, b) => a + b, 0);

  const leftMargin = ARRAY_LAYOUT_OPTS.leftMargin ?? 46;

  // First string's first-row width — used to place the circled string number and
  // take-off wires to the RIGHT of a full row (colCount up to 16), per string.
  const firstRowWidth = (size: number) =>
    layoutPanels(Math.min(size, PANELS_PER_ROW), PANELS_PER_ROW, ARRAY_LAYOUT_OPTS).width;

  return (
    <g transform={`translate(${x}, ${y})`}>
      <text x={boxW / 2} y="-16" textAnchor="middle" fontSize="24" fontStyle="italic" fontWeight="bold" fill="#111">
        ARRAY - {index + 1}
      </text>
      <rect x="0" y="0" width={boxW} height={boxH} fill="white" stroke="#111" strokeWidth="1.1" />

      <text x="12" y="22" fontSize="12" fontStyle="italic" fontWeight="bold" fill="#111">
        TOTAL STRING : {stringCount}
      </text>
      <text x={boxW - 12} y="22" textAnchor="end" fontSize="12" fontStyle="italic" fill="#111">
        {panels} PANELS
      </text>

      {/* Module name inside the box, made smaller when it is long */}
      <text x="12" y="38" fontSize={Math.min(12, (boxW - 24) / (moduleName.length * 0.64))} fontStyle="italic" fill="#111">
        {moduleName}
      </text>

      {groupLayout.strings.map((sl, i) => {
        const sy = sl.y;
        const stringNo = group.stringStart + i;
        const rowW = firstRowWidth(sl.size);
        const stringObj = calc.inv.strings[group.stringStart - 1 + i];
        const mpptIndex = stringObj ? stringObj.mpptIndex : 0;
        return (
          <g key={i}>
            <PanelString x={leftMargin} y={sy} count={sl.size} />
            {/* circled string number, to the right of the string's first row */}
            <circle cx={leftMargin + rowW + 30} cy={sy + PANEL_H / 2} r="14" fill="white" stroke="#16a34a" strokeWidth="1.6" />
            <text x={leftMargin + rowW + 30} y={sy + PANEL_H / 2 - 6} textAnchor="middle" fontSize="7" fill="#16a34a">STRING</text>
            <text x={leftMargin + rowW + 30} y={sy + PANEL_H / 2 + 8} textAnchor="middle" fontSize="12" fontWeight="bold" fill="#16a34a">
              {stringNo}
            </text>
            <text x={leftMargin + rowW + 30} y={sy + PANEL_H / 2 + 26} textAnchor="middle" fontSize="9.5" fontWeight="bold" fill="#475569">
              MPPT {mpptIndex + 1}
            </text>
            {/* string +/− take-off to the left bus */}
            <Wire d={`M ${leftMargin} ${sy + PANEL_H - 6} H 30`} color="#dc2626" width={1.3} />
            <Wire d={`M ${leftMargin} ${sy + PANEL_H - 1} H 24`} color="#2563eb" width={1.3} />
          </g>
        );
      })}

      {/* vertical +/− buses down the left inside edge, exiting bottom */}
      <Wire d={`M 30 ${46 + PANEL_H - 6} V ${boxH + 14}`} color="#dc2626" width={1.3} />
      <Wire d={`M 24 ${46 + PANEL_H - 1} V ${boxH + 20}`} color="#2563eb" width={1.3} />
    </g>
  );
}

// =============================================================================
// Main diagram
// =============================================================================

function MainDiagram({ data }: { data: SldData }) {
  const { ac, selectedCalc, selectedIndex, arrays, isThree, laRequired } = data;
  const { acBox, dcDevices } = selectedCalc;
  const acCables = acCableTexts(ac, isThree);
  const dcWays = Math.ceil(selectedCalc.totalStrings / 2) * 2; // as in the parts list
  const dcRating = dcSystemVoltage(selectedCalc.invSpec.maxInputVoltage);

  // Per-inverter scope descriptor — this sheet depicts ONE inverter's scope.
  // Uses the SAME clamped index that drives the selector ("INVERTER 3 of 66"),
  // so the drawn label ("INVERTER-03") stays consistent with the selection.
  const scope = buildInverterScope(selectedCalc, selectedIndex);

  // Layout anchors
  const a1x = 150, a1y = 140;
  const a2x = 560, a2y = 140;
  const arr1 = arrays[0];
  const arr2 = arrays[1];

  // Box heights derived from ACTUAL per-string counts via the SAME layout helper
  // `ArrayGroupBlock` draws with (no uniform `rowGap`, no averaging), so ARRAY-2
  // and the DC runs are placed clear of the (possibly wrapped) arrays.
  const box1H = arrayGroupHeight(arr1.stringSizes, ARRAY_LAYOUT_OPTS);
  const box2H = arr2 ? arrayGroupHeight(arr2.stringSizes, ARRAY_LAYOUT_OPTS) : 0;

  const dcRunY = Math.max(a1y + box1H, a2y + box2H) + 70;   // horizontal DC run level

  const laX = 1060, laY = 330;
  const dcdbX = 950, eqY = 620;      // photo top-left anchors
  const invX = 1230;
  const acdbX = 1540;

  const botY = 1130;                  // bottom equipment row (photo top edge)
  const mbX = 1734, mbY = 905;        // main breaker, on the run from the ACDB down to the meter
  const gridX = 210, netX = 420, elcbX = 700, ltX = 950, lotoX = 1300, smX = 1560;

  const acColors = isThree ? ['#dc2626', '#eab308', '#2563eb', '#111827'] : ['#dc2626', '#111827'];

  return (
    <g>
      {/* ── PER-INVERTER SCOPE HEADER ──────────────────────────────────────
          Drawn INSIDE the SVG (part of the exported sheet). Makes explicit that
          this sheet depicts a SINGLE inverter's scope, using that inverter's OWN
          totals — never the whole-project totals. */}
      <g>
        <rect x="150" y="36" width="1000" height="46" fill="#ecfdf5" stroke="#16a34a" strokeWidth="1.6" />
        <text x="166" y="66" fontSize="22" fontWeight="bold" fill="#111">
          {`SLD FOR ${scope.inverterLabel} — PV Modules: ${scope.modules}, Strings: ${scope.strings}, DC Capacity: ${scope.arrayKwp.toFixed(2)} kWp`}
        </text>
      </g>

      {/* ── ARRAYS ─────────────────────────────────────────────────────── */}
      <Tag x={34} y={a1y + 40} text="GI" size={15} bold anchor="start" />
      <Tag x={34} y={a1y + 60} text="MOUNTING" size={15} bold anchor="start" />
      <Tag x={34} y={a1y + 80} text="STRUCTURE" size={15} bold anchor="start" />
      <ArrayGroupBlock calc={selectedCalc} group={arr1} index={0} x={a1x} y={a1y} />
      {arr2 && (
        <>
          <ArrayGroupBlock calc={selectedCalc} group={arr2} index={1} x={a2x} y={a2y} />
          <Tag x={a2x + 460} y={a2y - 40} text="GI MOUNTING" size={15} bold anchor="start" />
          <Tag x={a2x + 460} y={a2y - 20} text="STRUCTURE" size={15} bold anchor="start" />
          <Wire d={`M ${a2x + 452} ${a2y - 34} L ${a2x + 380} ${a2y + 30}`} color="#334155" width={0.8} />
        </>
      )}

      {/* ── Array summary box ──────────────────────────────────────────────
          Enumerates each string's ACTUAL panel count from `buildArraySummary`
          (the single source of truth — no `arr.stringSizes[0]` first-string
          assumption). Each array line is a compact bracket list of the real
          per-string `moduleIds.length` values, e.g. "ARRAY 1 = [22, 22, 18]",
          so the written summary is accurate for every string, uniform or not.
          The box height grows with the number of lines so nothing overflows. */}
      {(() => {
        const summary = buildArraySummary(selectedCalc.inv);
        const startY = 28;      // baseline of the first line
        const step = 24;        // vertical distance between lines
        // Line 0: TOTAL ARRAY, Line 1: TOTAL STRING, then one line per group.
        const lineCount = 2 + summary.groups.length;
        const lastY = startY + (lineCount - 1) * step;
        const boxH = lastY + 14;

        return (
          <g transform="translate(1290, 150)">
            <rect x="0" y="0" width="470" height={boxH} fill="white" stroke="#16a34a" strokeWidth="1.4" />
            <text x="16" y={startY} fontSize="17" fontStyle="italic" fontWeight="bold" fill="#111">
              TOTAL ARRAY = {arrays.length}
            </text>
            <text x="16" y={startY + step} fontSize="15" fontStyle="italic" fill="#111">
              TOTAL STRING = {selectedCalc.totalStrings}
            </text>
            {summary.groups.map((group, gi) => (
              <text
                key={gi}
                x="16"
                y={startY + (2 + gi) * step}
                fontSize="15"
                fontStyle="italic"
                fill="#111"
              >
                ARRAY {gi + 1} = [{group.map((s) => s.actualPanelCount).join(', ')}] PANELS
              </text>
            ))}
          </g>
        );
      })()}

      {/* ── STRING ELECTRICALS box ─────────────────────────────────────────
          Per-string Voc/Vmpp DERIVED ON DEMAND from each string's ACTUAL module
          count via `buildStringElectricals` (voc = modSpec.voc × moduleCount) —
          never an averaged modulesPerString. Shows BOTH the per-string values
          (labeled S01/S02/… by position, matching the circled string numbers)
          AND the honest min–max range. For uniform strings every value is equal
          and the range collapses to the single legacy value. Drawn INSIDE the
          SVG so it is part of the exported sheet. For large string counts the
          per-string enumeration is capped (the range is ALWAYS shown) so the box
          never overflows into the inverter photo below. */}
      {(() => {
        const electricals = buildStringElectricals(selectedCalc.inv, selectedCalc.modSpec);
        const scope = buildInverterScope(selectedCalc, selectedIndex);
        // Round voltages to whole volts (e.g. 913 V) for a clean, readable sheet.
        const fmt = (v: number) => Math.round(v);
        const label = (i: number) => `S${String(i + 1).padStart(2, '0')}`;

        const vocs = electricals.map((e) => e.voc);
        const vmpps = electricals.map((e) => e.vmpp);
        const isc = electricals[0]?.isc ?? selectedCalc.modSpec.isc;
        const impp = electricals[0]?.impp ?? selectedCalc.modSpec.impp;

        // Wrap the per-string entries into fixed-width rows; cap the enumeration
        // for very large inverters (the range line below always shows the full
        // extent, so no information is lost). Real inverters carry only a handful
        // of strings, so 12 covers every practical case fully; beyond that we
        // keep the box short (clear of the equipment row below) and rely on the
        // always-shown range.
        const PER_ROW = 6;
        const MAX_ENUM = 12;
        const capped = electricals.length > MAX_ENUM;
        const shown = capped ? MAX_ENUM : electricals.length;
        const chunk = (entries: string[]) => {
          const rows: string[] = [];
          for (let i = 0; i < entries.length; i += PER_ROW) {
            rows.push(entries.slice(i, i + PER_ROW).join(',  '));
          }
          return rows;
        };
        const vocEntries = electricals.slice(0, shown).map((e, i) => `${label(i)}: ${fmt(e.voc)}`);
        const vmppEntries = electricals.slice(0, shown).map((e, i) => `${label(i)}: ${fmt(e.vmpp)}`);
        const vocRows = chunk(vocEntries);
        const vmppRows = chunk(vmppEntries);
        const moreNote = capped ? `  … (+${electricals.length - shown} more)` : '';

        // Assemble the display lines in order, each with a style flag.
        type Line = { text: string; bold?: boolean; header?: boolean; muted?: boolean; warn?: boolean; ok?: boolean };
        const lines: Line[] = [];
        lines.push({ text: 'Voc (per string, V):', header: true });
        vocRows.forEach((r, i) => lines.push({ text: r + (i === vocRows.length - 1 ? moreNote : '') }));
        lines.push({
          text: `Range: ${fmt(Math.min(...vocs))}–${fmt(Math.max(...vocs))} V`,
          bold: true,
        });
        lines.push({ text: 'Vmpp (per string, V):', header: true });
        vmppRows.forEach((r, i) => lines.push({ text: r + (i === vmppRows.length - 1 ? moreNote : '') }));
        lines.push({
          text: `Range: ${fmt(Math.min(...vmpps))}–${fmt(Math.max(...vmpps))} V`,
          bold: true,
        });
        lines.push({
          text: `Isc: ${isc} A   Impp: ${impp} A  (module-level)`,
          muted: true,
        });

        // ── Per-string cold-Voc / MPPT-window validation ────────────────────
        // Runs PER STRING (never on an average) and flags the SPECIFIC violating
        // string ID(s). Cold Voc uses the same correction as sld-calculator.ts
        // (`voc × (1 + tempCoeffVoc × (Tmin − 25)) × moduleCount`) against the
        // inverter's `maxInputVoltage × 0.95` ceiling; STC Vmpp is checked
        // against the MPPT window (`minMpptVoltage`/`maxMpptVoltage`, with the
        // calculator's `maxInputVoltage × 0.15` / `× 0.9` fallbacks). No site
        // design temperature is carried in the store, so the min ambient
        // temperature defaults to −10 °C (matching sld-calculator.ts); this is
        // noted on the sheet for transparency.
        const validation = validateStringVoltages(
          selectedCalc.inv,
          selectedCalc.modSpec,
          selectedCalc.invSpec,
        );
        // Warning rows are rendered as their own styled lines below the muted
        // Isc/Impp line so the box grows to contain them (no overlap with the
        // equipment row below). Cap the enumeration for very large inverters and
        // summarise the remainder so the box stays a sensible height.
        const MAX_WARN = 8;
        const shownWarnings = validation.warnings.slice(0, MAX_WARN);
        lines.push({
          text: `MPPT window ${Math.round(validation.mpptMin)}–${Math.round(validation.mpptMax)} V · max input ${Math.round(validation.maxInputCeiling)} V (95%) · Tmin ${validation.ambientTempMin}°C`,
          muted: true,
        });
        if (validation.warnings.length === 0) {
          lines.push({ text: '✓ all strings within limits', ok: true });
        } else {
          shownWarnings.forEach((w) => lines.push({ text: `⚠ ${w.message}`, warn: true }));
          if (validation.warnings.length > shownWarnings.length) {
            lines.push({
              text: `⚠ (+${validation.warnings.length - shownWarnings.length} more string warnings)`,
              warn: true,
            });
          }
        }

        const boxW = 470;
        const titleY = 26;
        const startY = 50;   // first content line baseline
        const step = 20;
        const boxH = startY + lines.length * step - step + 16;

        return (
          <g transform="translate(1290, 300)">
            <rect x="0" y="0" width={boxW} height={boxH} fill="white" stroke="#2563eb" strokeWidth="1.4" />
            <rect x="0" y="0" width={boxW} height="34" fill="#eff6ff" stroke="#2563eb" strokeWidth="1.4" />
            <text x="16" y={titleY} fontSize="15" fontWeight="bold" fill="#111">
              STRING ELECTRICALS ({scope.inverterLabel})
            </text>
            {lines.map((ln, i) => (
              <text
                key={i}
                x="16"
                y={startY + i * step}
                fontSize={ln.header ? 12 : 13}
                fontStyle="italic"
                fontWeight={ln.bold || ln.header || ln.warn ? 'bold' : 'normal'}
                fill={
                  ln.warn ? '#dc2626'
                    : ln.ok ? '#16a34a'
                      : ln.muted ? '#64748b'
                        : ln.header ? '#1e3a8a'
                          : '#111'
                }
              >
                {ln.text}
              </text>
            ))}
          </g>
        );
      })()}

      {/* ── LIGHTNING ARRESTOR (photo) ─────────────────────────────────── */}
      {laRequired && (
        <g>
          <Photo href={lightningArrestorPhoto} x={laX} y={laY} w={92} h={146} />
          <Tag x={laX + 100} y={laY + 55} text="LIGHTNING" size={15} bold anchor="start" />
          <Tag x={laX + 100} y={laY + 75} text="ARRESTOR" size={15} bold anchor="start" />
          {/* LA earthing lead — jog right of the DC cable tags, down between
              DCDB and inverter, then left above the bottom row into pit 1 */}
          <Wire d={`M ${laX + 46} ${laY + 146} V 560 H ${invX - 8} V 1040 H 120 V 1385`} color="#16a34a" width={1.4} />
          <Tag x={500} y={1032} text="EARTHING CU CABLE 16SQMM - LA" size={11} />
        </g>
      )}

      {/* ── DC runs: arrays → DCDB ─────────────────────────────────────── */}
      <Wire d={`M ${a1x + 30} ${a1y + box1H + 14} V ${dcRunY} H ${dcdbX - 16}`} color="#dc2626" width={1.4} />
      <Wire d={`M ${a1x + 24} ${a1y + box1H + 20} V ${dcRunY + 6} H ${dcdbX - 16}`} color="#2563eb" width={1.4} />
      {arr2 && (
        <>
          <Wire d={`M ${a2x + 30} ${a2y + box2H + 14} V ${dcRunY - 14} H ${dcdbX - 16}`} color="#dc2626" width={1.4} />
          <Wire d={`M ${a2x + 24} ${a2y + box2H + 20} V ${dcRunY - 8} H ${dcdbX - 16}`} color="#2563eb" width={1.4} />
        </>
      )}
      <Wire d={`M ${dcdbX - 16} ${dcRunY - 14} V ${eqY + 80} H ${dcdbX}`} color="#dc2626" width={1.4} />
      <Wire d={`M ${dcdbX - 22} ${dcRunY + 6} V ${eqY + 92} H ${dcdbX}`} color="#2563eb" width={1.4} />
      <Tag x={(a1x + dcdbX) / 2} y={dcRunY - 22} text={`${selectedCalc.dcStringCable} DC CABLE`} size={14} bold />

      {/* ── DCDB (photo) ───────────────────────────────────────────────── */}
      <Photo
        href={dcdbPhoto} x={dcdbX} y={eqY} w={132} h={182}
        label={[`DCDB ${dcWays} IN ${dcWays} OUT`]}
      />
      <g transform={`translate(${dcdbX}, ${eqY + 200})`}>
        <text x="66" y="0" textAnchor="middle" fontSize="11.5" fontWeight="bold" fill="#1e3a8a">DCDB DETAILS</text>
        <text x="66" y="16" textAnchor="middle" fontSize="10.5" fill="#334155">Enclosure: IP65 Outdoor, UV Resistant</text>
        <text x="66" y="30" textAnchor="middle" fontSize="10.5" fill="#334155">Fuses: {dcDevices.fuseA}A gPV, {dcRating}V DC (IEC 60269-6)</text>
        <text x="66" y="44" textAnchor="middle" fontSize="10.5" fill="#334155">{dcDevices.mainBreaker ? `${dcDevices.mainBreaker.type}: ${dcDevices.mainBreaker.ratingA}A DC, ${dcRating}V, C-curve` : 'No main breaker needed'}</text>
        <text x="66" y="58" textAnchor="middle" fontSize="10.5" fill="#334155">SPD: Type II, {dcRating}V DC, 15kA (IEC 61643-31)</text>
        <text x="66" y="72" textAnchor="middle" fontSize="10.5" fill="#334155">Busbar: {dcRating}V DC, {Math.max(125, dcDevices.isolatorA)}A Rating</text>
      </g>

      {/* DCDB → inverter */}
      <Wire d={`M ${dcdbX + 132} ${eqY + 80} H ${invX}`} color="#dc2626" width={1.4} />
      <Wire d={`M ${dcdbX + 132} ${eqY + 92} H ${invX}`} color="#2563eb" width={1.4} />
      <CableTag x={(dcdbX + 132 + invX) / 2} y={eqY + 50} cable={selectedCalc.dcMainCable.text} kind={selectedCalc.dcMainCable.kind} />
      <Tag x={(dcdbX + 132 + invX) / 2} y={eqY + 66} text={`VIA ${dcDevices.isolatorA}A DC ISOLATOR`} size={11} />

      {/* ── INVERTER (photo) ───────────────────────────────────────────── */}
      <Photo
        href={inverterPhoto} x={invX} y={eqY - 20} w={200} h={202}
        label={[
          `${selectedCalc.invSpec.capacityKw} KW  ${isThree ? '3PH' : '1PH'}`,
          `INVERTER - ${selectedCalc.invSpec.brand.toUpperCase()}`,
        ]}
      />
      <text x={invX + 110} y={eqY + 205} textAnchor="middle" fontSize="11" fontStyle="italic" fill="#334155">
        {selectedCalc.invSpec.model} • {selectedCalc.invSpec.mpptCount} MPPT
      </text>
      {/* Wi-Fi / internet drop (left of the caption text) */}
      <Wire d={`M ${invX + 30} ${eqY + 182} V ${eqY + 320}`} color="#7c3aed" width={1.1} dash="6,4" />
      <VTag x={invX + 18} y={eqY + 280} text="WIFI - INTERNET" size={11} />

      {/* inverter → ACDB */}
      {acColors.map((c, i) => (
        <Wire key={i} d={`M ${invX + 200} ${eqY + 60 + i * 10} H ${acdbX}`} color={c} width={1.4} />
      ))}
      <CableTag x={(invX + 200 + acdbX) / 2} y={eqY + 48} cable={`${acCables.tail} ${acCables.tailDrop}`} kind="CU CABLE" />

      {/* ── ACDB (photo) ───────────────────────────────────────────────── */}
      <Photo
        href={acdbPhoto} x={acdbX} y={eqY + 10} w={118} h={138}
        label={[`ACDB ${isThree ? '3PH' : '1PH'}`]}
      />
      <g transform={`translate(${acdbX}, ${eqY + 160})`}>
        <text x="59" y="0" textAnchor="middle" fontSize="11.5" fontWeight="bold" fill="#1e3a8a">ACDB DETAILS</text>
        <text x="59" y="16" textAnchor="middle" fontSize="10.5" fill="#334155">Enclosure: IP65 Wall-mount</text>
        <text x="59" y="30" textAnchor="middle" fontSize="10.5" fill="#334155">{ac.mainBreaker ? '' : 'MAIN '}{acBox.type}: {acBox.ratingA}A {isThree ? '4P' : '2P'}{tripText(acBox)}</text>
        <text x="59" y="44" textAnchor="middle" fontSize="10.5" fill="#334155">SPD: Type II, {isThree ? '415V' : '240V'} AC, 15kA (IEC 61643-11)</text>
        <text x="59" y="58" textAnchor="middle" fontSize="10.5" fill="#334155">RCCB: {acBox.rccb} (IEC 61008)</text>
        <text x="59" y="72" textAnchor="middle" fontSize="10.5" fill="#334155">Busbar: {isThree ? '415V' : '240V'} AC, {Math.max(63, acBox.ratingA)}A Rating</text>
      </g>

      {/* ── ACDB → SOLAR METER (armoured AC feeder) ────────────────────── */}
      {acColors.map((c, i) => (
        <Wire key={i}
          d={`M ${acdbX + 118} ${eqY + 50 + i * 10} H ${smX + 250 + i * 8} V ${botY + 24 + i * 8} H ${smX + 170}`}
          color={c} width={1.4} />
      ))}
      {ac.mainBreaker && (
        <g>
          <rect x={mbX} y={mbY} width={176} height={62} fill="white" stroke="#111" strokeWidth="1.4" />
          <Tag x={mbX + 88} y={mbY + 25} text="MAIN AC BREAKER" size={15} bold />
          <Tag x={mbX + 88} y={mbY + 46} text={`${ac.mainBreaker.type} ${ac.mainBreaker.ratingA}A ${isThree ? '4P' : '2P'}${tripText(ac.mainBreaker)}`} size={12} />
          {acColors.map((c, i) => <Wire key={i} d={`M 1615 ${mbY + 25 + i * 6} H ${mbX}`} color={c} width={1.4} />)}
          <Tag x={(1615 + mbX) / 2} y={mbY + 15} text={`FROM ${ac.inverterCount - 1} MORE ACDB`} size={10} />
        </g>
      )}
      <Tag x={smX + 230} y={(eqY + botY) / 2 + 125} text={acCables.main} size={13} bold anchor="end" />
      <Tag x={smX + 230} y={(eqY + botY) / 2 + 143} text={acCables.mainDrop} size={13} bold anchor="end" />
      <Tag x={smX + 230} y={(eqY + botY) / 2 + 161} text="CU AC CABLE TO GRID" size={13} bold anchor="end" />

      {/* ── BOTTOM ROW: meters & panels ────────────────────────────────── */}
      {/* Solar meter (photo) */}
      <Photo href={solarMeterPhoto} x={smX} y={botY - 20} w={170} h={140}
        label={['SOLAR METER']} labelPos="bottom" />

      {/* LOTO meter (photo) */}
      <Photo href={lotoBoxPhoto} x={lotoX} y={botY - 10} w={130} h={116}
        label={['LOTO METER']} labelPos="bottom" />
      {acColors.map((c, i) => (
        <Wire key={i} d={`M ${smX} ${botY + 30 + i * 8} H ${lotoX + 130}`} color={c} width={1.4} />
      ))}

      {/* Existing LT panel */}
      <g>
        <rect x={ltX} y={botY - 5} width={210} height={110} fill="white" stroke="#111" strokeWidth="1.4" />
        <text x={ltX + 105} y={botY + 45} textAnchor="middle" fontSize="16" fontStyle="italic" fontWeight="bold" fill="#111">
          EXISTING LT
        </text>
        <text x={ltX + 105} y={botY + 68} textAnchor="middle" fontSize="16" fontStyle="italic" fontWeight="bold" fill="#111">
          PANEL
        </text>
      </g>
      {acColors.map((c, i) => (
        <Wire key={i} d={`M ${lotoX} ${botY + 30 + i * 8} H ${ltX + 210}`} color={c} width={1.4} />
      ))}

      {/* ELCB + MCCB */}
      <g>
        <rect x={elcbX} y={botY + 5} width={170} height={80} fill="white" stroke="#111" strokeWidth="1.4" />
        <text x={elcbX + 85} y={botY + 52} textAnchor="middle" fontSize="16" fontStyle="italic" fontWeight="bold" fill="#111">
          ELCB + MCCB
        </text>
      </g>
      {acColors.map((c, i) => (
        <Wire key={i} d={`M ${ltX} ${botY + 30 + i * 8} H ${elcbX + 170}`} color={c} width={1.4} />
      ))}

      {/* Net meter (photo) */}
      <Photo href={netMeterPhoto} x={netX} y={botY - 15} w={150} h={120}
        label={['NET METER']} />
      {acColors.map((c, i) => (
        <Wire key={i} d={`M ${elcbX} ${botY + 30 + i * 8} H ${netX + 150}`} color={c} width={1.4} />
      ))}

      {/* To grid */}
      <Wire d={`M ${netX} ${botY + 45} H ${gridX + 55}`} color="#dc2626" width={1.4} />
      <path d={`M ${gridX + 66} ${botY + 45} l 14 -7 v 14 z`} fill="#dc2626" />
      <Tag x={gridX + 50} y={botY + 30} text="TO DISCOM GRID" size={13} bold anchor="start" />
      <text x={netX + 75} y={botY + 130} textAnchor="middle" fontSize="10" fontStyle="italic" fill="#334155">
        BI-DIRECTIONAL • CONNECTED TO GRID
      </text>

      {/* ── EARTHING SYSTEM ────────────────────────────────────────────── */}
      {/* DC + AC earthing runs from DCDB / ACDB, routed above the bottom
          row of equipment, dropping into the earth pits at bottom-left. */}
      <Wire d={`M ${dcdbX + 66} ${eqY + 276} V 1062 H ${laRequired ? 180 : 120} V 1385`}
        color="#16a34a" width={1.2} dash="9,5" />
      <Tag x={500} y={1056} text="EARTHING CABLE 6SQMM - DC" size={11} />
      <Wire d={`M ${acdbX + 59} ${eqY + 236} V 1070 H ${laRequired ? 240 : 180} V 1385`}
        color="#16a34a" width={1.2} dash="9,5" />
      <Tag x={500} y={1078} text="EARTHING CABLE 6SQMM - AC" size={11} />

      {/* PV Array structure body earthing */}
      <Wire d={`M ${a1x - 30} ${a1y + 40} V 1046 H ${laRequired ? 180 : 120}`}
        color="#16a34a" width={1.2} dash="9,5" />
      <Tag x={34} y={a1y + 98} anchor="start" text="EARTHING" size={9} color="#166534" />

      {/* Inverter body earthing */}
      <Wire d={`M ${invX + 100} ${eqY + 182} V 1054 H ${laRequired ? 240 : 180}`}
        color="#16a34a" width={1.2} dash="9,5" />
      <Tag x={invX + 130} y={eqY + 235} text="BODY EARTHING" size={9} color="#166534" />

      <EarthPits x={120} y={1415} laRequired={laRequired} />
    </g>
  );
}

function EarthPits({ x, y, laRequired }: { x: number; y: number; laRequired: boolean }) {
  const labels = laRequired ? ['LA', 'DC', 'AC'] : ['DC', 'AC'];
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Pit interconnection wire: connects the centers of all earth pits */}
      <path d={`M 0 0 H ${(labels.length - 1) * 60}`} fill="none" stroke="#16a34a" strokeWidth="1.4" strokeDasharray="3,3" />
      {labels.map((label, i) => (
        <g key={i} transform={`translate(${i * 60}, 0)`}>
          <use href="#sym-earthpit" />
          <text x={0} y={34} textAnchor="middle" fontSize="11" fontStyle="italic" fontWeight="bold" fill="#166534">
            {label}
          </text>
        </g>
      ))}
      <text x={labels.length * 60 - 20} y={5} fontSize="12" fontStyle="italic" fontWeight="bold" fill="#166534">
        EARTH PITS — &lt;5Ω (IS 3043)
      </text>
    </g>
  );
}

// =============================================================================
// Right-hand title strip — key plan, notes, legends, summary, approval,
// revision table, project / client / vendor / title rows
// =============================================================================

const RX = 1968;              // left edge of strip

function TitleStrip({ data, projectName }: { data: SldData; projectName: string }) {
  const { ac, isThree, selectedCalc, systemKwp, totalModules, totalStrings, totalInverterKw } = data;
  const acCables = acCableTexts(ac, isThree);
  const mainBreaker = ac.mainBreaker ?? selectedCalc.acBox;
  const today = new Date().toLocaleDateString('en-GB');
  const sheetNo = data.selectedIndex + 1;
  const sheetTotal = data.calcs.length;
  const pad = (n: number) => n.toString().padStart(2, '0');

  return (
    <g>
      <rect x={RX} y={22} width={2358 - RX} height={1640} fill="white" stroke="#111" strokeWidth="1.2" />

      {/* ── Key plan ─────────────────────────────────────────────────── */}
      <Compass cx={RX + 52} cy={100} r={34} />
      <g>
        <rect x={RX + 110} y={44} width={250} height={128} fill="#f1f5f9" stroke="#111" strokeWidth="0.9" />
        {/* stylised site blocks */}
        <rect x={RX + 128} y={62} width={60} height={38} fill="#cbd5e1" />
        <rect x={RX + 200} y={70} width={70} height={30} fill="#cbd5e1" />
        <rect x={RX + 286} y={58} width={50} height={44} fill="#cbd5e1" />
        <rect x={RX + 150} y={116} width={80} height={40} fill="#1e3d8f" opacity="0.85" />
        <rect x={RX + 150} y={116} width={80} height={40} fill="none" stroke="#dc2626" strokeWidth="1.6" />
        <rect x={RX + 246} y={120} width={60} height={34} fill="#cbd5e1" />
        <text x={RX + 235} y={188} textAnchor="middle" fontSize="11" fontStyle="italic" fill="#111">
          (SITE KEY PLAN)
        </text>
      </g>

      {/* ── Notes ────────────────────────────────────────────────────── */}
      <text x={RX + 14} y={222} fontSize="12" fontWeight="bold" fill="#111">NOTES:</text>
      <text x={RX + 14} y={240} fontSize="10.5" fill="#111">1.  ALL DIMENSIONS ARE IN MM, UNLESS OTHERWISE MENTIONED.</text>
      <text x={RX + 14} y={256} fontSize="10.5" fill="#111">2.  DO NOT SCALE THE DRAWING. ONLY WRITTEN DIMENSION TO BE</text>
      <text x={RX + 26} y={270} fontSize="10.5" fill="#111">FOLLOWED.</text>
      <line x1={RX} y1={284} x2={2358} y2={284} stroke="#111" strokeWidth="0.9" />

      {/* ── Legends ──────────────────────────────────────────────────── */}
      <text x={RX + 14} y={306} fontSize="13" fontWeight="bold" fill="#111">LEGENDS :-</text>
      <line x1={RX} y1={316} x2={2358} y2={316} stroke="#111" strokeWidth="0.7" />
      <text x={RX + 30} y={334} fontSize="11" fontWeight="bold" fill="#111">SYMBOL</text>
      <text x={RX + 150} y={334} fontSize="11" fontWeight="bold" fill="#111">DESCRIPTION</text>
      <line x1={RX + 130} y1={316} x2={RX + 130} y2={806} stroke="#111" strokeWidth="0.7" />
      <line x1={RX} y1={342} x2={2358} y2={342} stroke="#111" strokeWidth="0.7" />

      {[
        { draw: (y: number) => <rect x={RX + 40} y={y - 9} width={44} height={18} fill="url(#pv-cells)" stroke="#0b1f4d" strokeWidth="0.8" />, label: 'PV MODULE' },
        { draw: (y: number) => <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#dc2626" strokeWidth="2.4" />, label: 'DC CABLE +VE' },
        { draw: (y: number) => <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#2563eb" strokeWidth="2.4" />, label: 'DC CABLE -VE' },
        {
          draw: (y: number) => (
            <g>
              <line x1={RX + 36} y1={y - 4} x2={RX + 92} y2={y - 4} stroke="#dc2626" strokeWidth="1.8" />
              <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#eab308" strokeWidth="1.8" />
              <line x1={RX + 36} y1={y + 4} x2={RX + 92} y2={y + 4} stroke="#2563eb" strokeWidth="1.8" />
            </g>
          ),
          label: 'AC CABLE (R-Y-B)',
        },
        { draw: (y: number) => <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#16a34a" strokeWidth="2" strokeDasharray="8,5" />, label: 'EARTHING CABLE' },
        { draw: (y: number) => <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#d946ef" strokeWidth="2" strokeDasharray="10,4" />, label: 'GI EARTH STRIP' },
        { draw: (y: number) => <g transform={`translate(${RX + 64}, ${y}) scale(0.55)`}><use href="#sym-earthpit" /></g>, label: 'EARTH PIT / EARTHING' },
        {
          draw: (y: number) => (
            <g>
              <rect x={RX + 40} y={y - 9} width={44} height={18} fill="none" stroke="#ea580c" strokeWidth="1.2" />
              <text x={RX + 62} y={y + 4} textAnchor="middle" fontSize="9" fill="#ea580c">INV-X</text>
            </g>
          ),
          label: 'INVERTER (X=NUMBER)',
        },
        {
          draw: (y: number) => (
            <g>
              <rect x={RX + 40} y={y - 9} width={44} height={18} fill="none" stroke="#0369a1" strokeWidth="1.2" />
              <text x={RX + 62} y={y + 4} textAnchor="middle" fontSize="9" fill="#0369a1">ACDB</text>
            </g>
          ),
          label: 'FIELD ACDB / DCDB',
        },
        { draw: (y: number) => <image href={lightningArrestorPhoto} x={RX + 50} y={y - 15} width={22} height={30} preserveAspectRatio="xMidYMid meet" />, label: 'LA / EARTHING' },
        { draw: (y: number) => <line x1={RX + 36} y1={y} x2={RX + 92} y2={y} stroke="#7c3aed" strokeWidth="1.6" strokeDasharray="6,4" />, label: 'WIFI / MONITORING' },
      ].map((row, i) => {
        const y = 364 + i * 40;
        return (
          <g key={i}>
            {row.draw(y)}
            <text x={RX + 150} y={y + 4} fontSize="11" fill="#111">{row.label}</text>
            <line x1={RX} y1={y + 20} x2={2358} y2={y + 20} stroke="#cbd5e1" strokeWidth="0.5" />
          </g>
        );
      })}
      <line x1={RX} y1={806} x2={2358} y2={806} stroke="#111" strokeWidth="0.9" />

      {/* ── Summary ──────────────────────────────────────────────────── */}
      {/* Project-wide totals and this-sheet equipment are kept in separate,
          clearly labeled groups so the whole-project aggregate figures are
          never conflated with the single-inverter scope drawn on the sheet
          body (see the per-inverter scope header). */}
      <text x={RX + 14} y={828} fontSize="13" fontWeight="bold" fill="#111">SUMMARY</text>
      <line x1={RX} y1={838} x2={2358} y2={838} stroke="#111" strokeWidth="0.7" />
      {([
        { heading: 'PROJECT TOTALS (ALL INVERTERS)' },
        ['PROPOSED CAPACITY (PROJECT)', `${systemKwp.toFixed(2)} kWp`],
        ['TOTAL PV MODULES (ALL INVERTERS)', `${totalModules} [${totalStrings} STRINGS]`],
        ['TOTAL INVERTER CAPACITY (ALL INV.)', `${totalInverterKw} kW`],
        ['PROJECT DC : AC RATIO', `${(systemKwp / totalInverterKw).toFixed(2)} : 1`],
        { heading: 'EQUIPMENT (THIS SHEET)' },
        ['PV MODULE CAPACITY', `${selectedCalc.modSpec.wattage}Wp ${(selectedCalc.modSpec.cellType || 'MONO').toUpperCase()}`],
        ['PV MODULE MAKE', `${selectedCalc.modSpec.brand.toUpperCase()} - ${selectedCalc.modSpec.model.toUpperCase()}`],
        ['PV MODULE DIMENSION', `${selectedCalc.modSpec.lengthMm} x ${selectedCalc.modSpec.widthMm} x 35 mm`],
        ['PV MOUNTING ORIENTATION', data.orientText],
        ['MODULE POST TILT ANGLE', data.tiltText],
        ['MOUNTING TABLE', data.tableText],
        ['INVERTER', `${selectedCalc.invSpec.brand.toUpperCase()} ${selectedCalc.invSpec.model}`],
        ['DC STRING CABLE', selectedCalc.dcStringCable],
        ['AC CABLE, INVERTER TO ACDB', `${acCables.tail} CU ${acCables.tailDrop}`],
        ['AC CABLE, ACDB TO GRID', `${acCables.main} CU ${acCables.mainDrop}`],
        ['MAIN AC BREAKER', `${mainBreaker.type} ${mainBreaker.ratingA}A${tripText(mainBreaker)}${ac.mainBreaker ? '' : ' (IN ACDB)'}`],
        ['EARTHING', `${data.earthPits} PITS, 6 SQMM CU, <5Ω`],
      ] as (string[] | { heading: string })[]).map((entry, i) => {
        const y = 857 + i * 19.5;
        if (!Array.isArray(entry)) {
          return (
            <g key={i}>
              <text x={RX + 14} y={y} fontSize="10.5" fontWeight="bold" fill="#0b3d91">{entry.heading}</text>
              <line x1={RX + 14} y1={y + 4} x2={2358 - 14} y2={y + 4} stroke="#0b3d91" strokeWidth="0.6" />
            </g>
          );
        }
        const [k, v] = entry;
        return (
          <g key={i}>
            <text x={RX + 14} y={y} fontSize="10.5" fill="#111">{k}</text>
            {fitLines(`: ${v}`, 29).map((line, n, all) => (
              <text key={n} x={RX + 214} y={all.length > 1 ? y - 5 + n * 9 : y} fontSize={all.length > 1 ? 8.5 : 10.5} fill="#111">{line}</text>
            ))}
          </g>
        );
      })}
      <line x1={RX} y1={1204} x2={2358} y2={1204} stroke="#111" strokeWidth="0.9" />

      {/* ── Approval status ──────────────────────────────────────────── */}
      {[
        ['FOR TENDER / CUSTOMER', false], ['FOR PRELIMINARY', false],
        ['FOR APPROVAL', true], ['FOR REVISION', false],
        ['FOR FABRICATION', false], ['GOOD FOR CONSTRUCTION', false],
      ].map(([label, checked], i) => {
        const cx = RX + 14 + (i % 2) * 196;
        const cy = 1222 + Math.floor(i / 2) * 26;
        return (
          <g key={i}>
            <rect x={cx} y={cy} width={12} height={12} fill="white" stroke={checked ? '#dc2626' : '#111'} strokeWidth="1" />
            {checked && <path d={`M ${cx + 2} ${cy + 6} l 3.5 4 l 6 -9`} fill="none" stroke="#dc2626" strokeWidth="2" />}
            <text x={cx + 18} y={cy + 10.5} fontSize="9.5" fill={checked ? '#dc2626' : '#111'} fontWeight={checked ? 'bold' : 'normal'}>
              {label as string}
            </text>
          </g>
        );
      })}
      <line x1={RX} y1={1300} x2={2358} y2={1300} stroke="#111" strokeWidth="0.9" />

      {/* ── Revision table ───────────────────────────────────────────── */}
      {(() => {
        const cols = [
          ['REV.', 0], ['DESCRIPTION', 44], ['DRAWN', 160], ['CHECKED', 218], ['APPD.', 284], ['DATE', 330],
        ] as const;
        return (
          <g>
            {cols.map(([t, xo], i) => (
              <g key={i}>
                {i > 0 && <line x1={RX + xo} y1={1300} x2={RX + xo} y2={1378} stroke="#111" strokeWidth="0.6" />}
                <text x={RX + xo + 5} y={1318} fontSize="9" fontWeight="bold" fill="#111">{t}</text>
              </g>
            ))}
            <line x1={RX} y1={1326} x2={2358} y2={1326} stroke="#111" strokeWidth="0.6" />
            <line x1={RX} y1={1352} x2={2358} y2={1352} stroke="#111" strokeWidth="0.6" />
            <text x={RX + 5} y={1344} fontSize="9" fill="#111">00</text>
            <text x={RX + 49} y={1344} fontSize="9" fill="#111">FOR APPROVAL</text>
            <text x={RX + 334} y={1344} fontSize="8.5" fill="#111">{today}</text>
            <line x1={RX} y1={1378} x2={2358} y2={1378} stroke="#111" strokeWidth="0.9" />
          </g>
        );
      })()}

      {/* ── Project / client / vendor / title rows ───────────────────── */}
      {(() => {
        const rows: [string, string, boolean][] = [
          ['PROJECT:', `${systemKwp.toFixed(2)} kWp ROOFTOP SOLAR POWER SYSTEM`, true],
          ['CLIENT:', projectName ? projectName.toUpperCase() : '', false],
          ['SOLAR VENDOR:', '', false],
        ];
        const h = [44, 44, 52];
        let y = 1378;
        return (
          <g>
            {rows.map(([label, value, bold], i) => {
              const y0 = y; y += h[i];
              return (
                <g key={i}>
                  <text x={RX + 8} y={y0 + 16} fontSize="9" fontWeight="bold" fill="#64748b">{label}</text>
                  <text x={RX + 14} y={y0 + 33} fontSize="10.5" fontWeight={bold ? 'bold' : 'normal'} fill="#111">
                    {value}
                  </text>
                  <line x1={RX} y1={y} x2={2358} y2={y} stroke="#111" strokeWidth="0.8" />
                </g>
              );
            })}
            {/* TITLE row with scale / sheet sub-column (1518 → 1572) */}
            <g>
              <text x={RX + 8} y={1534} fontSize="9" fontWeight="bold" fill="#64748b">TITLE:</text>
              <text x={RX + 14} y={1556} fontSize="14" fontWeight="bold" fill="#111">SINGLE LINE DIAGRAM</text>
              <line x1={RX + 230} y1={1518} x2={RX + 230} y2={1572} stroke="#111" strokeWidth="0.6" />
              <text x={RX + 238} y={1538} fontSize="9" fill="#64748b">SCALE: <tspan fill="#111" fontWeight="bold">NTS</tspan></text>
              <text x={RX + 238} y={1560} fontSize="9" fill="#64748b">SHEET: <tspan fill="#111" fontWeight="bold">{`${pad(sheetNo)} OF ${pad(sheetTotal)}`}</tspan></text>
              <line x1={RX} y1={1572} x2={2358} y2={1572} stroke="#111" strokeWidth="0.8" />
            </g>
            {/* DRG NO / date / rev block (1572 → frame bottom) */}
            <g>
              <text x={RX + 8} y={1596} fontSize="9" fontWeight="bold" fill="#64748b">DRG. NO:</text>
              <text x={RX + 14} y={1622} fontSize="15" fontWeight="bold" fill="#111">SLD-{pad(sheetNo)}</text>
              <line x1={RX + 230} y1={1572} x2={RX + 230} y2={1662} stroke="#111" strokeWidth="0.6" />
              <text x={RX + 238} y={1600} fontSize="9" fill="#64748b">DATE: <tspan fill="#111" fontWeight="bold">{today}</tspan></text>
              <text x={RX + 238} y={1626} fontSize="9" fill="#64748b">REV: <tspan fill="#111" fontWeight="bold">00</tspan></text>
            </g>
          </g>
        );
      })()}
    </g>
  );
}

function Compass({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      {/* 8-point rose */}
      {[0, 45, 90, 135, 180, 225, 270, 315].map(a => (
        <g key={a} transform={`rotate(${a})`}>
          <path d={`M 0 ${-r} L ${r * 0.14} ${-r * 0.2} L 0 0 Z`} fill={a % 90 === 0 ? '#111' : '#94a3b8'} />
          <path d={`M 0 ${-r} L ${-r * 0.14} ${-r * 0.2} L 0 0 Z`} fill="white" stroke="#111" strokeWidth="0.5" />
        </g>
      ))}
      <text x={0} y={-r - 6} textAnchor="middle" fontSize="13" fontWeight="bold" fill="#111">N</text>
      <text x={r + 10} y={4} textAnchor="middle" fontSize="11" fill="#111">E</text>
      <text x={0} y={r + 14} textAnchor="middle" fontSize="11" fill="#111">S</text>
      <text x={-r - 10} y={4} textAnchor="middle" fontSize="11" fill="#111">W</text>
    </g>
  );
}

// =============================================================================
// Bottom title bar — big drawing title + total capacities + signature
// =============================================================================

function BottomTitleBar({ data }: { data: SldData }) {
  const { systemKwp, totalInverterKw } = data;
  return (
    <g>
      <rect x={22} y={1520} width={RX - 22} height={142} fill="white" stroke="#111" strokeWidth="1.2" />
      <text x={56} y={1608} fontSize="38" fontWeight="bold" fontStyle="italic" fill="#111">
        SINGLE LINE DIAGRAM  FOR ROOFTOP SOLAR POWER PLANT
      </text>

      <line x1={1240} y1={1520} x2={1240} y2={1662} stroke="#111" strokeWidth="0.9" />
      {/* Project-wide aggregate figures — explicitly labeled as ALL-INVERTER
          totals so they are never read as the single-inverter sheet scope. */}
      <text x={1268} y={1546} fontSize="13" fontWeight="bold" fontStyle="italic" fill="#0b3d91">
        PROJECT TOTALS (ALL INVERTERS)
      </text>
      <text x={1268} y={1584} fontSize="18" fontStyle="italic" fill="#111">
        TOTAL CAPACITY OF MODULES (ALL INV.)
        <tspan fontWeight="bold"> : {systemKwp.toFixed(2)} KW</tspan>
      </text>
      <text x={1268} y={1628} fontSize="18" fontStyle="italic" fill="#111">
        TOTAL CAPACITY OF INVERTER (ALL INV.)
        <tspan fontWeight="bold"> : {totalInverterKw} KW</tspan>
      </text>

      <line x1={1760} y1={1520} x2={1760} y2={1662} stroke="#111" strokeWidth="0.9" />
      <text x={1864} y={1645} textAnchor="middle" fontSize="13" fontStyle="italic" fill="#111">SIGNATURE</text>
      <line x1={1790} y1={1620} x2={1938} y2={1620} stroke="#111" strokeWidth="0.7" />
    </g>
  );
}
