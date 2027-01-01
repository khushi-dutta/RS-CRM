// =============================================================================
// Wire Size Calculator (India / IEC Standards) — Arka360-style engine
// -----------------------------------------------------------------------------
// Implements accurate cable sizing for both DC (string) and AC wiring segments.
//
// Formulas (validated against Arka360 reference values):
//   I_design   = I_op × (1 + safetyMargin%/100)
//   R          = ρ × L / (A × runs)                 (Ω, single conductor / run-bank)
//   V_drop     = k × I_design × R                   (V)   k = 2 (DC/1φ), √3 (3φ)
//   A_calc     = k × I_design × ρ × L / (V_allow × runs)   (mm² required for V-drop)
//   P_loss     = m × I_design² × R                  (W)  m = 2 (DC/1φ), 3 (3φ)
//   %V_drop    = V_drop / V_dropBase × 100
//   %P_loss    = P_loss / P_base × 100
//
//   DC:  V_dropBase = string Vmpp,  V_allowBase = string Voc,  P_base = Voc × I_op
//   AC:  V_dropBase = V_allowBase = nominal line voltage,
//        P_base = (√3 or 1) × V × I_op
// =============================================================================

// ─── Constants ───────────────────────────────────────────────────────────────

/** Resistivity (Ω·mm²/m) at ~20 °C reference (IS 8130 / IEC 60228). */
export const RESISTIVITY: Record<'copper' | 'aluminium', number> = {
  copper: 0.0172,
  aluminium: 0.0282,
};

/** Standard commercial cable cross-sections (mm²). */
export const STANDARD_WIRE_SIZES = [
  1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400, 500, 630,
];

/**
 * Current carrying capacity (A) — copper conductor, PVC/XLPE, reference install.
 * Anchored to Arka360 reference points (1.5→17.5, 2.5→24, 25→89).
 * Aluminium derived as ~0.78× copper.
 */
const AMPACITY_COPPER: Record<number, number> = {
  1.5: 17.5,
  2.5: 24,
  4: 31,
  6: 40,
  10: 54,
  16: 73,
  25: 89,
  35: 110,
  50: 134,
  70: 171,
  95: 207,
  120: 239,
  150: 275,
  185: 314,
  240: 369,
  300: 426,
  400: 500,
  500: 576,
  630: 656,
};

export function getAmpacity(sizeMm2: number, cableType: 'copper' | 'aluminium'): number {
  const base = AMPACITY_COPPER[sizeMm2] ?? 0;
  return cableType === 'aluminium' ? Math.round(base * 0.78) : base;
}

/** Smallest standard size whose value is ≥ target (or the largest available). */
export function nextStandardSize(target: number): number {
  for (const s of STANDARD_WIRE_SIZES) {
    if (s >= target) return s;
  }
  return STANDARD_WIRE_SIZES[STANDARD_WIRE_SIZES.length - 1];
}

// ─── Segment Calculation (new, comprehensive) ────────────────────────────────

export type PhaseType = 'dc' | 'single' | 'three';

export interface SegmentInput {
  /** Operating (load) current — string Impp for DC, AC line current for AC. */
  operatingCurrentA: number;
  /** Conductor material. */
  cableType: 'copper' | 'aluminium';
  /** One-way cable run length (m). */
  wireLengthM: number;
  /** Electrical phase configuration. */
  phaseType: PhaseType;
  /** Allowable voltage drop (%). */
  allowableDropPercent: number;
  /** Safety margin applied to operating current (%). */
  safetyMarginPercent: number;
  /** Number of parallel runs / conductors per pole. */
  runs: number;
  /** Combined derating factor (temperature × grouping). */
  deratingFactor: number;
  /** Reference voltage used for the %V-drop denominator (Vmpp for DC, V_LL/V_LN for AC). */
  voltageDropBaseV: number;
  /** Reference voltage used for the allowable-drop limit (Voc for DC, line V for AC). */
  voltageAllowBaseV: number;
  /** Selected (actual) standard cable size (mm²). If omitted, the recommended size is used. */
  actualSizeMm2?: number;
}

export interface SegmentResult {
  designCurrentA: number;
  calculatedSizeMm2: number;
  recommendedSizeMm2: number;
  actualSizeMm2: number;
  deratingFactor: number;
  cableCapacityA: number;       // ampacity of the actual size
  deratedCapacityA: number;     // ampacity × derating × runs
  operatingCurrentA: number;    // Arka "Derated Current" column
  voltageDropV: number;
  voltageDropPercent: number;
  powerLossW: number;
  powerLossPercent: number;
  ampacityOk: boolean;
  voltageDropOk: boolean;
}

export function computeSegment(input: SegmentInput): SegmentResult {
  const {
    operatingCurrentA,
    cableType,
    wireLengthM,
    phaseType,
    allowableDropPercent,
    safetyMarginPercent,
    runs,
    deratingFactor,
    voltageDropBaseV,
    voltageAllowBaseV,
  } = input;

  const rho = RESISTIVITY[cableType];
  const k = phaseType === 'three' ? Math.sqrt(3) : 2;
  const nRuns = Math.max(1, runs);

  // Design current with safety margin
  const designCurrentA = operatingCurrentA * (1 + safetyMarginPercent / 100);

  // Minimum cross-section for the allowable voltage drop
  const vAllow = (allowableDropPercent / 100) * voltageAllowBaseV;
  const calculatedSizeMm2 =
    vAllow > 0 ? (k * designCurrentA * rho * wireLengthM) / (vAllow * nRuns) : 0;

  // Recommended standard size: satisfy BOTH voltage drop and ampacity
  let recommendedSizeMm2 = nextStandardSize(calculatedSizeMm2);
  for (const size of STANDARD_WIRE_SIZES) {
    if (size < recommendedSizeMm2) continue;
    const deratedCap = getAmpacity(size, cableType) * deratingFactor * nRuns;
    if (size >= calculatedSizeMm2 && deratedCap >= designCurrentA) {
      recommendedSizeMm2 = size;
      break;
    }
  }

  const actualSizeMm2 = input.actualSizeMm2 ?? recommendedSizeMm2;

  // Resistance of the conductor bank for the actual size
  const R = (rho * wireLengthM) / (actualSizeMm2 * nRuns);

  // Voltage drop & power loss using the design current
  const voltageDropV = k * designCurrentA * R;
  const voltageDropPercent =
    voltageDropBaseV > 0 ? (voltageDropV / voltageDropBaseV) * 100 : 0;

  // Loop/system power loss across all current-carrying conductors.
  // R is the resistance of a single conductor (run-bank). The current flows out
  // and back, so the dissipated power is summed over every conductor:
  //   DC / single-phase: 2 conductors  ⇒ 2·I²·R
  //   three-phase:       3 conductors  ⇒ 3·I²·R
  // (Using plain I²·R would undercount loss by ~2–3×.)
  const conductorCount = phaseType === 'three' ? 3 : 2;
  const powerLossW = conductorCount * designCurrentA * designCurrentA * R;
  const powerBaseFactor = phaseType === 'three' ? Math.sqrt(3) : 1;
  const powerBaseW = powerBaseFactor * voltageAllowBaseV * operatingCurrentA;
  const powerLossPercent = powerBaseW > 0 ? (powerLossW / powerBaseW) * 100 : 0;

  const cableCapacityA = getAmpacity(actualSizeMm2, cableType);
  const deratedCapacityA = cableCapacityA * deratingFactor * nRuns;

  return {
    designCurrentA: round(designCurrentA, 2),
    calculatedSizeMm2: round(calculatedSizeMm2, 2),
    recommendedSizeMm2,
    actualSizeMm2,
    deratingFactor,
    cableCapacityA: round(cableCapacityA, 2),
    deratedCapacityA: round(deratedCapacityA, 2),
    operatingCurrentA: round(operatingCurrentA, 2),
    voltageDropV: round(voltageDropV, 2),
    voltageDropPercent: round(voltageDropPercent, 2),
    powerLossW: round(powerLossW, 2),
    powerLossPercent: round(powerLossPercent, 2),
    ampacityOk: deratedCapacityA >= designCurrentA,
    voltageDropOk: voltageDropPercent <= allowableDropPercent + 1e-6,
  };
}

function round(v: number, dp: number): number {
  const f = Math.pow(10, dp);
  return Math.round(v * f) / f;
}

// ─── Legacy API (kept for backward compatibility) ────────────────────────────

export interface WireSizeInput {
  stringVoltageVoc: number;
  stringCurrentIsc: number;
  /**
   * Operating current (Impp) used for voltage-drop calculation. Per IEC 60364-7-712,
   * voltage drop must be evaluated at operating current, not Isc. When omitted,
   * falls back to Isc for backward-compatibility (conservative/over-sizing).
   */
  stringCurrentImpp?: number;
  wireLengthM: number;
  cableType: 'copper' | 'aluminium';
  allowableDropPercent?: number;
  ambientTempC?: number;
  cablesInConduit?: number;
}

export interface WireSizeResult {
  minCrossSectionMm2: number;
  recommendedSizeMm2: number;
  voltageDrop: number;
  voltageDropPercent: number;
  requiredAmpacityA: number;
  deratingFactor: number;
}

export function tempDerating(ambientTempC: number): number {
  if (ambientTempC >= 50) return 0.82;
  if (ambientTempC >= 45) return 0.87;
  if (ambientTempC >= 40) return 0.91;
  if (ambientTempC > 30) return 0.96;
  return 1.0;
}

export function groupingDerating(cables: number): number {
  if (cables > 6) return 0.55;
  if (cables > 4) return 0.65;
  if (cables > 2) return 0.7;
  return 0.8;
}

export function calculateWireSize(input: WireSizeInput): WireSizeResult {
  const {
    stringVoltageVoc,
    stringCurrentIsc,
    stringCurrentImpp,
    wireLengthM,
    cableType,
    allowableDropPercent = 1,
    ambientTempC = 45,
    cablesInConduit = 2,
  } = input;

  const rho = RESISTIVITY[cableType];
  const designCurrent = stringCurrentIsc * 1.25;
  const totalDerating = tempDerating(ambientTempC) * groupingDerating(cablesInConduit);
  const requiredAmpacity = designCurrent / totalDerating;

  // IEC 60364-7-712: voltage drop is evaluated at operating current (Impp),
  // not the fault current (Isc). Fall back to Isc when Impp is not supplied.
  const vdCurrent = stringCurrentImpp ?? stringCurrentIsc;
  const deltaV = (allowableDropPercent / 100) * stringVoltageVoc;
  const minAreaForVD = deltaV > 0 ? (rho * 2 * wireLengthM * vdCurrent) / deltaV : 0;

  let recommended = STANDARD_WIRE_SIZES[STANDARD_WIRE_SIZES.length - 1];
  for (const size of STANDARD_WIRE_SIZES) {
    const adjustedAmpacity = getAmpacity(size, cableType);
    if (size >= minAreaForVD && adjustedAmpacity >= requiredAmpacity) {
      recommended = size;
      break;
    }
  }

  // Report actual voltage drop at the operating current (Impp / vdCurrent).
  const actualDrop = (rho * 2 * wireLengthM * vdCurrent) / recommended;
  const actualDropPercent = (actualDrop / stringVoltageVoc) * 100;

  return {
    minCrossSectionMm2: round(minAreaForVD, 2),
    recommendedSizeMm2: recommended,
    voltageDrop: round(actualDrop, 2),
    voltageDropPercent: round(actualDropPercent, 2),
    requiredAmpacityA: round(requiredAmpacity, 2),
    deratingFactor: round(totalDerating, 2),
  };
}
