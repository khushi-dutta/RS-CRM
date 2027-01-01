// =============================================================================
// sldModel — Pure, testable derivation helpers for the Single-Line Diagram (SLD)
// -----------------------------------------------------------------------------
// This module extracts the pure derivation logic out of `SLDView.tsx`'s `data`
// useMemo so correctness is assertable on plain data descriptors (not SVG
// pixels). Every export here is a pure function or a plain data type — no React,
// no DOM, no store access — which makes the SLD statistics unit- and
// property-testable in isolation.
//
// See the spec: `.kiro/specs/sld-stats-array-mismatch` (design.md Glossary and
// Bug Condition / Formal Specification).
// =============================================================================

import type { DesignString, ModuleSpec, InverterSpec } from '../store/types';

// ─── Module spec shape ─────────────────────────────────────────────────────

/**
 * The minimal subset of the store's `ModuleSpec` needed to derive per-string
 * electrical figures. Declared as a `Pick` of the real `ModuleSpec` so the full
 * store type is accepted at the call sites in `SLDView.tsx`, while the helpers
 * and their tests only depend on (and only need to fixture) these five fields.
 */
export type ModuleElectricalSpec = Pick<
  ModuleSpec,
  'voc' | 'vmpp' | 'isc' | 'impp' | 'wattage'
>;

// ─── Source data types ───────────────────────────────────────────────────────

/**
 * String Source Data — the minimal persisted-shape model per string, mapped
 * from the store (`id ← DesignString.id`, `moduleCount ← moduleIds.length`,
 * `mpptId ← mpptIndex`).
 *
 * This is the ONLY per-string state. It intentionally carries NO voltages, so
 * `moduleCount` and any derived electrical figure can never drift out of sync —
 * electrical values are always computed on demand from this shape plus a
 * `ModuleSpec` (see `calculateElectrical`).
 */
export interface StringSource {
  id: string;
  moduleCount: number;
  mpptId: number;
}

/**
 * Scope Descriptor — a pure data object describing what a single sheet draws
 * for one selected inverter. Built by `buildInverterScope`. These figures are
 * always the selected inverter's OWN totals, never the whole-project sums.
 */
export interface InverterScope {
  inverterLabel: string;
  modules: number;
  strings: number;
  arrayKwp: number;
}

/**
 * Project Totals — the whole-project sums, kept in an explicit, distinct object
 * so they are never conflated with a single inverter's scope. Built by
 * `buildProjectTotals`.
 */
export interface ProjectTotals {
  systemKwp: number;
  totalModules: number;
  totalStrings: number;
  totalInverterKw: number;
}

/**
 * One string's entry within an array summary group: its stable string ID, its
 * 1-based display number, and its ACTUAL panel count (`moduleIds.length`).
 */
export interface ArraySummaryString {
  stringId: string;
  stringNo: number;
  actualPanelCount: number;
}

/**
 * Array/String Summary Descriptor — a pure data object listing, per displayed
 * array group, each string's `stringNo` and `actualPanelCount`. This is the
 * single source of truth for both the written summary text and the drawn
 * rectangles. Built by `buildArraySummary`.
 */
export interface ArraySummary {
  groups: ArraySummaryString[][];
}

/**
 * Per-String Electrical Descriptor — the RETURN TYPE of `calculateElectrical`.
 * A transient computed value, NEVER stored state: it is produced on demand from
 * a `StringSource` + `ModuleSpec` at render/validation time and discarded.
 *
 * `voc`/`vmpp` are string-level (module value × the string's actual module
 * count); `isc`/`impp` are module-level (not multiplied). The source `id` and
 * `moduleCount` are optionally carried for labeling.
 */
export interface StringElectrical {
  voc: number;
  vmpp: number;
  isc: number;
  impp: number;
  id?: string;
  moduleCount?: number;
}

// ─── Bug condition ─────────────────────────────────────────────────────────

/**
 * The subset of a `DesignInverter` needed to evaluate the bug condition and the
 * source-data derivations. Accepting this structural shape (rather than the full
 * `DesignInverter`) keeps the helpers usable from both the exploration/property
 * tests (with lightweight fixtures) and the real store data.
 */
export interface InverterInput {
  strings: Pick<DesignString, 'id' | 'moduleIds' | 'mpptIndex'>[];
}

/**
 * The design input to `isBugCondition`: a set of inverters, each with strings
 * whose `moduleIds.length` is the string's actual panel count. Compatible with
 * the store's `DesignInverter[]`.
 */
export interface DesignInput {
  inverters: InverterInput[];
}

/** True when every element of `xs` is equal (vacuously true for 0 or 1 items). */
function allEqual(xs: number[]): boolean {
  return xs.every((x) => x === xs[0]);
}

/**
 * `isBugCondition(X)` — formal specification (design.md, Bug Condition):
 *
 *   invertersWithStrings ← [inv IN X.inverters WHERE inv.strings.length > 0]
 *   multiInverter ← COUNT(invertersWithStrings) > 1
 *   nonUniformOrTruncated ← EXISTS inv IN invertersWithStrings SUCH THAT
 *       (NOT allEqual(inv.strings.map(s => s.moduleIds.length)))
 *       OR (EXISTS s IN inv.strings WHERE s.moduleIds.length > 16)
 *   RETURN multiInverter OR nonUniformOrTruncated
 *
 * The bug manifests when either (a) a project has more than one inverter with
 * strings (whole-project totals diverge from the drawn inverter's scope and
 * only one SVG is exportable), or (b) an inverter has strings of differing
 * module counts, or a string longer than the old draw cap of 16 — in which case
 * the `stringSizes[0]`-based summary, the truncated `PanelString` rectangles,
 * and the averaged `modulesPerString`-based electrical values no longer match
 * any real string.
 */
export function isBugCondition(X: DesignInput): boolean {
  const invertersWithStrings = X.inverters.filter((inv) => inv.strings.length > 0);
  const multiInverter = invertersWithStrings.length > 1;

  const nonUniformOrTruncated = invertersWithStrings.some((inv) => {
    const counts = inv.strings.map((s) => s.moduleIds.length);
    return !allEqual(counts) || counts.some((n) => n > 16);
  });

  return multiInverter || nonUniformOrTruncated;
}

// ─── Source-data derivation ──────────────────────────────────────────────────

/**
 * `toStringSources(inv)` — map an inverter's persisted `DesignString[]` onto the
 * minimal `StringSource[]` shape (design.md Fix Implementation §1, §2; Glossary
 * "String Source Data"):
 *
 *   id         ← DesignString.id
 *   moduleCount ← DesignString.moduleIds.length
 *   mpptId     ← DesignString.mpptIndex
 *
 * This is the ONLY per-string state carried on `InverterCalc.strings`. It
 * intentionally stores NO `voc`/`vmpp` — every electrical figure is derived on
 * demand (see `calculateElectrical`) from `moduleCount` + a `ModuleSpec`, so a
 * count and its derived voltage can never drift out of sync. Pure function.
 */
export function toStringSources(inv: InverterInput): StringSource[] {
  return inv.strings.map((s) => ({
    id: s.id,
    moduleCount: s.moduleIds.length,
    mpptId: s.mpptIndex,
  }));
}

// ─── Electrical derivation (derive-on-demand) ────────────────────────────────

/**
 * `calculateElectrical(string, modSpec)` — derive one string's electrical
 * figures on demand (design.md Fix Implementation §1, §2; Glossary
 * "calculateElectrical"):
 *
 *   voc  ← modSpec.voc  * string.moduleCount   // string-level: multiplied
 *   vmpp ← modSpec.vmpp * string.moduleCount   // string-level: multiplied
 *   isc  ← modSpec.isc                          // module-level: NOT multiplied
 *   impp ← modSpec.impp                         // module-level: NOT multiplied
 *
 * `voc`/`vmpp` scale with the string's ACTUAL `moduleCount` (series modules add
 * their voltages); `isc`/`impp` are module-level and identical for any string of
 * the same module (series modules share one current). The source `id` and
 * `moduleCount` are carried through for per-string labeling.
 *
 * This is a pure function producing a transient `StringElectrical` that is NEVER
 * stored — so a count and its derived voltage can never drift out of sync.
 */
export function calculateElectrical(
  string: StringSource,
  modSpec: ModuleElectricalSpec,
): StringElectrical {
  return {
    voc: modSpec.voc * string.moduleCount,
    vmpp: modSpec.vmpp * string.moduleCount,
    isc: modSpec.isc,
    impp: modSpec.impp,
    id: string.id,
    moduleCount: string.moduleCount,
  };
}

/**
 * `buildStringElectricals(inv, modSpec)` — derive the per-string electrical
 * figures for every string of an inverter (design.md Fix Implementation §1, §2;
 * Glossary "buildStringElectricals"):
 *
 *   toStringSources(inv).map(s => calculateElectrical(s, modSpec))
 *
 * NOT a persisted field — recomputed on demand at render/validation time from
 * the source strings + `ModuleSpec`. Pure function.
 */
export function buildStringElectricals(
  inv: InverterInput,
  modSpec: ModuleElectricalSpec,
): StringElectrical[] {
  return toStringSources(inv).map((s) => calculateElectrical(s, modSpec));
}

// ─── Scope / totals / summary descriptor builders ────────────────────────────

/**
 * The minimal per-inverter calc shape needed to build a scope descriptor. A
 * structural subset of `SLDView.tsx`'s `InverterCalc`, so the real record is
 * accepted at the call site while tests only fixture these three fields.
 */
export type InverterScopeInput = Pick<
  InverterScopeCalc,
  'totalModules' | 'totalStrings' | 'arrayKwp'
>;

interface InverterScopeCalc {
  totalModules: number;
  totalStrings: number;
  arrayKwp: number;
}

/**
 * Zero-pad an inverter's 1-based number to a 2-digit label component (the
 * convention used across the sheet, e.g. index 0 → "01", index 11 → "12").
 * Numbers of 3+ digits are left intact so large plants (≥100 inverters) still
 * label correctly.
 */
function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * `buildInverterScope(calc, index)` — build the per-sheet scope descriptor for
 * one selected inverter (design.md Fix Implementation §1, §5; Correctness
 * Property 1). The `modules`, `strings`, and `arrayKwp` are ALWAYS the selected
 * inverter's OWN totals, never the whole-project sums, so a sheet's scope can
 * never be conflated with the project totals.
 *
 *   inverterLabel ← "INVERTER-" + pad(index + 1)
 *   modules       ← calc.totalModules
 *   strings       ← calc.totalStrings
 *   arrayKwp      ← calc.arrayKwp
 *
 * Pure function.
 */
export function buildInverterScope(
  calc: InverterScopeInput,
  index: number,
): InverterScope {
  return {
    inverterLabel: `INVERTER-${pad(index + 1)}`,
    modules: calc.totalModules,
    strings: calc.totalStrings,
    arrayKwp: calc.arrayKwp,
  };
}

/**
 * The minimal per-inverter calc shape needed to build project totals. A
 * structural subset of `SLDView.tsx`'s `InverterCalc`: the summed fields plus
 * the nested inverter spec capacity used for `totalInverterKw`.
 */
export interface ProjectTotalsInput {
  arrayKwp: number;
  totalModules: number;
  totalStrings: number;
  invSpec: { capacityKw: number };
}

/**
 * `buildProjectTotals(calcs)` — build the whole-project totals as an explicit,
 * distinct object (design.md Fix Implementation §1, §6; Correctness Property 1).
 * These are the SAME sums the `data` useMemo computes today, now surfaced as a
 * separate descriptor so the project scope is never conflated with a single
 * inverter's scope:
 *
 *   systemKwp       ← Σ calc.arrayKwp
 *   totalModules    ← Σ calc.totalModules
 *   totalStrings    ← Σ calc.totalStrings
 *   totalInverterKw ← Σ calc.invSpec.capacityKw
 *
 * Pure function.
 */
export function buildProjectTotals(calcs: ProjectTotalsInput[]): ProjectTotals {
  return {
    systemKwp: calcs.reduce((a, c) => a + c.arrayKwp, 0),
    totalModules: calcs.reduce((a, c) => a + c.totalModules, 0),
    totalStrings: calcs.reduce((a, c) => a + c.totalStrings, 0),
    totalInverterKw: calcs.reduce((a, c) => a + c.invSpec.capacityKw, 0),
  };
}

/**
 * `buildArraySummary(inv)` — split the selected inverter's strings into the
 * displayed array groups and, per group, list each string's stable ID, its
 * 1-based string number, and its ACTUAL panel count (design.md Fix
 * Implementation §1, §7; Correctness Property 2).
 *
 * Grouping matches the existing reference-sheet layout in `SLDView.tsx`: with
 * more than one string the strings are split into two groups at the midpoint
 * (`half = ceil(count / 2)` — "ARRAY 1" / "ARRAY 2"); a single string yields
 * one group; no strings yields no groups.
 *
 * Crucially, `actualPanelCount` is each string's own `moduleIds.length` — there
 * is NO `stringSizes[0]` first-string assumption and NO `round(panels / count)`
 * averaging, so the written summary is accurate for every string, uniform or
 * not. Pure function.
 */
export function buildArraySummary(inv: InverterInput): ArraySummary {
  const rows: ArraySummaryString[] = inv.strings.map((s, i) => ({
    stringId: s.id,
    stringNo: i + 1,
    actualPanelCount: s.moduleIds.length,
  }));

  if (rows.length === 0) return { groups: [] };
  if (rows.length === 1) return { groups: [rows] };

  const half = Math.ceil(rows.length / 2);
  return { groups: [rows.slice(0, half), rows.slice(half)] };
}

// ─── Countable panel layout ──────────────────────────────────────────────────

/**
 * Default panel-grid geometry, matching the drawing constants in `SLDView.tsx`
 * (`PANEL_W`, `PANEL_H`, `PANEL_GAP`, `GROUP_GAP`). Exported so the SVG drawing
 * code (task 5.2) can import a single source of truth instead of duplicating
 * magic numbers, keeping the computed layout and the drawn rectangles in sync.
 */
export const DEFAULT_PANEL_WIDTH = 15;
export const DEFAULT_PANEL_HEIGHT = 40;
export const DEFAULT_PANEL_GAP = 1.6;
/** Extra horizontal gap inserted after every `DEFAULT_GROUP_SIZE` panels. */
export const DEFAULT_GROUP_GAP = 7;
export const DEFAULT_GROUP_SIZE = 4;
/** Default vertical gap between wrapped rows of panels. */
export const DEFAULT_ROW_GAP = 6;

/**
 * Tunable geometry for {@link layoutPanels}. Every field is optional and falls
 * back to the `DEFAULT_*` constants above (which mirror `SLDView.tsx`), so the
 * drawing code can pass its own constants while tests can rely on defaults.
 */
export interface PanelLayoutOptions {
  /** Width of one panel rectangle (px). */
  panelWidth?: number;
  /** Height of one panel rectangle (px). */
  panelHeight?: number;
  /** Horizontal gap between adjacent panels in a row (px). */
  panelGap?: number;
  /** Extra horizontal gap inserted after every `groupSize` panels (px). */
  groupGap?: number;
  /** Number of panels per visual sub-group before an extra `groupGap`. */
  groupSize?: number;
  /** Vertical gap between wrapped rows (px). */
  rowGap?: number;
}

/**
 * The computed position of a single panel within a wrapped grid. `x`/`y` are the
 * top-left offset (px) relative to the block origin and are directly usable as a
 * `translate(x, y)` for the panel `rect` in the SVG drawing code.
 */
export interface PanelPosition {
  /** 0-based panel index in draw order. */
  index: number;
  /** 0-based row (wrap line) this panel sits on. */
  row: number;
  /** 0-based column within its row. */
  col: number;
  /** Top-left x offset (px) relative to the block origin. */
  x: number;
  /** Top-left y offset (px) relative to the block origin. */
  y: number;
}

/**
 * The full result of laying out `count` panels: one {@link PanelPosition} per
 * panel plus the wrapped grid's dimensions. `ArrayGroupBlock` uses `rowCount`
 * (and `height`) to recompute its box height from the wrapped layout instead of
 * the old averaged/first-string assumption.
 */
export interface PanelLayout {
  /** One entry per panel; `positions.length` ALWAYS === the requested count. */
  positions: PanelPosition[];
  /** Number of wrapped rows (0 when count is 0). */
  rowCount: number;
  /** Number of columns in the widest row (0 when count is 0). */
  colCount: number;
  /** Total drawn width of the widest row (px). */
  width: number;
  /** Total drawn height across all rows (px). */
  height: number;
}

/**
 * Horizontal offset (px) of the panel in column `col`, replicating the
 * per-4-panel extra-gap behavior of `SLDView.tsx`'s `panelRowWidth`:
 *
 *   x(col) = col * (panelWidth + panelGap) + floor(col / groupSize) * groupGap
 */
function columnX(
  col: number,
  panelWidth: number,
  panelGap: number,
  groupGap: number,
  groupSize: number,
): number {
  return col * (panelWidth + panelGap) + Math.floor(col / groupSize) * groupGap;
}

/**
 * `layoutPanels(count, colsPerRow, options?)` — wrap `count` PV-module panels
 * into rows of a fixed `colsPerRow` grid and return the position of every panel
 * (design.md Fix Implementation §8; Correctness Property 2).
 *
 * KEY CORRECTNESS PROPERTY (Property 2): the returned `positions.length` ALWAYS
 * equals `count` for every count — there is NO `maxShown` cap and NO "+N"
 * truncation. Every panel is drawn and therefore countable. This is what makes
 * the drawn rectangle count equal each string's actual `moduleIds.length`.
 *
 * Layout: panels fill left-to-right up to `colsPerRow`, then wrap to the next
 * row. Within a row, an extra `groupGap` is inserted after every `groupSize`
 * panels (matching the existing reference-sheet look). `rowCount` is returned so
 * `ArrayGroupBlock` can recompute its box height from the wrapped layout.
 *
 * Edge cases:
 *   - `count = 0`     → `{ positions: [], rowCount: 0, colCount: 0, width: 0, height: 0 }`.
 *   - `count < colsPerRow` → a single row (`rowCount === 1`).
 *   - non-positive / fractional `count` or `colsPerRow` are floored and clamped
 *     (count ≥ 0, colsPerRow ≥ 1) so the function is total.
 *
 * Pure function — no React, no DOM.
 */
export function layoutPanels(
  count: number,
  colsPerRow = 16,
  options: PanelLayoutOptions = {},
): PanelLayout {
  const panelWidth = options.panelWidth ?? DEFAULT_PANEL_WIDTH;
  const panelHeight = options.panelHeight ?? DEFAULT_PANEL_HEIGHT;
  const panelGap = options.panelGap ?? DEFAULT_PANEL_GAP;
  const groupGap = options.groupGap ?? DEFAULT_GROUP_GAP;
  const groupSize = Math.max(1, Math.floor(options.groupSize ?? DEFAULT_GROUP_SIZE));
  const rowGap = options.rowGap ?? DEFAULT_ROW_GAP;

  const n = Math.max(0, Math.floor(count));
  const cols = Math.max(1, Math.floor(colsPerRow));

  const positions: PanelPosition[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    positions.push({
      index: i,
      row,
      col,
      x: columnX(col, panelWidth, panelGap, groupGap, groupSize),
      y: row * (panelHeight + rowGap),
    });
  }

  if (n === 0) {
    return { positions, rowCount: 0, colCount: 0, width: 0, height: 0 };
  }

  const rowCount = Math.ceil(n / cols);
  const colCount = Math.min(n, cols);
  const width =
    (colCount - 1) * (panelWidth + panelGap) +
    Math.floor((colCount - 1) / groupSize) * groupGap +
    panelWidth;
  const height = rowCount * panelHeight + (rowCount - 1) * rowGap;

  return { positions, rowCount, colCount, width, height };
}

// ─── Array-group box layout (stacked, wrapped strings) ───────────────────────

/**
 * Geometry for {@link computeArrayGroupLayout}. Extends {@link PanelLayoutOptions}
 * (the per-panel grid geometry, forwarded to {@link layoutPanels}) with the
 * box-level paddings/margins that position stacked strings inside an
 * `ArrayGroupBlock`. Every field is optional and falls back to a default that
 * mirrors the existing `SLDView.tsx` look.
 */
export interface ArrayGroupLayoutOptions extends PanelLayoutOptions {
  /** Panels per row before wrapping (forwarded to `layoutPanels`). */
  colsPerRow?: number;
  /** Vertical space reserved above the first string for header text (px). */
  headerSpace?: number;
  /** Vertical gap between two stacked strings (px). */
  stringGap?: number;
  /** Padding below the last string, before the box edge (px). */
  bottomPad?: number;
  /** Left margin from the box edge to the first panel column (px). */
  leftMargin?: number;
  /** Right margin after the widest row (circled string no. + take-off) (px). */
  rightMargin?: number;
  /** Minimum box width (px). */
  minWidth?: number;
}

export const DEFAULT_COLS_PER_ROW = 16;
export const DEFAULT_HEADER_SPACE = 46;
export const DEFAULT_STRING_GAP = 18;
export const DEFAULT_BOTTOM_PAD = 34;
export const DEFAULT_LEFT_MARGIN = 46;
export const DEFAULT_RIGHT_MARGIN = 76;
export const DEFAULT_MIN_BOX_WIDTH = 300;

/** One string's placement within an array-group box. */
export interface ArrayGroupStringLayout {
  /** The string's ACTUAL module count (`moduleIds.length`). */
  size: number;
  /** The wrapped panel layout for this string (`positions.length === size`). */
  layout: PanelLayout;
  /** Top-left y offset (px) of this string's FIRST panel row within the box. */
  y: number;
}

/**
 * The computed layout of an entire array-group box: one entry per string (with
 * its wrapped panel layout and vertical offset) plus the box dimensions. Both
 * `ArrayGroupBlock` (drawing) and `MainDiagram` (DC-run placement) consume this
 * so their box heights always agree.
 */
export interface ArrayGroupLayout {
  strings: ArrayGroupStringLayout[];
  boxW: number;
  boxH: number;
  /** Width (px) of the widest string's row (0 when there are no strings). */
  widestWidth: number;
}

/**
 * `computeArrayGroupLayout(stringSizes, options?)` — lay out a group of strings
 * stacked vertically, each wrapped by {@link layoutPanels}, and derive the box
 * dimensions from the ACTUAL per-string module counts (design.md Fix
 * Implementation §8; Correctness Property 2).
 *
 * Unlike the legacy `boxH = stringCount * rowGap + 74` (a uniform per-string
 * pitch that under-sizes any string wrapped onto multiple rows) and
 * `perString = round(panels / stringCount)` averaging, this stacks each string
 * by its real wrapped `height`, so a string of >16 modules occupies its true
 * `rowCount` rows and the box grows to contain every drawn panel.
 *
 *   y[0]      = headerSpace
 *   y[i]      = y[i-1] + layout[i-1].height + stringGap
 *   boxH      = headerSpace + Σ height + (n-1)·stringGap + bottomPad
 *   boxW      = max(minWidth, leftMargin + widestWidth + rightMargin)
 *
 * Pure function — no React, no DOM. Totals are exact (no averaging, no
 * `min(size, 16)` truncation): `strings[i].layout.positions.length === size`.
 */
export function computeArrayGroupLayout(
  stringSizes: number[],
  options: ArrayGroupLayoutOptions = {},
): ArrayGroupLayout {
  const colsPerRow = options.colsPerRow ?? DEFAULT_COLS_PER_ROW;
  const headerSpace = options.headerSpace ?? DEFAULT_HEADER_SPACE;
  const stringGap = options.stringGap ?? DEFAULT_STRING_GAP;
  const bottomPad = options.bottomPad ?? DEFAULT_BOTTOM_PAD;
  const leftMargin = options.leftMargin ?? DEFAULT_LEFT_MARGIN;
  const rightMargin = options.rightMargin ?? DEFAULT_RIGHT_MARGIN;
  const minWidth = options.minWidth ?? DEFAULT_MIN_BOX_WIDTH;

  const strings: ArrayGroupStringLayout[] = [];
  let y = headerSpace;
  let widestWidth = 0;

  stringSizes.forEach((size, i) => {
    const layout = layoutPanels(size, colsPerRow, options);
    strings.push({ size, layout, y });
    widestWidth = Math.max(widestWidth, layout.width);
    y += layout.height;
    if (i < stringSizes.length - 1) y += stringGap;
  });

  const boxH = y + bottomPad;
  const boxW = Math.max(minWidth, leftMargin + widestWidth + rightMargin);

  return { strings, boxW, boxH, widestWidth };
}

/**
 * `arrayGroupHeight(stringSizes, options?)` — convenience wrapper returning just
 * the box height from {@link computeArrayGroupLayout}. Used by `MainDiagram` to
 * place ARRAY-2 and the DC runs with the SAME height logic `ArrayGroupBlock`
 * draws with, so the second array and DC runs never overlap.
 */
export function arrayGroupHeight(
  stringSizes: number[],
  options: ArrayGroupLayoutOptions = {},
): number {
  return computeArrayGroupLayout(stringSizes, options).boxH;
}

// ─── Per-string voltage validation (cold-Voc / MPPT window) ──────────────────

/**
 * Default minimum ambient (design) temperature (°C) used for the cold-Voc
 * correction when the project/store does not carry a site design temperature.
 * Matches the default in `src/utils/sld-calculator.ts` (`ambientTempMin = -10`).
 * Voc rises as temperature falls below STC (25 °C), so a low design temperature
 * is the worst case for maximum string voltage.
 */
export const DEFAULT_AMBIENT_TEMP_MIN = -10;

/**
 * Safety factor applied to the inverter's max DC input voltage to form the hard
 * ceiling for cold string Voc — a 5% margin, matching the `maxInputVoltage *
 * 0.95` used as the max-panels hard limit in `src/utils/sld-calculator.ts`.
 */
export const MAX_INPUT_SAFETY_FACTOR = 0.95;

/**
 * The module fields needed for per-string voltage validation: the electrical
 * subset plus the Voc temperature coefficient (a FRACTION per °C, e.g. -0.0028)
 * used for the cold-temperature Voc correction. `selectedCalc.modSpec` (a full
 * `ModuleSpec`) satisfies this.
 */
export type ModuleVoltageSpec = ModuleElectricalSpec & Pick<ModuleSpec, 'tempCoeffVoc'>;

/**
 * The inverter datasheet fields needed for per-string voltage validation. Both
 * MPPT-window bounds are optional and fall back to the same defaults used by
 * `src/utils/sld-calculator.ts` (`maxInputVoltage * 0.15` / `* 0.9`).
 */
export type InverterVoltageSpec = Pick<
  InverterSpec,
  'maxInputVoltage' | 'minMpptVoltage' | 'maxMpptVoltage'
>;

/** The kind of limit a string violated. */
export type StringWarningKind = 'coldVoc' | 'mpptLow' | 'mpptHigh';

/**
 * One per-string voltage violation, flagged against a SPECIFIC string (never an
 * averaged verdict). Carries the stable `stringId` and its 1-based display
 * number so the sheet can flag the exact offending string (e.g. "S03").
 */
export interface StringVoltageWarning {
  stringId: string;
  stringNo: number;
  kind: StringWarningKind;
  message: string;
}

/**
 * The result of {@link validateStringVoltages}: the per-string warnings plus the
 * limits/temperature used to compute them (so the sheet can show the design
 * temperature and window it validated against).
 */
export interface StringValidationResult {
  warnings: StringVoltageWarning[];
  /** Minimum ambient (design) temperature (°C) used for the cold-Voc check. */
  ambientTempMin: number;
  /** Hard cold-Voc ceiling = `maxInputVoltage * MAX_INPUT_SAFETY_FACTOR`. */
  maxInputCeiling: number;
  /** MPPT-window lower bound used for the Vmpp check. */
  mpptMin: number;
  /** MPPT-window upper bound used for the Vmpp check. */
  mpptMax: number;
}

/** Format a string's display label from its 1-based number (e.g. 3 → "S03"). */
function stringLabel(stringNo: number): string {
  return `S${String(stringNo).padStart(2, '0')}`;
}

/**
 * `validateStringVoltages(inv, modSpec, invSpec, ambientTempMin?)` — run
 * cold-Voc and MPPT-window validation PER STRING and flag the specific
 * violating string ID(s) (design.md Fix Implementation §9; Correctness
 * Property 3). There is NO averaged verdict — each string is checked on its own
 * actual `moduleCount`.
 *
 * For each string:
 *   coldVoc = modSpec.voc * (1 + modSpec.tempCoeffVoc * (ambientTempMin - 25)) * moduleCount
 * (the cold-temperature correction from `src/utils/sld-calculator.ts`, applied
 * to the string's actual length). It is flagged when it exceeds
 * `maxInputVoltage * MAX_INPUT_SAFETY_FACTOR` (the 5% margin ceiling).
 *
 * The string's STC Vmpp (from `calculateElectrical`) is checked against the MPPT
 * window `[mpptMin, mpptMax]`, where `mpptMin = minMpptVoltage ?? maxInputVoltage*0.15`
 * and `mpptMax = maxMpptVoltage ?? maxInputVoltage*0.9` (same fallbacks as the
 * calculator). Below/above the window is flagged.
 *
 * Pure function — no React, no DOM.
 */
export function validateStringVoltages(
  inv: InverterInput,
  modSpec: ModuleVoltageSpec,
  invSpec: InverterVoltageSpec,
  ambientTempMin: number = DEFAULT_AMBIENT_TEMP_MIN,
): StringValidationResult {
  const maxInputCeiling = invSpec.maxInputVoltage * MAX_INPUT_SAFETY_FACTOR;
  const mpptMin = invSpec.minMpptVoltage ?? invSpec.maxInputVoltage * 0.15;
  const mpptMax = invSpec.maxMpptVoltage ?? invSpec.maxInputVoltage * 0.9;

  // Cold-temperature Voc per module (rises as temperature falls below STC).
  const vocAtMinTemp = modSpec.voc * (1 + modSpec.tempCoeffVoc * (ambientTempMin - 25));

  const warnings: StringVoltageWarning[] = [];

  toStringSources(inv).forEach((s, i) => {
    const stringNo = i + 1;
    const label = stringLabel(stringNo);
    const coldVoc = vocAtMinTemp * s.moduleCount;
    const { vmpp } = calculateElectrical(s, modSpec);

    if (coldVoc > maxInputCeiling) {
      warnings.push({
        stringId: s.id,
        stringNo,
        kind: 'coldVoc',
        message: `${label}: cold Voc ${Math.round(coldVoc)} V exceeds 95% of max input (${Math.round(maxInputCeiling)} V)`,
      });
    }
    if (vmpp < mpptMin) {
      warnings.push({
        stringId: s.id,
        stringNo,
        kind: 'mpptLow',
        message: `${label}: Vmpp ${Math.round(vmpp)} V below MPPT min ${Math.round(mpptMin)} V`,
      });
    } else if (vmpp > mpptMax) {
      warnings.push({
        stringId: s.id,
        stringNo,
        kind: 'mpptHigh',
        message: `${label}: Vmpp ${Math.round(vmpp)} V above MPPT max ${Math.round(mpptMax)} V`,
      });
    }
  });

  return { warnings, ambientTempMin, maxInputCeiling, mpptMin, mpptMax };
}
