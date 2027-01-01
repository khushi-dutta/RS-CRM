// =============================================================================
// Structural Design Engine — IS 875 (Part 3) wind design + IS 800 (LSD)
// member capacity checks for solar mounting structures.
//
// Design chain:
//   1. Design wind speed  Vz = Vb · k1 · k2 · k3        (IS 875-3 cl. 6.3)
//   2. Design pressure    pz = 0.6 · Vz²                (IS 875-3 cl. 7.2)
//   3. Net panel pressure q  = pz · Cp,net(tilt)        (free mono-slope roof)
//   4. Load combinations per IS 800 Table 4 (limit state):
//        C1  1.5·(DL + LL)                — gravity
//        C2  1.2·(DL + LL + WL↓)          — gravity + wind
//        C3  0.9·DL − 1.5·WL↑             — uplift (governs anchorage)
//   5. Member checks: bending (Md = Ze·fy/γm0), deflection (≤ span/150),
//      column flexural buckling (IS 800 cl. 7.1, curve c), brace tension.
//   6. Members failing a check are auto-upsized (thickness, then section
//      dimensions); anything still failing is reported as FAIL with the
//      final utilization so the designer can reduce spans instead.
//
// The member spans/tributary widths are representative single-member models
// per structure type (documented at buildMemberModels) — this is design-check
// grade, not a full FEM frame analysis.
// =============================================================================

import type {
  ModuleSpec, MountingConfig, ProfileConfig, StructuralMaterial,
  MemberCheckResult, StructuralReport, SeismicSummary,
  SoilProfile,
  SnowLoadCaseSummary, ThermalExpansionSummary,
} from '../store/types';
import { DEFAULT_COMPONENT_CONFIG } from './StandardPresets';
import { solveFrame, type FrameNode, type FrameElement } from './FrameSolver';
import { solveFrame3D, type Node3D, type Element3D } from './Frame3DSolver';
import { resolveSeismicZone, ZONE_FACTOR, type SeismicZone } from './IndiaSeismicZones';
import { designConnections } from './ConnectionDesign';
import { requiredPileDepthM } from './GeotechModel';
import { analyzeTrackerDynamics } from './TrackerDynamics';

/** Local profile resolution (mirrors MountingStructureEngine.resolveProfile,
 *  duplicated here to avoid a circular module dependency). */
function resolveProfile(
  userInput: Partial<ProfileConfig> | undefined,
  structureType: string,
  role: string,
  globalMaterial: StructuralMaterial,
): ProfileConfig {
  const fallback = DEFAULT_COMPONENT_CONFIG[structureType]?.[role] || DEFAULT_COMPONENT_CONFIG['fixed_tilt_double']['rafter'];
  return { ...fallback, ...userInput };
}

const DEG = Math.PI / 180;
const G = 9.81;

// ─── IS 875 (Part 3) factors ─────────────────────────────────────────────────

/** Table 1 — risk coefficient k1 by basic wind speed for the chosen design life. */
const K1_TABLE: Record<number, { life50: number; life25: number }> = {
  33: { life50: 1.0, life25: 0.94 },
  39: { life50: 1.0, life25: 0.92 },
  44: { life50: 1.0, life25: 0.91 },
  47: { life50: 1.0, life25: 0.90 },
  50: { life50: 1.0, life25: 0.90 },
  55: { life50: 1.0, life25: 0.89 },
};

/** Table 2 — terrain & height factor k2. Height bands (m) → k2 per category. */
const K2_HEIGHTS = [10, 15, 20, 30, 50, 100];
const K2_TABLE: Record<1 | 2 | 3 | 4, number[]> = {
  1: [1.05, 1.09, 1.12, 1.15, 1.20, 1.26],
  2: [1.00, 1.05, 1.07, 1.12, 1.17, 1.24],
  3: [0.91, 0.97, 1.01, 1.06, 1.12, 1.20],
  4: [0.80, 0.80, 0.80, 0.97, 1.10, 1.20],
};

export function terrainHeightFactorK2(heightM: number, category: 1 | 2 | 3 | 4 = 2): number {
  const table = K2_TABLE[category];
  if (heightM <= K2_HEIGHTS[0]) return table[0];
  for (let i = 1; i < K2_HEIGHTS.length; i++) {
    if (heightM <= K2_HEIGHTS[i]) {
      const t = (heightM - K2_HEIGHTS[i - 1]) / (K2_HEIGHTS[i] - K2_HEIGHTS[i - 1]);
      return table[i - 1] + t * (table[i] - table[i - 1]);
    }
  }
  return table[table.length - 1];
}

export function riskCoefficientK1(vbMs: number, designLifeYears: 25 | 50 = 50): number {
  // Snap to the nearest tabulated Vb
  const keys = Object.keys(K1_TABLE).map(Number);
  const vb = keys.reduce((best, k) => Math.abs(k - vbMs) < Math.abs(best - vbMs) ? k : best, keys[0]);
  return designLifeYears === 25 ? K1_TABLE[vb].life25 : K1_TABLE[vb].life50;
}

/**
 * Net pressure coefficient for a tilted open panel plane (free mono-slope
 * roof — IS 875-3 free roofs / solar MMS practice). Worst of pressure and
 * suction; increases with tilt. Flush rooftop arrays (small gap, wind cannot
 * develop full uplift underneath) use a reduced envelope.
 */
export function netPressureCoefficient(tiltDeg: number, structureType: string): number {
  if (structureType === 'flush_roof') return 1.1;
  const t = Math.min(Math.max(tiltDeg, 0), 30);
  const TABLE: Array<[number, number]> = [[0, 1.2], [5, 1.3], [10, 1.4], [15, 1.6], [20, 1.8], [25, 2.0], [30, 2.2]];
  for (let i = 1; i < TABLE.length; i++) {
    if (t <= TABLE[i][0]) {
      const [t0, c0] = TABLE[i - 1];
      const [t1, c1] = TABLE[i];
      return c0 + ((t - t0) / (t1 - t0)) * (c1 - c0);
    }
  }
  return TABLE[TABLE.length - 1][1];
}

export interface WindDesignParams {
  basicWindSpeedMs: number;
  /** Height of the panel plane top above surrounding ground (roof + structure). */
  heightAboveGroundM: number;
  terrainCategory?: 1 | 2 | 3 | 4;
  topographyK3?: number;
  designLifeYears?: 25 | 50;
  tiltDeg: number;
  structureType: string;
}

export interface WindDesignResult {
  k1: number;
  k2: number;
  k3: number;
  VzMs: number;
  pzPa: number;
  cpNet: number;
  /** pz·Cp — the net design wind pressure normal to the panel plane (Pa). */
  designWindPressurePa: number;
}

export function designWindPressure(p: WindDesignParams): WindDesignResult {
  const k1 = riskCoefficientK1(p.basicWindSpeedMs, p.designLifeYears ?? 50);
  const k2 = terrainHeightFactorK2(p.heightAboveGroundM, p.terrainCategory ?? 2);
  const k3 = p.topographyK3 ?? 1.0;
  const Vz = p.basicWindSpeedMs * k1 * k2 * k3;
  const pz = 0.6 * Vz * Vz;
  const cpNet = netPressureCoefficient(p.tiltDeg, p.structureType);
  return { k1, k2, k3, VzMs: Vz, pzPa: pz, cpNet, designWindPressurePa: pz * cpNet };
}

// ─── Section properties ──────────────────────────────────────────────────────

export interface SectionProperties {
  areaM2: number;
  /** Second moment about the bending (strong) axis, m⁴. */
  ixxM4: number;
  /** Elastic section modulus about the strong axis, m³. */
  zxxM3: number;
  /** Minimum radius of gyration (governs buckling), m. */
  rMinM: number;
}

/**
 * Approximate thin-walled section properties from a ProfileConfig. Strong-axis
 * values are exact for SHS/CHS and flange-web approximations for the open
 * sections; r_min uses standard hand-calc ratios for open profiles.
 */
export function sectionProperties(p: ProfileConfig): SectionProperties {
  const t = p.thicknessMm / 1000;
  if (p.profile === 'shs') {
    const w = (p.dimensionsMm.width || 100) / 1000;
    const h = (p.dimensionsMm.height || 100) / 1000;
    const A = 2 * t * (h + w - 2 * t);
    const I = (w * h ** 3 - (w - 2 * t) * (h - 2 * t) ** 3) / 12;
    const Imin = (h * w ** 3 - (h - 2 * t) * (w - 2 * t) ** 3) / 12;
    return { areaM2: A, ixxM4: I, zxxM3: 2 * I / h, rMinM: Math.sqrt(Math.min(I, Imin) / A) };
  }
  if (p.profile === 'chs') {
    const d = (p.dimensionsMm.diameter || 100) / 1000;
    const A = Math.PI * (d - t) * t;
    const I = (Math.PI / 64) * (d ** 4 - (d - 2 * t) ** 4);
    return { areaM2: A, ixxM4: I, zxxM3: 2 * I / d, rMinM: Math.sqrt(I / A) };
  }
  if (p.profile === 'c_channel') {
    const w = (p.dimensionsMm.width || 41) / 1000;
    const h = (p.dimensionsMm.height || 41) / 1000;
    const A = 2 * w * t + (h - 2 * t) * t;
    const I = (t * (h - 2 * t) ** 3) / 12 + 2 * w * t * ((h - t) / 2) ** 2;
    // Weak-axis radius of gyration for channels ≈ 0.3·flange width
    return { areaM2: A, ixxM4: I, zxxM3: 2 * I / h, rMinM: 0.3 * w };
  }
  if (p.profile === 'hat_channel') {
    const tw = (p.dimensionsMm.topWidth || 40) / 1000;
    const h = (p.dimensionsMm.height || 30) / 1000;
    const bl = (p.dimensionsMm.bottomLip || 20) / 1000;
    const A = tw * t + 2 * h * t + 2 * bl * t;
    const I = tw * t * (h / 2) ** 2 + 2 * bl * t * (h / 2) ** 2 + 2 * (t * h ** 3) / 12;
    return { areaM2: A, ixxM4: I, zxxM3: 2 * I / h, rMinM: 0.35 * tw };
  }
  // l_angle — braces (tension) mostly; bending values are rough
  const l1 = (p.dimensionsMm.leg1 || 50) / 1000;
  const l2 = (p.dimensionsMm.leg2 || 50) / 1000;
  const A = (l1 + l2 - t) * t;
  const I = (t * l1 ** 3) / 12;
  return { areaM2: A, ixxM4: I, zxxM3: I / (l1 / 2), rMinM: 0.196 * Math.min(l1, l2) };
}

const MATERIAL_PROPS: Record<StructuralMaterial, { E: number; fy: number }> = {
  steel_galv: { E: 200e9, fy: 250e6 },  // IS 2062 E250
  aluminum: { E: 69e9, fy: 170e6 },     // 6063-T6
  stainless: { E: 193e9, fy: 205e6 },   // SS304
  concrete: { E: 30e9, fy: 25e6 },      // not used for members
};
const GAMMA_M0 = 1.10;

export function snowLoadEnvelope(
  baseSnowLoadKPa: number,
  tiltDeg: number,
  driftFactor = 2,
  unbalancedFactor = 0.5,
): SnowLoadCaseSummary[] {
  const basePa = Math.max(0, baseSnowLoadKPa) * 1000 * Math.max(0, Math.cos(tiltDeg * DEG));
  const imbalance = Math.min(0.9, Math.max(0, unbalancedFactor));
  const drift = Math.max(1, driftFactor);
  const raw: Array<Omit<SnowLoadCaseSummary, 'governing'>> = [
    { name: 'balanced', pressurePa: basePa, coverageFraction: 1, equivalentPressurePa: basePa },
    { name: 'unbalanced_high', pressurePa: basePa * (1 + imbalance), coverageFraction: 0.5, equivalentPressurePa: basePa * (1 + imbalance) / 2 },
    { name: 'unbalanced_low', pressurePa: basePa * (1 - imbalance), coverageFraction: 0.5, equivalentPressurePa: basePa * (1 - imbalance) / 2 },
    { name: 'local_drift', pressurePa: basePa * drift, coverageFraction: 0.25, equivalentPressurePa: basePa * (0.75 + 0.25 * drift) },
  ];
  const maxEquivalent = Math.max(...raw.map(c => c.equivalentPressurePa));
  return raw.map(c => ({
    ...c,
    pressurePa: Math.round(c.pressurePa),
    equivalentPressurePa: Math.round(c.equivalentPressurePa),
    governing: Math.abs(c.equivalentPressurePa - maxEquivalent) < 0.5,
  }));
}

export function designThermalExpansion(
  material: StructuralMaterial,
  uninterruptedLengthM: number,
  temperatureRangeC = 60,
  maxSegmentLengthM?: number,
): ThermalExpansionSummary {
  const coefficients: Record<StructuralMaterial, number> = {
    steel_galv: 12e-6, aluminum: 23e-6, stainless: 17.3e-6, concrete: 10e-6,
  };
  const coefficient = coefficients[material] ?? 12e-6;
  const maxSegment = maxSegmentLengthM ?? (material === 'aluminum' ? 24 : 30);
  const length = Math.max(0, uninterruptedLengthM);
  const count = Math.max(0, Math.ceil(length / maxSegment) - 1);
  const actualSegment = length / Math.max(1, count + 1);
  const movementMm = coefficient * Math.max(0, temperatureRangeC) * length * 1000;
  const minimumJointGapMm = count > 0
    ? Math.ceil(coefficient * Math.max(0, temperatureRangeC) * actualSegment * 1000 * 1.25)
    : 0;
  return {
    material, coefficientPerC: coefficient, temperatureRangeC,
    uninterruptedLengthM: round2(length), movementMm: round2(movementMm),
    maxSegmentLengthM: maxSegment, expansionJointCount: count, minimumJointGapMm,
  };
}

/** IS 800 cl. 7.1.2.1 flexural buckling design stress (curve c, α = 0.49). */
export function columnDesignStress(fy: number, E: number, effLengthM: number, rM: number): number {
  const lambda = effLengthM / Math.max(rM, 1e-6);
  const fcc = (Math.PI ** 2 * E) / lambda ** 2;
  const lambdaBar = Math.sqrt(fy / fcc);
  const phi = 0.5 * (1 + 0.49 * (lambdaBar - 0.2) + lambdaBar ** 2);
  const chi = Math.min(1, 1 / (phi + Math.sqrt(Math.max(phi ** 2 - lambdaBar ** 2, 0))));
  return (chi * fy) / GAMMA_M0;
}

// ─── Member design models per structure type ─────────────────────────────────

interface MemberModel {
  role: 'rail' | 'purlin' | 'rafter' | 'column' | 'brace' | 'torque_tube';
  /** Bending span (m) between supports, or column height for buckling. */
  spanM: number;
  /** Tributary width (m) of panel plane carried per unit length of member. */
  tributaryM: number;
  /** Column effective length factor (cantilever 2.0, braced frame 1.2). */
  kFactor?: number;
  /** Column axial tributary area (m²) — set only for columns. */
  axialAreaM2?: number;
}

/**
 * Representative single-member design models. Spans and tributaries follow
 * how generateStructure actually lays members out for each structure type.
 */
function buildMemberModels(
  structureType: string,
  config: MountingConfig,
  tableHM: number,
  windSpeed: number,
): MemberModel[] {
  const leg = Math.max(config.legSpacingM || 2, 0.5);
  const braced = !!config.bracingEnabled;
  switch (structureType) {
    case 'flush_roof': {
      const lFootSpacing = windSpeed >= 47 ? 1.2 : 1.5;
      return [{ role: 'rail', spanM: lFootSpacing, tributaryM: tableHM / 2 }];
    }
    case 'elevated_roof':
      return [
        { role: 'rail', spanM: leg, tributaryM: tableHM / 2 },
        { role: 'column', spanM: (config.groundClearanceM || 0.2) + 0.3, tributaryM: 0, kFactor: braced ? 1.2 : 2.0, axialAreaM2: leg * tableHM / 2 },
      ];
    case 'ballasted_roof':
      return [
        { role: 'rail', spanM: leg, tributaryM: tableHM / 2 },
        { role: 'rafter', spanM: tableHM * 0.8, tributaryM: leg / 2 },
        { role: 'column', spanM: (config.groundClearanceM || 0.1) + 0.4, tributaryM: 0, kFactor: 1.2, axialAreaM2: leg * tableHM / 2 },
      ];
    case 'fixed_tilt_single':
      return [
        { role: 'purlin', spanM: leg, tributaryM: tableHM / 4 },
        { role: 'rafter', spanM: tableHM, tributaryM: leg },
        { role: 'column', spanM: (config.groundClearanceM || 0.8) + tableHM / 2 * Math.sin((config.tilt || 15) * DEG), tributaryM: 0, kFactor: braced ? 1.2 : 2.0, axialAreaM2: leg * tableHM },
        ...(braced ? [{ role: 'brace' as const, spanM: tableHM, tributaryM: 0 }] : []),
      ];
    case 'fixed_tilt_double':
      return [
        { role: 'purlin', spanM: leg, tributaryM: tableHM / 4 },
        { role: 'rafter', spanM: tableHM * 0.7, tributaryM: leg },
        { role: 'column', spanM: (config.groundClearanceM || 0.6) + 0.5, tributaryM: 0, kFactor: braced ? 1.2 : 2.0, axialAreaM2: leg * tableHM / 2 },
        ...(braced ? [{ role: 'brace' as const, spanM: tableHM, tributaryM: 0 }] : []),
      ];
    case 'east_west':
      return [
        { role: 'rail', spanM: leg, tributaryM: tableHM / 4 },
        { role: 'rafter', spanM: tableHM / 2, tributaryM: leg },
        { role: 'column', spanM: (config.groundClearanceM || 0.5) + 0.35, tributaryM: 0, kFactor: 1.2, axialAreaM2: leg * tableHM },
      ];
    case 'sat_single_axis':
      return [
        { role: 'torque_tube', spanM: leg, tributaryM: tableHM },
        { role: 'column', spanM: (config.groundClearanceM || 1.2) + 0.35, tributaryM: 0, kFactor: 2.0, axialAreaM2: leg * tableHM },
      ];
    default:
      return [{ role: 'rail', spanM: 1.5, tributaryM: tableHM / 2 }];
  }
}

// ─── Auto-upsizing ladder ────────────────────────────────────────────────────

function upsizeProfile(p: ProfileConfig, step: number): ProfileConfig {
  // Steps 1-2: thicken; steps 3+: also grow section dimensions
  const thick = Math.round(p.thicknessMm * (1 + 0.25 * Math.min(step, 2)) * 10) / 10;
  const dimScale = step >= 3 ? 1 + 0.25 * (step - 2) : 1;
  const dims = { ...p.dimensionsMm };
  for (const k of Object.keys(dims) as Array<keyof typeof dims>) {
    if (typeof dims[k] === 'number') dims[k] = Math.round((dims[k] as number) * dimScale);
  }
  return { ...p, thicknessMm: thick, dimensionsMm: dims, source: 'preset' };
}

function profileLabel(p: ProfileConfig): string {
  const d = p.dimensionsMm;
  const dims = p.profile === 'chs' ? `Ø${d.diameter}`
    : p.profile === 'hat_channel' ? `${d.topWidth}×${d.height}`
    : p.profile === 'l_angle' ? `${d.leg1}×${d.leg2}`
    : `${d.width}×${d.height}`;
  return `${p.profile} ${dims}×${p.thicknessMm}mm ${p.material}`;
}

// ─── IS 1893 (Part 1) seismic design ─────────────────────────────────────────

export interface SeismicInput {
  siteLat?: number;
  siteLng?: number;
  /** Explicit zone override (else resolved from coordinates). */
  zone?: SeismicZone;
  /** Importance factor I (IS 1893 Table 8; 1.0 general, 1.5 important). */
  importanceFactor?: number;
  /** Response reduction factor R (IS 1893 Table 9; ~4 for OMRF steel). */
  responseReduction?: number;
  /** Soil type: I rock/hard, II medium, III soft (spectrum shape). */
  soilType?: 'I' | 'II' | 'III';
  /** Fundamental period T (s). Solar tables are stiff & short — default 0.3s. */
  periodS?: number;
}

export interface SeismicResult {
  zone: SeismicZone;
  Z: number;
  I: number;
  R: number;
  soilType: 'I' | 'II' | 'III';
  periodS: number;
  /** Spectral acceleration coefficient Sa/g from the design spectrum. */
  saOverG: number;
  /** Design horizontal seismic coefficient Ah = (Z/2)(I/R)(Sa/g). */
  Ah: number;
  reference: string;
}

/** IS 1893 design response-spectrum Sa/g for 5% damping, per soil type. */
export function spectralAcceleration(T: number, soil: 'I' | 'II' | 'III'): number {
  const t = Math.max(T, 0.01);
  if (soil === 'I') {
    if (t < 0.10) return 1 + 15 * t;
    if (t <= 0.40) return 2.5;
    return Math.min(2.5, 1.0 / t);
  }
  if (soil === 'II') {
    if (t < 0.10) return 1 + 15 * t;
    if (t <= 0.55) return 2.5;
    return Math.min(2.5, 1.36 / t);
  }
  // soil III (soft)
  if (t < 0.10) return 1 + 15 * t;
  if (t <= 0.67) return 2.5;
  return Math.min(2.5, 1.67 / t);
}

/** Compute the IS 1893 design horizontal seismic coefficient Ah for a site. */
export function computeSeismic(input: SeismicInput): SeismicResult {
  const resolved = (typeof input.siteLat === 'number' && typeof input.siteLng === 'number')
    ? resolveSeismicZone(input.siteLat, input.siteLng)
    : null;
  const zone = input.zone ?? resolved?.zone ?? 'III';
  const Z = ZONE_FACTOR[zone];
  const I = input.importanceFactor ?? 1.0;
  const R = input.responseReduction ?? 4.0;
  const soilType = input.soilType ?? 'II';
  const periodS = input.periodS ?? 0.30;
  const saOverG = spectralAcceleration(periodS, soilType);
  const Ah = (Z / 2) * (I / R) * saOverG;
  return {
    zone, Z, I, R, soilType, periodS,
    saOverG: round2(saOverG),
    Ah: Math.round(Ah * 10000) / 10000,
    reference: resolved?.reference ?? 'default',
  };
}

// ─── Portal-frame analysis (ground-mount bents) ──────────────────────────────

const PORTAL_TYPES = ['fixed_tilt_single', 'fixed_tilt_double', 'east_west'];

export interface FrameDemands {
  /** Governing column axial force (N); + tension, − compression. */
  columnAxialN: number;
  /** Governing column bending moment (N·m) — knee/base moment from sway. */
  columnMomentNm: number;
  /** Governing rafter/beam bending moment (N·m). */
  rafterMomentNm: number;
  /** Peak lateral sway of the frame (mm). */
  swayMm: number;
  solved: boolean;
}

/**
 * Build and solve a single cross-section bent (portal) for a tilted ground
 * mount, returning the governing member forces from real frame action. The
 * bent carries the wind/gravity UDL on the rafter and resolves it through the
 * knee joints into the columns — capturing sway moments the tributary-area
 * model misses. Loads use a nominal section (forces are near section-invariant
 * for this lightly-indeterminate frame).
 */
export function solvePortalFrame(
  config: MountingConfig,
  tableHeightM: number,
  netPressurePa: number,       // governing factored normal pressure
  lateralPressurePa: number,   // factored pressure for horizontal wind component
): FrameDemands {
  const tilt = config.tilt * DEG;
  const run = tableHeightM * Math.cos(tilt);
  const rise = tableHeightM * Math.sin(tilt);
  const hFront = (config.groundClearanceM || 0.6) + 0.1;
  const hBack = hFront + rise;
  const bentSpacing = Math.max(config.legSpacingM || 2, 0.5);

  const nodes: FrameNode[] = [
    { x: 0, y: 0 }, { x: 0, y: hFront },
    { x: run, y: hBack }, { x: run, y: 0 },
  ];
  // Nominal section — a mid-range SHS — just for the analysis.
  const E = 200e9, A = 1.2e-3, I = 3e-6;
  const rafterUdlN = netPressurePa * bentSpacing;      // per rafter length
  const wx = lateralPressurePa * bentSpacing * Math.sin(tilt);
  const wy = -rafterUdlN * Math.cos(tilt);
  const elements: FrameElement[] = [
    { ni: 0, nj: 1, E, A, I },                          // front column
    { ni: 1, nj: 2, E, A, I, wx, wy },                  // rafter (loaded)
    { ni: 3, nj: 2, E, A, I },                          // back column
  ];
  const sol = solveFrame(nodes, elements,
    [{ node: 0, ux: true, uy: true, rz: true }, { node: 3, ux: true, uy: true, rz: true }], []);

  if (!sol.ok) return { columnAxialN: 0, columnMomentNm: 0, rafterMomentNm: 0, swayMm: 0, solved: false };

  const frontCol = sol.elements[0], rafter = sol.elements[1], backCol = sol.elements[2];
  const columnAxialN = Math.max(Math.abs(frontCol.axialN), Math.abs(backCol.axialN));
  const columnMomentNm = Math.max(Math.abs(frontCol.momentI), Math.abs(frontCol.momentJ), Math.abs(backCol.momentI), Math.abs(backCol.momentJ));
  const swayMm = Math.max(Math.abs(sol.displacements[1 * 3]), Math.abs(sol.displacements[2 * 3])) * 1000;

  return { columnAxialN, columnMomentNm, rafterMomentNm: rafter.momentNm, swayMm, solved: true };
}

/**
 * Full 3D table model: several bents across the table width tied by
 * longitudinal front/back purlins, so torsion (from spanwise-varying edge-zone
 * wind) and end-bay effects are captured — things a single 2D bent misses.
 * Edge bays carry an amplified wind pressure per IS 875 edge zones, which is
 * what drives purlin torsion. Returns the governing 3D member demands.
 */
export interface Frame3DDemands extends FrameDemands {
  purlinTorsionNm: number;
  purlinMomentNm: number;
}

export function solveTableFrame3D(
  config: MountingConfig,
  tableHeightM: number,
  tableWidthM: number,
  netPressurePa: number,
): Frame3DDemands {
  const fail: Frame3DDemands = { columnAxialN: 0, columnMomentNm: 0, rafterMomentNm: 0, swayMm: 0, solved: false, purlinTorsionNm: 0, purlinMomentNm: 0 };
  const tilt = config.tilt * DEG;
  const run = tableHeightM * Math.cos(tilt);
  const rise = tableHeightM * Math.sin(tilt);
  const hFront = (config.groundClearanceM || 0.6) + 0.1;
  const hBack = hFront + rise;
  const bentSpacing = Math.max(config.legSpacingM || 2, 0.5);
  const nBents = Math.max(2, Math.min(6, Math.round(tableWidthM / bentSpacing) + 1));

  const E = 200e9, GG = 80e9, A = 1.2e-3, Iy = 3e-6, Iz = 3e-6, Jt = 2e-6;
  const sec = { E, G: GG, A, Iy, Iz, J: Jt };

  const nodes: Node3D[] = [];
  for (let b = 0; b < nBents; b++) {
    const x = b * bentSpacing;
    nodes.push({ x, y: 0, z: 0 });         // front base   b*4+0
    nodes.push({ x, y: 0, z: hFront });    // front top    b*4+1
    nodes.push({ x, y: run, z: 0 });       // back base    b*4+2
    nodes.push({ x, y: run, z: hBack });   // back top     b*4+3
  }

  const elements: Element3D[] = [];
  const rafterIdx: number[] = [];
  const purlinIdx: number[] = [];
  for (let b = 0; b < nBents; b++) {
    const fb = b * 4, ft = b * 4 + 1, bb = b * 4 + 2, bt = b * 4 + 3;
    // Edge bents (first & last) carry amplified wind → torsion source.
    const edge = (b === 0 || b === nBents - 1) ? 1.4 : 1.0;
    const w = netPressurePa * bentSpacing * edge;
    const wz = -w * Math.cos(tilt);
    const wy = w * Math.sin(tilt);
    elements.push({ ni: fb, nj: ft, ...sec });          // front post
    elements.push({ ni: bb, nj: bt, ...sec });          // back post
    rafterIdx.push(elements.length);
    elements.push({ ni: ft, nj: bt, ...sec, wy, wz });  // rafter (loaded)
    if (b > 0) {
      purlinIdx.push(elements.length);
      elements.push({ ni: (b - 1) * 4 + 1, nj: ft, ...sec }); // front purlin
      purlinIdx.push(elements.length);
      elements.push({ ni: (b - 1) * 4 + 3, nj: bt, ...sec }); // back purlin
    }
  }

  const supports = [];
  for (let b = 0; b < nBents; b++) {
    supports.push({ node: b * 4, ux: true, uy: true, uz: true, rx: true, ry: true, rz: true });
    supports.push({ node: b * 4 + 2, ux: true, uy: true, uz: true, rx: true, ry: true, rz: true });
  }

  const sol = solveFrame3D(nodes, elements, supports, []);
  if (!sol.ok) return fail;

  let columnAxialN = 0, columnMomentNm = 0, rafterMomentNm = 0, purlinTorsionNm = 0, purlinMomentNm = 0;
  // Classify each element by geometry (posts are vertical, in a Y-constant
  // plane) and by the rafter/purlin index sets.
  elements.forEach((el, i) => {
    const r = sol.elements[i];
    const isPost = Math.abs(nodes[el.ni].z - nodes[el.nj].z) > 0.3 && nodes[el.ni].y === nodes[el.nj].y;
    if (isPost) {
      columnAxialN = Math.max(columnAxialN, Math.abs(r.axialN));
      columnMomentNm = Math.max(columnMomentNm, r.momentYNm, r.momentZNm);
    } else if (rafterIdx.includes(i)) {
      rafterMomentNm = Math.max(rafterMomentNm, Math.hypot(r.momentYNm, r.momentZNm));
    } else if (purlinIdx.includes(i)) {
      purlinTorsionNm = Math.max(purlinTorsionNm, r.torsionNm);
      purlinMomentNm = Math.max(purlinMomentNm, r.momentYNm, r.momentZNm);
    }
  });
  const swayMm = Math.max(...sol.displacements.filter((_, i) => i % 6 === 1).map(Math.abs)) * 1000;

  return { columnAxialN, columnMomentNm, rafterMomentNm, swayMm, solved: true, purlinTorsionNm, purlinMomentNm };
}

// ─── Main orchestration ──────────────────────────────────────────────────────

export interface StructuralDesignInput {
  config: MountingConfig;
  moduleSpec: ModuleSpec;
  /** Panel-table dimension along the slope (m): rows × module height. */
  tableHeightM: number;
  /** Panel-table width (m): columns × module width. Enables the 3D table model. */
  tableWidthM?: number;
  /** Actual module count in the governing as-drawn table. */
  tableModuleCount?: number;
  /** Height of structure top above surrounding ground (roof + clearance + rise). */
  heightAboveGroundM: number;
  /** Site coordinates for IS 1893 seismic zone resolution. */
  siteLat?: number;
  siteLng?: number;
  /** Optional seismic design parameter overrides. */
  seismic?: SeismicInput;
}

export interface StructuralDesignOutput {
  report: StructuralReport;
  /** Profiles after auto-upsizing (only roles that were checked). */
  components: Record<string, ProfileConfig>;
}

const MAX_UPSIZE_STEPS = 5;

export function runStructuralDesign(input: StructuralDesignInput): StructuralDesignOutput {
  const { config, moduleSpec } = input;
  const wind = designWindPressure({
    basicWindSpeedMs: config.basicWindSpeedMs || 47,
    heightAboveGroundM: input.heightAboveGroundM,
    terrainCategory: config.terrainCategory ?? 2,
    topographyK3: config.topographyK3 ?? 1.0,
    designLifeYears: config.designLifeYears ?? 50,
    tiltDeg: config.tilt,
    structureType: config.structureType,
  });

  // ── Panel-plane loads (Pa, normal to plane) ────────────────────────────────
  const moduleAreaM2 = (moduleSpec.lengthMm / 1000) * (moduleSpec.widthMm / 1000);
  const deadPa = ((moduleSpec.weightKg || 25) * G) / moduleAreaM2 + 60; // modules + structure allowance
  const snowCases = snowLoadEnvelope(
    config.snowLoadKPa || 0, config.tilt,
    config.snowDriftFactor ?? 2, config.unbalancedSnowFactor ?? 0.5,
  );
  const livePa = Math.max(...snowCases.map(c => c.equivalentPressurePa));
  const localSnowPeakPa = Math.max(...snowCases.map(c => c.pressurePa));
  const windPa = wind.designWindPressurePa;

  // ── IS 1893 seismic: base shear from the seismic weight (dead load) ─────────
  const seismic = computeSeismic({
    siteLat: input.siteLat, siteLng: input.siteLng, ...(input.seismic || {}),
  });
  // Seismic lateral pressure (horizontal equivalent) = Ah × seismic weight.
  // Seismic weight is the dead load only (IS 1893 cl. 7.3.1 — no live/snow for
  // roofs like this). Wind's lateral component is windPa; the larger governs.
  const seismicLateralPa = seismic.Ah * deadPa;
  const windLateralPa = windPa * Math.sin(config.tilt * DEG); // in-plane horizontal component
  const seismicGoverns = seismicLateralPa > windLateralPa;
  const governingLateralPa = Math.max(windLateralPa, seismicLateralPa);

  // Load combinations (IS 800 Table 4): gravity, gravity+wind, uplift, and the
  // seismic pair. EL uses the governing lateral pressure.
  const comboDownPa = Math.max(
    1.5 * (deadPa + livePa),                    // C1 gravity
    1.2 * (deadPa + livePa + windPa),           // C2 gravity + wind
    1.2 * (deadPa + livePa + seismicLateralPa), // C4 gravity + seismic
  );
  const comboUpPa = Math.max(
    0,
    1.5 * windPa - 0.9 * deadPa,                // C3 wind uplift
    1.5 * seismicLateralPa - 0.9 * deadPa,      // C5 seismic
  );
  const servicePa = deadPa + livePa + windPa;                  // deflection (unfactored)
  const designPa = Math.max(comboDownPa, comboUpPa);
  const localDriftDesignPa = Math.max(designPa, 1.5 * (deadPa + localSnowPeakPa));

  const models = buildMemberModels(config.structureType, config, input.tableHeightM, config.basicWindSpeedMs || 47);
  const checks: MemberCheckResult[] = [];
  const components: Record<string, ProfileConfig> = {};

  // Real frame analysis for portal-type ground mounts: captures sway moments &
  // wind-induced column axial the tributary model misses. The larger of the
  // frame demand and the analytical demand governs each member check.
  const frame = PORTAL_TYPES.includes(config.structureType)
    ? solvePortalFrame(config, input.tableHeightM, designPa, governingLateralPa)
    : null;

  // Full 3D table model — captures torsion & end-bay effects across the width.
  // Its column axial / rafter moment supersede the 2D bent when larger, and it
  // adds a purlin torsion demand the 2D model cannot see.
  const tableWidthM = input.tableWidthM ?? input.tableHeightM * 1.5;
  const frame3d = PORTAL_TYPES.includes(config.structureType)
    ? solveTableFrame3D(config, input.tableHeightM, tableWidthM, designPa)
    : null;
  const frameColAxialN = Math.max(frame?.solved ? Math.abs(frame.columnAxialN) : 0, frame3d?.solved ? Math.abs(frame3d.columnAxialN) : 0);
  const frameColMomentNm = Math.max(frame?.solved ? frame.columnMomentNm : 0, frame3d?.solved ? frame3d.columnMomentNm : 0);
  const frameRafterMomentNm = Math.max(frame?.solved ? frame.rafterMomentNm : 0, frame3d?.solved ? frame3d.rafterMomentNm : 0);

  for (const model of models) {
    // User-overridden profiles are checked as-is but never auto-replaced.
    const userOverride = config.components?.[model.role];
    let profile = resolveProfile(userOverride, config.structureType, model.role, config.material);
    let upsized = false;

    for (let step = 0; step <= MAX_UPSIZE_STEPS; step++) {
      if (step > 0) {
        if (userOverride) break; // respect explicit user choice
        profile = upsizeProfile(resolveProfile(undefined, config.structureType, model.role, config.material), step);
        upsized = true;
      }
      const sec = sectionProperties(profile);
      const mat = MATERIAL_PROPS[profile.material] || MATERIAL_PROPS.steel_galv;
      const results: MemberCheckResult[] = [];

      if (model.role === 'column') {
        // Governing axial: larger of tributary estimate and frame-solved axial.
        const analyticalAxialN = designPa * (model.axialAreaM2 || 1);
        const axialN = Math.max(analyticalAxialN, frameColAxialN);
        const effLen = (model.kFactor || 2.0) * model.spanM;
        const fcd = columnDesignStress(mat.fy, mat.E, effLen, sec.rMinM);
        const capN = fcd * sec.areaM2;
        // Beam-column interaction (IS 800 cl. 9.3, simplified): axial + frame
        // knee moment must jointly satisfy N/Nd + M/Md ≤ 1.
        if (frameColMomentNm > 1) {
          const Md = (sec.zxxM3 * mat.fy) / GAMMA_M0;
          const interaction = axialN / capN + frameColMomentNm / Md;
          results.push(mkCheck(model.role, profile, 'buckling', round2(interaction * (capN / 1000)), capN / 1000, 'kN', upsized));
        } else {
          results.push(mkCheck(model.role, profile, 'buckling', axialN / 1000, capN / 1000, 'kN', upsized));
        }
      } else if (model.role === 'brace') {
        const tensionN = comboUpPa * (config.legSpacingM || 2) * input.tableHeightM * 0.35;
        const capN = (sec.areaM2 * mat.fy) / GAMMA_M0;
        results.push(mkCheck(model.role, profile, 'tension', tensionN / 1000, capN / 1000, 'kN', upsized));
      } else {
        const memberPressurePa = ['purlin', 'rail', 'rafter'].includes(model.role) ? localDriftDesignPa : designPa;
        const wNpm = memberPressurePa * Math.max(model.tributaryM, 0.05); // N/m
        const analyticalM = (wNpm * model.spanM ** 2) / 8;
        // For rafters, prefer the frame-solved moment when it is larger.
        const M = (model.role === 'rafter' && frameRafterMomentNm > 0)
          ? Math.max(analyticalM, frameRafterMomentNm)
          : analyticalM;
        const Md = (sec.zxxM3 * mat.fy) / GAMMA_M0;
        results.push(mkCheck(model.role, profile, 'bending', M / 1000, Md / 1000, 'kNm', upsized));

        // Purlins in the 3D model carry torsion from spanwise-varying wind —
        // check combined bending + torsion shear stress.
        if (model.role === 'purlin' && frame3d?.solved && frame3d.purlinTorsionNm > 1) {
          const tauCap = (0.6 * mat.fy) / GAMMA_M0;           // shear yield
          const tau = frame3d.purlinTorsionNm / (2 * sec.zxxM3 * 0.5); // ~thin-wall torsion shear proxy
          results.push(mkCheck(model.role, profile, 'tension', round2(tau / 1e6), round2(tauCap / 1e6), 'MPa', upsized));
        }

        const wService = servicePa * Math.max(model.tributaryM, 0.05);
        const delta = (5 * wService * model.spanM ** 4) / (384 * mat.E * sec.ixxM4);
        const limit = model.spanM / 150;
        results.push(mkCheck(model.role, profile, 'deflection', delta * 1000, limit * 1000, 'mm', upsized));
      }

      const worst = Math.max(...results.map(r => r.utilization));
      if (worst <= 1.0 || step === MAX_UPSIZE_STEPS || userOverride) {
        checks.push(...results);
        components[model.role] = profile;
        break;
      }
    }
  }

  // ── Foundation uplift (per support point) ──────────────────────────────────
  const columnModel = models.find(m => m.role === 'column');
  const upliftPerSupportKN = columnModel
    ? (comboUpPa * (columnModel.axialAreaM2 || 1)) / 1000
    : (comboUpPa * (config.legSpacingM || 1.5) * input.tableHeightM / 2) / 1000;

  // Seismic base shear per support = Ah × dead weight over the support's
  // tributary table area.
  const tributaryAreaM2 = columnModel
    ? (columnModel.axialAreaM2 || (config.legSpacingM || 2) * input.tableHeightM / 2)
    : (config.legSpacingM || 2) * input.tableHeightM / 2;
  const seismicBaseShearPerSupportKN = (seismic.Ah * deadPa * tributaryAreaM2) / 1000;
  const seismicSummary: SeismicSummary = {
    zone: seismic.zone, Z: seismic.Z,
    importanceFactor: seismic.I, responseReduction: seismic.R,
    soilType: seismic.soilType, saOverG: seismic.saOverG, Ah: seismic.Ah,
    baseShearPerSupportKN: round2(seismicBaseShearPerSupportKN),
    governs: seismicGoverns ? 'seismic' : 'wind',
    reference: seismic.reference,
  };

  // Capacity-design the representative table connections from the same
  // governing forces used for member sizing. Bolt quantities are consumed by
  // the BOM later, replacing the former fixed four-bolts-per-member estimate.
  const purlinModel = models.find(m => m.role === 'purlin' || m.role === 'rail');
  const rafterModel = models.find(m => m.role === 'rafter' || m.role === 'torque_tube');
  const columnProfile = components.column;
  const columnDims = columnProfile?.dimensionsMm;
  const columnWidthMm = columnDims?.width ?? columnDims?.diameter ?? config.columnSectionMm ?? 100;
  const connectionDesign = designConnections({
    purlinReactionKN: purlinModel
      ? designPa * Math.max(purlinModel.tributaryM, 0.05) * purlinModel.spanM / 2 / 1000
      : designPa * input.tableHeightM / 4 / 1000,
    rafterShearKN: rafterModel
      ? designPa * Math.max(rafterModel.tributaryM, 0.05) * rafterModel.spanM / 2 / 1000
      : designPa * input.tableHeightM / 2 / 1000,
    rafterTensionKN: comboUpPa * (config.legSpacingM || 2) * input.tableHeightM / 4 / 1000,
    columnAxialCompressionKN: Math.max(
      frameColAxialN / 1000,
      designPa * (columnModel?.axialAreaM2 || tributaryAreaM2) / 1000,
    ),
    columnMomentKNm: frameColMomentNm / 1000,
    baseShearKN: governingLateralPa * tributaryAreaM2 / 1000,
    upliftPerSupportKN,
    moduleUpliftKN: comboUpPa * moduleAreaM2 / 1000,
    connectedPlateThicknessMm: Math.max(4, Math.min(12, columnProfile?.thicknessMm ?? 6)),
    columnWidthMm,
  });

  let trackerDynamics;
  if (config.structureType === 'sat_single_axis') {
    const tube = components.torque_tube ?? resolveProfile(undefined, config.structureType, 'torque_tube', config.material);
    const tubeDiameterM = (tube.dimensionsMm.diameter ?? tube.dimensionsMm.width ?? 150) / 1000;
    const column = components.column ?? resolveProfile(undefined, config.structureType, 'column', config.material);
    trackerDynamics = analyzeTrackerDynamics({
      axisLengthM: tableWidthM,
      chordM: input.tableHeightM,
      supportSpacingM: Math.max(0.5, config.legSpacingM),
      columnHeightM: Math.max(0.5, config.groundClearanceM + 0.35),
      moduleMassKgM2: (moduleSpec.weightKg || 25) / moduleAreaM2,
      tubeDiameterM,
      tubeThicknessM: tube.thicknessMm / 1000,
      columnSecondMomentM4: sectionProperties(column).ixxM4,
      designWindSpeedMs: wind.VzMs,
      designPressurePa: wind.pzPa,
      currentAngleDeg: config.trackerRotationDeg ?? 0,
      stowAngleDeg: config.trackerStowAngleDeg ?? 0,
      dampingRatio: config.trackerDampingRatio ?? 0.02,
      designLifeYears: config.designLifeYears ?? 25,
      fatigueCyclesPerDay: config.trackerFatigueCyclesPerDay ?? 2,
      bearingRatedTorqueKNm: config.bearingRatedTorqueKNm ?? 12,
      driveRatedTorqueKNm: config.driveRatedTorqueKNm ?? 35,
    });
  }
  const thermalExpansion = designThermalExpansion(
    config.material, tableWidthM, config.temperatureRangeC ?? 60, config.maxExpansionLengthM,
  );

  const notes: string[] = [];
  notes.push(`IS 1893 seismic: Zone ${seismic.zone} (Z=${seismic.Z}), Ah=${seismic.Ah}. Lateral action governed by ${seismicGoverns ? 'SEISMIC' : 'WIND'}.`);
  if (frame3d?.solved) {
    notes.push(`3D table analysis: column axial ${round2(Math.abs(frameColAxialN) / 1000)} kN, rafter moment ${round2(frameRafterMomentNm / 1000)} kNm, purlin torsion ${round2(frame3d.purlinTorsionNm / 1000)} kNm, sway ${round2(frame3d.swayMm)} mm.`);
  } else if (frame?.solved) {
    notes.push(`Frame analysis: column axial ${round2(Math.abs(frame.columnAxialN) / 1000)} kN, knee moment ${round2(frame.columnMomentNm / 1000)} kNm, sway ${round2(frame.swayMm)} mm.`);
  }
  if (trackerDynamics) {
    notes.push(`Tracker dynamics: ${trackerDynamics.bendingFrequencyHz} Hz bending, ${trackerDynamics.torsionalFrequencyHz} Hz torsion; ${trackerDynamics.governing} governs (${trackerDynamics.status}).`);
  }
  const failing = checks.filter(c => c.status === 'FAIL');
  if (failing.length > 0) {
    notes.push(`${failing.length} check(s) exceed capacity even after auto-upsizing — reduce leg spacing or table size, or select heavier sections.`);
  }

  return {
    report: {
      basicWindSpeedMs: config.basicWindSpeedMs || 47,
      k1: wind.k1, k2: wind.k2, k3: wind.k3,
      designWindSpeedMs: round2(wind.VzMs),
      designWindPressurePa: Math.round(wind.pzPa),
      cpNet: wind.cpNet,
      netPanelPressureDownPa: Math.round(comboDownPa),
      netPanelPressureUpPa: Math.round(comboUpPa),
      deadLoadPa: Math.round(deadPa),
      liveLoadPa: Math.round(livePa),
      combos: ['1.5(DL+LL)', '1.2(DL+LL+WL)', '0.9DL−1.5WL (uplift)', '1.2(DL+LL+EL)', '0.9DL−1.5EL (seismic)'],
      upliftPerSupportKN: round2(upliftPerSupportKN),
      checks,
      notes,
      seismic: seismicSummary,
      connections: connectionDesign,
      trackerDynamics,
      snowCases,
      thermalExpansion,
      tableFootprint: {
        widthM: round2(tableWidthM), heightM: round2(input.tableHeightM),
        moduleCount: input.tableModuleCount ?? Math.max(1, Math.round((tableWidthM * input.tableHeightM) / moduleAreaM2)), source: 'as_drawn',
      },
    },
    components,
  };
}

/**
 * Foundation embedment needed to resist uplift with a 1.1 safety factor.
 * Resistance model depends on the foundation type:
 *  - pile:        skin friction (conservative 25 kPa) over the shaft surface
 *  - screw_pile:  helix anchorage (40 kPa equivalent skin friction)
 *  - rcc_footing: self-weight of a square pad (min 0.6 m wide, 24 kN/m³)
 *  - ballast / l_foot / roof_hook: resistance is ballast mass / anchor
 *    pull-out, not embedment — depth stays at the configured minimum.
 */
export function requiredFoundationDepthM(
  upliftKN: number,
  foundationType: string,
  widthM: number,
  minDepthM: number,
  soilProfile?: SoilProfile,
  lateralKN = 0,
): number {
  if (upliftKN <= 0) return minDepthM;
  if (soilProfile && (foundationType === 'pile' || foundationType === 'screw_pile')) {
    return requiredPileDepthM(
      soilProfile, foundationType, widthM, upliftKN, lateralKN, minDepthM, 8,
    );
  }
  const demand = 1.1 * upliftKN; // kN
  let depth = minDepthM;
  if (foundationType === 'pile' || foundationType === 'screw_pile') {
    const skinFrictionKPa = foundationType === 'screw_pile' ? 40 : 25;
    depth = demand / (Math.PI * Math.max(widthM, 0.15) * skinFrictionKPa);
  } else if (foundationType === 'rcc_footing') {
    const w = Math.max(widthM, 0.6);
    depth = demand / (w * w * 24); // concrete unit weight 24 kN/m³
  } else {
    return minDepthM;
  }
  return Math.min(Math.max(minDepthM, depth), 3.0);
}

/** Ballast mass (kg) needed per support point to resist uplift ×1.1. */
export function requiredBallastKgPerSupport(upliftKN: number): number {
  return Math.max(0, Math.round((1.1 * upliftKN * 1000) / G));
}

function mkCheck(
  role: string, profile: ProfileConfig, check: MemberCheckResult['check'],
  demand: number, capacity: number, unit: string, upsized: boolean,
): MemberCheckResult {
  const utilization = capacity > 0 ? demand / capacity : 99;
  return {
    role, profileLabel: profileLabel(profile), check,
    demand: round2(demand), capacity: round2(capacity), unit,
    utilization: round2(utilization),
    status: utilization <= 1.0 ? 'PASS' : 'FAIL',
    upsized,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
