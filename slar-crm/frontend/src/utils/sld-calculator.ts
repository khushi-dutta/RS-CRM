/**
 * SLD Calculator - Calculates string configurations and electrical parameters
 * Compliant with IS 732, IEC 62446, CEA 2013 regulations
 */

import {
  RESISTIVITY,
  STANDARD_WIRE_SIZES,
  getAmpacity,
} from '../components/solar-studio/engine/WireSizeCalc';
import { cableLabel, groupingFactor } from '../components/solar-studio/engine/AcCableSizing';

/** Standard commercial DC/AC fuse & breaker ratings (A). */
const STANDARD_BREAKER_RATINGS = [
  6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630,
  800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300,
];

/** Smallest standard breaker/fuse rating ≥ target (or the largest available). */
function nextStandardBreaker(target: number): number {
  for (const r of STANDARD_BREAKER_RATINGS) {
    if (r >= target) return r;
  }
  return STANDARD_BREAKER_RATINGS[STANDARD_BREAKER_RATINGS.length - 1];
}

export interface AcBreaker {
  ratingA: number;
  /** Where its overload trip is set: the rating, or what the cable carries when that is less (A) */
  tripA: number;
  /** False when no single breaker is big enough */
  isEnough: boolean;
}

/** Small breakers, moulded-case ones, and the large air ones */
export const acBreakerType = (ratingA: number) => (ratingA > 1600 ? 'ACB' : ratingA > 125 ? 'MCCB' : 'MCB');

/** The smallest breaker for 1.25 × the current, set so that it trips before its cable overheats. */
export function sizeAcBreaker(currentA: number, cableRatedA: number): AcBreaker {
  const ratingA = nextStandardBreaker(currentA * 1.25);
  return { ratingA, tripA: Math.min(ratingA, Math.floor(cableRatedA)), isEnough: ratingA >= currentA * 1.25 };
}

/**
 * Size a conductor for BOTH the allowable voltage drop and ampacity, then report
 * the ACTUAL drop for the chosen size. This replaces the previous hardcoded
 * voltage-drop display values, which were fixed constants independent of run
 * length, current or cross-section.
 *
 * @param operatingCurrentA Steady-state current (Impp for DC, line current for AC)
 * @param designCurrentA    Current for ampacity sizing (typically 1.25×operating)
 * @param lengthM           One-way run length (m)
 * @param referenceVoltageV Voltage the drop % is taken against (Vmpp for DC, line V for AC)
 * @param targetDropPercent Allowable voltage drop (%)
 * @param k                 2 for DC / 1-phase loop, √3 for 3-phase
 *
 * When even the largest size is not enough, `runs` of them go side by side.
 */
export function sizeConductor(
  operatingCurrentA: number,
  designCurrentA: number,
  lengthM: number,
  referenceVoltageV: number,
  targetDropPercent: number,
  k: number,
  cableType: 'copper' | 'aluminium' = 'copper',
): { sizeMm2: number; runs: number; ratedCurrentA: number; voltageDropPercent: number } {
  const rho = RESISTIVITY[cableType];
  const allowableDropV = (targetDropPercent / 100) * referenceVoltageV;
  const minAreaForDrop = allowableDropV > 0
    ? (k * rho * lengthM * operatingCurrentA) / allowableDropV
    : 0;

  const ratingOf = (size: number, count: number) => getAmpacity(size, cableType) * count * groupingFactor(count, 'bundled');
  const isEnough = (size: number, count: number) => size * count >= minAreaForDrop && ratingOf(size, count) >= designCurrentA;
  const largest = STANDARD_WIRE_SIZES[STANDARD_WIRE_SIZES.length - 1];
  let runs = 1;
  while (runs < 500 && !isEnough(largest, runs)) runs++;
  const sizeMm2 = STANDARD_WIRE_SIZES.find(size => isEnough(size, runs)) ?? largest;

  const dropV = (k * rho * lengthM * operatingCurrentA) / (sizeMm2 * runs);
  const voltageDropPercent = referenceVoltageV > 0
    ? Math.round((dropV / referenceVoltageV) * 1000) / 1000 * 100
    : 0;

  return { sizeMm2, runs, ratedCurrentA: ratingOf(sizeMm2, runs), voltageDropPercent: Math.round(voltageDropPercent * 100) / 100 };
}

export interface PanelSpecs {
  wattage: number;
  voc: number;      // Open circuit voltage
  vmpp: number;     // Max power point voltage
  isc: number;      // Short circuit current
  impp: number;     // Max power point current
  tempCoeffVoc: number; // Temperature coefficient of Voc, FRACTION per °C (e.g. -0.0028 = -0.28%/°C)
  /**
   * Temperature coefficient of Pmax, FRACTION per °C (e.g. -0.0034 = -0.34%/°C).
   * Used to temperature-correct Vmpp: since Impp is nearly temperature-independent,
   * Vmpp tracks Pmax with temperature. Optional — when omitted it is estimated
   * as ~1.3× the (more gentle) Voc coefficient, the typical c-Si ratio.
   */
  tempCoeffPmax?: number;
  /**
   * Maximum series (string) fuse rating from the module datasheet (A). The DC
   * string fuse must never exceed this, otherwise the fuse cannot protect the
   * module against reverse/fault current. Optional — when omitted the computed
   * 1.56×Isc value is used as-is.
   */
  maxSeriesFuse?: number;
}

/** Rating of the DC fuses, breakers and cables: 1000 V on roofs, 1500 V behind inverters made for it. */
export const dcSystemVoltage = (inverterMaxInputVoltage: number) => (inverterMaxInputVoltage > 1100 ? 1500 : 1000);

export interface InverterSpecs {
  brand?: string;
  model?: string;
  capacityKw: number;
  maxInputVoltage: number;
  minMpptVoltage?: number;
  maxMpptVoltage?: number;
  mpptCount: number;
  maxCurrentPerMppt?: number;
  phase: 'Single' | 'Three';
}

export interface StringConfiguration {
  panelsPerString: number;
  stringsInParallel: number;
  totalPanels: number;
  stringVoc: number;
  stringVmpp: number;
  stringIsc: number;
  stringImpp: number;
  mpptAssignments: MPPTAssignment[];
  dcCombinerRequired: boolean;
  /** Worst-case cold string Voc (V) used for the max-input-voltage check. */
  stringVocColdV: number;
  /** Whether the configuration satisfies every inverter constraint. */
  valid: boolean;
  /** Human-readable issues (over-voltage, MPPT range, current capacity, …). */
  warnings: string[];
}

export interface MPPTAssignment {
  mpptNumber: number;
  stringsConnected: number;
  totalCurrent: number;
}

export interface CableSpecification {
  location: string;
  currentRating: number;
  /** As shown, such as "95 mm²" or "2 × 630 mm²" */
  cableSize: string;
  sizeMm2: number;
  /** Cables side by side */
  runs: number;
  /** What they carry together (A) */
  ratedCurrentA: number;
  type: string;
  voltageDrop: number;
  length?: number;
}

export interface ProtectionDevice {
  type: 'MCB' | 'MCCB' | 'Fuse' | 'SPD' | 'Isolator' | 'RCCB';
  location: string;
  rating: string;
  standard: string;
  quantity: number;
}

export interface SLDConfiguration {
  systemKw: number;
  panelCount: number;
  panel: PanelSpecs;
  inverter: InverterSpecs;
  stringConfig: StringConfiguration;
  dcCables: CableSpecification[];
  acCables: CableSpecification[];
  protectionDevices: ProtectionDevice[];
  earthingSystem: EarthingSpec;
  technicalNotes: string[];
}

export interface EarthingSpec {
  earthPitCount: number;
  earthingResistance: string;
  earthingConductor: string;
  lightningProtection: boolean;
}

/**
 * Calculate optimal string configuration
 */
export function calculateStringConfiguration(
  panelCount: number,
  panel: PanelSpecs,
  inverter: InverterSpecs,
  ambientTempMin: number = -10, // Minimum temperature (°C) for Voc calculation
  ambientTempMax: number = 45    // Maximum temperature (°C) for Vmpp calculation
): StringConfiguration {
  // Temperature-corrected voltages (per IEC 61215).
  // tempCoeffVoc is a FRACTION per °C (e.g. -0.0028 = -0.28%/°C), so the
  // corrected voltage is V × (1 + coeff × ΔT). Voc rises as temperature falls
  // below STC (25°C), which is the worst case for max string voltage.
  const vocAtMinTemp = panel.voc * (1 + panel.tempCoeffVoc * (ambientTempMin - 25));

  // Vmpp must use the Pmax (γ) coefficient, NOT the Voc (β) coefficient. Vmpp
  // falls faster with heat than Voc because Vmpp ≈ Pmax/Impp and Impp barely
  // changes with temperature. Using β here would overestimate hot Vmpp and make
  // the minimum-string-length (MPPT lower bound) sizing optimistic. When the
  // datasheet γ isn't supplied, estimate it as ~1.3× β (typical c-Si ratio).
  const tempCoeffVmpp = panel.tempCoeffPmax ?? panel.tempCoeffVoc * 1.3;
  const vmppAtMaxTemp = panel.vmpp * (1 + tempCoeffVmpp * (ambientTempMax - 25));

  // Determine MPPT voltage range (typical values if not specified)
  const minMpptV = inverter.minMpptVoltage || inverter.maxInputVoltage * 0.15;
  const maxMpptV = inverter.maxMpptVoltage || inverter.maxInputVoltage * 0.9;
  const maxCurrentPerMppt = inverter.maxCurrentPerMppt || 30; // Default 30A per MPPT

  const warnings: string[] = [];

  // Calculate max panels per string (HARD limit: cold Voc must stay under the
  // inverter's max input voltage; 0.95 keeps a 5% safety margin).
  const maxPanelsVoc = Math.floor((inverter.maxInputVoltage * 0.95) / vocAtMinTemp);

  // Calculate min panels per string (limited by min MPPT voltage at hot Vmpp)
  const minPanelsVmpp = Math.ceil(minMpptV / vmppAtMaxTemp);

  // Optimal panels per string (target ~85% of max MPPT voltage at STC)
  const optimalPanelsPerString = Math.floor((maxMpptV * 0.85) / panel.vmpp);

  // Final panels per string. The max-input-voltage ceiling (maxPanelsVoc) is a
  // HARD safety limit and must never be overridden — exceeding it can destroy
  // the inverter. The previous code applied `Math.max(..., minPanelsVmpp)` last,
  // which could push the string over that ceiling. We now clamp to the ceiling
  // and emit a warning when the MPPT lower bound cannot be met within it.
  let panelsPerString = Math.min(maxPanelsVoc, optimalPanelsPerString);
  if (panelsPerString < minPanelsVmpp) {
    if (minPanelsVmpp <= maxPanelsVoc) {
      panelsPerString = minPanelsVmpp;
    } else {
      // Infeasible window: respect the voltage ceiling, flag the conflict.
      panelsPerString = maxPanelsVoc;
      warnings.push(
        `Voltage window conflict: ${minPanelsVmpp} panels needed for the MPPT minimum ` +
        `(${minMpptV.toFixed(0)} V) but only ${maxPanelsVoc} allowed by the max input ` +
        `voltage (${inverter.maxInputVoltage} V). Select an inverter with a wider MPPT range.`
      );
    }
  }
  panelsPerString = Math.max(1, panelsPerString);

  // String electrical parameters
  const stringVoc = panel.voc * panelsPerString;
  const stringVmpp = panel.vmpp * panelsPerString;
  const stringVocCold = vocAtMinTemp * panelsPerString;
  const stringIsc = panel.isc;
  const stringImpp = panel.impp;

  // ── Post-sizing constraint checks ──────────────────────────────────────────
  if (stringVocCold > inverter.maxInputVoltage) {
    warnings.push(
      `Cold string Voc ${stringVocCold.toFixed(0)} V exceeds the inverter max input ` +
      `voltage ${inverter.maxInputVoltage} V.`
    );
  }
  if (stringVmpp < minMpptV) {
    warnings.push(
      `String Vmpp ${stringVmpp.toFixed(0)} V is below the MPPT minimum ${minMpptV.toFixed(0)} V — ` +
      `the inverter may not start or will run off its MPP.`
    );
  }
  if (stringVmpp > maxMpptV) {
    warnings.push(
      `String Vmpp ${stringVmpp.toFixed(0)} V is above the MPPT maximum ${maxMpptV.toFixed(0)} V.`
    );
  }

  // Calculate number of strings
  const stringsInParallel = Math.ceil(panelCount / panelsPerString);

  // Recalculate actual total panels (might be more than requested to complete strings)
  const actualTotalPanels = panelsPerString * stringsInParallel;

  // Distribute strings across MPPTs, respecting BOTH an even split AND the
  // per-MPPT current limit. The previous code computed totalCurrent but never
  // checked it against maxCurrentPerMppt, so it could silently overload an MPPT.
  const maxStringsPerMpptByCurrent = stringImpp > 0
    ? Math.max(1, Math.floor(maxCurrentPerMppt / stringImpp))
    : Infinity;
  const evenStringsPerMppt = Math.ceil(stringsInParallel / inverter.mpptCount);

  const mpptAssignments: MPPTAssignment[] = [];
  let remainingStrings = stringsInParallel;
  for (let i = 0; i < inverter.mpptCount && remainingStrings > 0; i++) {
    const stringsForThisMppt = Math.min(evenStringsPerMppt, remainingStrings);
    const totalCurrent = stringImpp * stringsForThisMppt;

    if (stringsForThisMppt > maxStringsPerMpptByCurrent) {
      warnings.push(
        `MPPT ${i + 1} carries ${totalCurrent.toFixed(1)} A from ${stringsForThisMppt} strings, ` +
        `over its ${maxCurrentPerMppt} A limit. Reduce strings per MPPT or add a combiner/inverter.`
      );
    }

    mpptAssignments.push({
      mpptNumber: i + 1,
      stringsConnected: stringsForThisMppt,
      totalCurrent: Math.round(totalCurrent * 100) / 100
    });

    remainingStrings -= stringsForThisMppt;
  }

  if (remainingStrings > 0) {
    warnings.push(
      `${remainingStrings} string(s) could not be assigned: ${inverter.mpptCount} MPPT input(s) ` +
      `are insufficient for ${stringsInParallel} strings. Add a DC combiner or another inverter.`
    );
  }

  return {
    panelsPerString,
    stringsInParallel,
    totalPanels: actualTotalPanels,
    stringVoc: Math.round(stringVoc * 10) / 10,
    stringVmpp: Math.round(stringVmpp * 10) / 10,
    stringVocColdV: Math.round(stringVocCold * 10) / 10,
    stringIsc: Math.round(stringIsc * 100) / 100,
    stringImpp: Math.round(stringImpp * 100) / 100,
    mpptAssignments,
    // A DC combiner (physical paralleling outside the inverter) is only needed
    // when more strings exist than the inverter has MPPT inputs. With dedicated
    // MPPT inputs the strings connect directly — no combiner required.
    dcCombinerRequired: stringsInParallel > inverter.mpptCount,
    valid: warnings.length === 0,
    warnings,
  };
}

/**
 * Calculate DC cable specifications (per IS 694, IEC 60364-7-712)
 */
export function calculateDCCables(
  stringConfig: StringConfiguration,
  stringRunLengthM: number = 30,
  mainRunLengthM: number = 15,
): CableSpecification[] {
  const cables: CableSpecification[] = [];

  // String cables: operating current is the string Impp; ampacity sizing uses
  // 1.25×Isc. Voltage drop is taken against the string Vmpp with a 1.5% target.
  const stringDesignCurrent = stringConfig.stringIsc * 1.25;
  const stringSized = sizeConductor(
    stringConfig.stringImpp,        // operating current for drop
    stringDesignCurrent,            // design current for ampacity
    stringRunLengthM,
    stringConfig.stringVmpp,        // reference voltage for %drop
    1.5,                            // target %drop
    2,                              // DC loop: out + return
  );

  cables.push({
    location: 'String Cables (Panel to Combiner/Inverter)',
    currentRating: Math.round(stringDesignCurrent * 10) / 10,
    cableSize: cableLabel(stringSized.runs, stringSized.sizeMm2),
    sizeMm2: stringSized.sizeMm2,
    runs: stringSized.runs,
    ratedCurrentA: stringSized.ratedCurrentA,
    type: 'DC Solar Cable (1.8 kV, UV resistant, EN 50618)',
    voltageDrop: stringSized.voltageDropPercent,
    length: stringRunLengthM,
  });

  // Main DC cable (combiner to inverter): operating current is the combined
  // string Impp; %drop is taken against the string Vmpp (same array voltage).
  if (stringConfig.dcCombinerRequired) {
    const totalOperatingCurrent = stringConfig.stringImpp * stringConfig.stringsInParallel;
    const totalDesignCurrent = totalOperatingCurrent * 1.25;
    const mainSized = sizeConductor(
      totalOperatingCurrent,
      totalDesignCurrent,
      mainRunLengthM,
      stringConfig.stringVmpp,
      1.0,
      2,
    );

    cables.push({
      location: 'Main DC Cable (Combiner to Inverter)',
      currentRating: Math.round(totalDesignCurrent * 10) / 10,
      cableSize: cableLabel(mainSized.runs, mainSized.sizeMm2),
      sizeMm2: mainSized.sizeMm2,
      runs: mainSized.runs,
      ratedCurrentA: mainSized.ratedCurrentA,
      type: 'DC Solar Cable (1.8 kV, EN 50618)',
      voltageDrop: mainSized.voltageDropPercent,
      length: mainRunLengthM,
    });
  }

  return cables;
}

/**
 * Calculate AC cable specifications
 */
export function calculateACCables(
  inverter: InverterSpecs,
  distance: number = 20
): CableSpecification[] {
  const cables: CableSpecification[] = [];

  const isThree = inverter.phase === 'Three';
  // Operating line current (no safety factor) for voltage-drop; design current
  // (×1.25) for ampacity sizing.
  const acOperatingCurrent = isThree
    ? (inverter.capacityKw * 1000) / (400 * Math.sqrt(3)) // Three phase @ 400 V line-line
    : (inverter.capacityKw * 1000) / 230;                 // Single phase @ 230 V
  const acDesignCurrent = acOperatingCurrent * 1.25;

  // Reference voltage for %drop: line-line (400 V) for 3-phase, line-neutral
  // (230 V) for 1-phase. k = √3 for 3-phase, 2 for single-phase loop.
  const referenceVoltage = isThree ? 400 : 230;
  const acSized = sizeConductor(
    acOperatingCurrent,
    acDesignCurrent,
    distance,
    referenceVoltage,
    1.0,                          // target %drop
    isThree ? Math.sqrt(3) : 2,
  );

  cables.push({
    location: 'AC Cable (Inverter to ACDB)',
    currentRating: Math.round(acDesignCurrent * 10) / 10,
    cableSize: cableLabel(acSized.runs, acSized.sizeMm2),
    sizeMm2: acSized.sizeMm2,
    runs: acSized.runs,
    ratedCurrentA: acSized.ratedCurrentA,
    type: `${isThree ? '4-Core' : '3-Core'} Copper (IS 694, 1100V)`,
    voltageDrop: acSized.voltageDropPercent,
    length: distance
  });

  return cables;
}

/**
 * Calculate protection devices (per CEA 2013, IS 3043)
 */
export function calculateProtectionDevices(
  stringConfig: StringConfiguration,
  inverter: InverterSpecs,
  panel?: PanelSpecs,
): ProtectionDevice[] {
  const dcRating = dcSystemVoltage(inverter.maxInputVoltage);
  const devices: ProtectionDevice[] = [];

  // DC String fuses: standard PV sizing is 1.56×Isc (= 1.25 irradiance × 1.25
  // safety). The previous code multiplied by an extra 1.2 (→1.87×Isc), which
  // over-sizes the fuse and can EXCEED the module's max series fuse rating,
  // defeating string protection. We use 1.56×Isc, round up to a standard fuse,
  // then cap at the module's max series fuse when known.
  let stringFuseRating = nextStandardBreaker(stringConfig.stringIsc * 1.56);
  let fuseNote = '';
  if (panel?.maxSeriesFuse && stringFuseRating > panel.maxSeriesFuse) {
    stringFuseRating = panel.maxSeriesFuse;
    fuseNote = ` (capped at module max series fuse ${panel.maxSeriesFuse}A)`;
  }
  devices.push({
    type: 'Fuse',
    location: 'DC String Fuse (per string)',
    rating: `${stringFuseRating}A DC, ${dcRating}V gPV (IEC 60269-6)${fuseNote}`,
    standard: 'IS/IEC 60269-6',
    quantity: stringConfig.stringsInParallel
  });

  // DC Main MCB/MCCB (after combiner)
  if (stringConfig.dcCombinerRequired) {
    const dcMainCurrent = stringConfig.stringImpp * stringConfig.stringsInParallel * 1.25;
    const dcMainMcbRating = nextStandardBreaker(dcMainCurrent);

    devices.push({
      type: dcMainMcbRating > 63 ? 'MCCB' : 'MCB',
      location: 'DC Main Circuit Breaker',
      rating: `${dcMainMcbRating}A DC, ${dcRating}V, C-curve`,
      standard: 'IEC 60947-2',
      quantity: 1
    });
  }

  // DC Isolator: rated for the actual maximum DC current into the inverter
  // (combined string Impp × 1.25), NOT a kW figure used as if it were amps
  // (the previous `capacityKw × 1.5` was dimensionally wrong and under-sized
  // residential systems).
  const totalDcCurrent = stringConfig.stringImpp * stringConfig.stringsInParallel * 1.25;
  const isolatorRating = nextStandardBreaker(totalDcCurrent);
  devices.push({
    type: 'Isolator',
    location: 'DC Isolator (before Inverter)',
    rating: `${isolatorRating}A DC, ${dcRating}V`,
    standard: 'IEC 60947-3',
    quantity: 1
  });

  // DC SPD (Surge Protection Device)
  devices.push({
    type: 'SPD',
    location: 'DC Surge Protection Device',
    rating: `Type II, ${dcRating}V DC, Iimp 15kA`,
    standard: 'IEC 61643-31',
    quantity: 1
  });

  // AC Protection
  const acCurrent = inverter.phase === 'Single'
    ? (inverter.capacityKw * 1000 * 1.25) / 230
    : (inverter.capacityKw * 1000 * 1.25) / (400 * Math.sqrt(3));
  const acMcbRating = nextStandardBreaker(acCurrent); // standard breaker rating

  devices.push({
    type: 'MCB',
    location: 'AC Circuit Breaker (ACDB)',
    rating: `${acMcbRating}A AC, ${inverter.phase === 'Three' ? '4-pole' : '2-pole'}, C-curve`,
    standard: 'IEC 60898',
    quantity: 1
  });

  // AC SPD
  devices.push({
    type: 'SPD',
    location: 'AC Surge Protection Device',
    rating: `Type II, ${inverter.phase === 'Single' ? '230V' : '400V'} AC, Iimp 15kA`,
    standard: 'IEC 61643-11',
    quantity: 1
  });

  // RCCB (Residual Current Circuit Breaker) for safety
  devices.push({
    type: 'RCCB',
    location: 'RCCB (Earth Leakage Protection)',
    rating: `${acMcbRating}A, 300mA, ${inverter.phase === 'Three' ? '4-pole' : '2-pole'}`,
    standard: 'IEC 61008',
    quantity: 1
  });

  return devices;
}

/**
 * Calculate earthing system specifications
 */
export function calculateEarthingSystem(systemKw: number): EarthingSpec {
  return {
    earthPitCount: systemKw > 10 ? 2 : 1,
    earthingResistance: '< 5Ω (as per IS 3043)',
    earthingConductor: systemKw > 10 ? '6 mm² Cu (IS 732)' : '4 mm² Cu (IS 732)',
    lightningProtection: systemKw > 10
  };
}

/**
 * Generate complete SLD configuration
 */
export function generateSLDConfiguration(
  systemKw: number,
  panelCount: number,
  panel: PanelSpecs,
  inverter: InverterSpecs
): SLDConfiguration {
  const stringConfig = calculateStringConfiguration(panelCount, panel, inverter);
  const dcCables = calculateDCCables(stringConfig);
  const acCables = calculateACCables(inverter);
  const protectionDevices = calculateProtectionDevices(stringConfig, inverter, panel);
  const earthingSystem = calculateEarthingSystem(systemKw);

  const dcAcRatio = systemKw / inverter.capacityKw;
  const ratioWarnings: string[] = [];
  if (dcAcRatio > 1.5) {
    ratioWarnings.push(
      `⚠ DC:AC ratio ${dcAcRatio.toFixed(2)}:1 is high — significant inverter clipping expected. Consider a larger inverter.`
    );
  } else if (dcAcRatio < 1.0) {
    ratioWarnings.push(
      `⚠ DC:AC ratio ${dcAcRatio.toFixed(2)}:1 is low — the inverter is oversized for the array.`
    );
  }

  const technicalNotes = [
    // Surface design-validation issues first so they are impossible to miss.
    ...stringConfig.warnings.map(w => `⚠ ${w}`),
    ...ratioWarnings,
    `System designed for ${systemKw.toFixed(1)} kWp DC capacity`,
    `DC:AC ratio = ${dcAcRatio.toFixed(2)}:1`,
    `All installations as per CEA (Technical Standards) Regulations 2013`,
    `Cable sizing per IS 694 and IEC 60364-7-712`,
    `Maximum voltage drop: DC = 3%, AC = 1%`,
    `Panel frame and inverter body must be earthed as per IS 3043`,
    `All junction boxes must be IP65 rated (IEC 60529)`,
    `Lightning arrestor ${earthingSystem.lightningProtection ? 'required' : 'recommended'} as per IS 2309`,
    `Minimum clearance: 1m around array for maintenance access`,
    `DC cable identification: Red (+ve), Black (-ve) as per IS 732`
  ];

  return {
    systemKw,
    panelCount: stringConfig.totalPanels,
    panel,
    inverter,
    stringConfig,
    dcCables,
    acCables,
    protectionDevices,
    earthingSystem,
    technicalNotes
  };
}
