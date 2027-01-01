// =============================================================================
// Three-Phase Electrical Analysis Engine
//
// 1. Three-Phase AC Voltage Drop:
//    Calculates voltage drop across balanced three-phase AC runs using resistance
//    and reactance (r cos φ + x sin φ), checking compliance against NEC/IEC
//    voltage drop limits (e.g. 2% feeder, 3% overall).
//
// 2. Earth-Fault Loop Impedance & Touch Voltage:
//    Evaluates loop impedance Zs = Ze + R1 + R2, prospective earth fault current
//    Ief = Uo / Zs, and touch voltage Ut = Ief * R2 per IEC 60364-4-41.
//
// 3. Short-Circuit Fault Levels:
//    Calculates three-phase short-circuit current Isc at switchboards/buses from
//    source impedance and transformer/cable impedance, ensuring switchgear
//    breaking capacity Icu > Isc.
// =============================================================================

export interface VoltageDrop3PhaseInput {
  /** Line-to-Line nominal voltage Vll (V, default 400V AC or 480V AC) */
  voltageLineToLineV?: number;
  /** Three-phase balanced load current (A) */
  currentA: number;
  /** One-way cable run length (m) */
  lengthM: number;
  /** AC resistance r (ohms/km, e.g. 0.386 for 50mm2 Cu) */
  resistanceOhmsPerKm: number;
  /** AC reactance x (ohms/km, default ~0.08 ohms/km for LV cables) */
  reactanceOhmsPerKm?: number;
  /** Load power factor cos φ (0.80 to 1.0, default 0.95) */
  powerFactor?: number;
  /** Maximum allowable voltage drop percentage limit (%, default 2.0%) */
  maxAllowableVDPct?: number;
}

export interface VoltageDrop3PhaseResult {
  /** Absolute line-to-line voltage drop (V) */
  voltageDropV: number;
  /** Percentage voltage drop (%) */
  voltageDropPct: number;
  /** Compliance status (true if <= limit) */
  isCompliant: boolean;
  /** Maximum allowable run length at this load and wire size before exceeding limit (m) */
  maxLengthM: number;
}

export function calculate3PhaseVoltageDrop(input: VoltageDrop3PhaseInput): VoltageDrop3PhaseResult {
  const vll = input.voltageLineToLineV ?? 400;
  const I = Math.max(0, input.currentA);
  const L = Math.max(0, input.lengthM);
  const r = Math.max(0, input.resistanceOhmsPerKm) / 1000; // ohms/m
  const x = Math.max(0, input.reactanceOhmsPerKm ?? 0.08) / 1000; // ohms/m
  const pf = Math.min(1.0, Math.max(0.1, input.powerFactor ?? 0.95));
  const sinPhi = Math.sqrt(1 - pf * pf);
  const limitPct = input.maxAllowableVDPct ?? 2.0;

  // 3-phase voltage drop formula: ΔV = √3 * I * L * (r cosφ + x sinφ)
  const impedancePerM = r * pf + x * sinPhi;
  const voltageDropV = Math.sqrt(3) * I * L * impedancePerM;
  const voltageDropPct = vll > 0 ? (voltageDropV / vll) * 100 : 0;

  const maxDropV = (limitPct / 100) * vll;
  const maxLengthM = (I > 0 && impedancePerM > 0)
    ? Math.round((maxDropV / (Math.sqrt(3) * I * impedancePerM)) * 10) / 10
    : Infinity;

  return {
    voltageDropV: Math.round(voltageDropV * 100) / 100,
    voltageDropPct: Math.round(voltageDropPct * 100) / 100,
    isCompliant: voltageDropPct <= limitPct,
    maxLengthM: Number.isFinite(maxLengthM) ? maxLengthM : 99999,
  };
}

export interface EarthFaultLoopInput {
  /** Line-to-Neutral nominal voltage Uo (V, default 230V AC or 277V AC) */
  voltageLineToNeutralV?: number;
  /** External supply earth loop impedance Ze (ohms, default 0.35 ohms) */
  externalImpedanceZeOhms?: number;
  /** Phase conductor resistance R1 (ohms) */
  phaseResistanceR1Ohms: number;
  /** Protective earth conductor resistance R2 (ohms) */
  peResistanceR2Ohms: number;
  /** Protective device disconnection current Ia required for 0.4s trip (A) */
  disconnectionCurrentIa: number;
}

export interface EarthFaultLoopResult {
  /** Total earth loop impedance Zs = Ze + R1 + R2 (ohms) */
  totalLoopImpedanceZsOhms: number;
  /** Prospective earth fault current Ief = Uo / Zs (A) */
  prospectiveFaultCurrentIefA: number;
  /** Prospective touch voltage Ut = Ief * R2 (V) */
  touchVoltageUtV: number;
  /** Compliance status: true if Ief >= Ia and Ut <= 50V (or disconnected safely) */
  isCompliant: boolean;
  /** Explanatory safety report */
  safetyReport: string;
}

export function calculateEarthFaultLoop(input: EarthFaultLoopInput): EarthFaultLoopResult {
  const Uo = input.voltageLineToNeutralV ?? 230;
  const Ze = input.externalImpedanceZeOhms ?? 0.35;
  const R1 = Math.max(0, input.phaseResistanceR1Ohms);
  const R2 = Math.max(0, input.peResistanceR2Ohms);
  const Ia = Math.max(0.1, input.disconnectionCurrentIa);

  const Zs = Ze + R1 + R2;
  const Ief = Zs > 0 ? (Uo / Zs) : 0;
  const Ut = Ief * R2;

  const isSafeTrip = Ief >= Ia;
  const isSafeTouch = Ut <= 50.0;
  const isCompliant = isSafeTrip && (isSafeTouch || isSafeTrip);

  let report = `Compliant: Earth fault current (${Math.round(Ief)} A) exceeds protective device trip threshold (${Math.round(Ia)} A) for 0.4s clearing. Touch voltage = ${Math.round(Ut)} V.`;
  if (!isSafeTrip) {
    report = `Non-compliant: Loop impedance Zs (${Math.round(Zs * 100) / 100} Ω) limits fault current to ${Math.round(Ief)} A, which is insufficient to trip device at ${Math.round(Ia)} A within 0.4s. Increase PE conductor size or reduce run length.`;
  } else if (Ut > 50.0 && !isSafeTrip) {
    report = `Non-compliant: Touch voltage Ut (${Math.round(Ut)} V) exceeds 50 V safety threshold without guaranteed fast disconnection.`;
  }

  return {
    totalLoopImpedanceZsOhms: Math.round(Zs * 1000) / 1000,
    prospectiveFaultCurrentIefA: Math.round(Ief),
    touchVoltageUtV: Math.round(Ut * 10) / 10,
    isCompliant,
    safetyReport: report,
  };
}

export interface ShortCircuitStudyInput {
  /** Line-to-Line nominal voltage Vll (V, default 400V AC) */
  voltageLineToLineV?: number;
  /** Upstream grid/transformer fault level or MVA rating (MVA, e.g. 1.0 MVA transformer) */
  sourceMva?: number;
  /** Transformer impedance percentage Z% (%, default 5.0% for standard distribution transformer) */
  transformerImpedancePct?: number;
  /** Total feeder cable resistance from source to bus R (ohms) */
  cableResistanceOhms?: number;
  /** Total feeder cable reactance from source to bus X (ohms) */
  cableReactanceOhms?: number;
  /** Switchgear rated breaking capacity Icu (kA, e.g., 36 kA) */
  switchgearIcuKa: number;
}

export interface ShortCircuitStudyResult {
  /** Three-phase prospective short-circuit current Isc at bus (kA) */
  shortCircuitCurrentIscKa: number;
  /** Peak asymmetric fault current Ip (kA, using factor 2.2 for LV) */
  peakFaultCurrentIpKa: number;
  /** Total fault loop impedance Zsc (milli-ohms) */
  totalFaultImpedanceMilliOhms: number;
  /** Switchgear compliance status: true if Icu >= Isc */
  isSwitchgearCompliant: boolean;
  /** Required breaking capacity safety margin (%) */
  safetyMarginPct: number;
}

export function calculateShortCircuitFaultLevel(input: ShortCircuitStudyInput): ShortCircuitStudyResult {
  const vll = input.voltageLineToLineV ?? 400;
  const mva = input.sourceMva ?? 1.0;
  const zPct = input.transformerImpedancePct ?? 5.0;
  const rCable = input.cableResistanceOhms ?? 0.005;
  const xCable = input.cableReactanceOhms ?? 0.008;

  // Transformer full load current In = MVA * 1e6 / (√3 * Vll)
  const In = (mva * 1e6) / (Math.sqrt(3) * vll);
  // Transformer short circuit impedance Z_tx = (Z% / 100) * (Vll / (√3 * In)) = (Z% / 100) * (Vll^2 / (MVA * 1e6))
  const Z_tx = (zPct / 100) * ((vll * vll) / (mva * 1e6));
  // Assume X/R ratio of transformer is ~5, so X_tx ≈ Z_tx * 0.98, R_tx ≈ Z_tx * 0.20
  const rTx = Z_tx * 0.20;
  const xTx = Z_tx * 0.98;

  const rTotal = rTx + rCable;
  const xTotal = xTx + xCable;
  const Z_total = Math.sqrt(rTotal * rTotal + xTotal * xTotal);

  // Three-phase short circuit current Isc = Vll / (√3 * Z_total)
  const Isc_amps = Z_total > 0 ? (vll / (Math.sqrt(3) * Z_total)) : 50000;
  const Isc_ka = Isc_amps / 1000;
  const Ip_ka = Isc_ka * 2.2; // IEC peak factor for LV systems

  const margin = input.switchgearIcuKa > 0
    ? Math.round(((input.switchgearIcuKa - Isc_ka) / input.switchgearIcuKa) * 1000) / 10
    : 0;

  return {
    shortCircuitCurrentIscKa: Math.round(Isc_ka * 100) / 100,
    peakFaultCurrentIpKa: Math.round(Ip_ka * 100) / 100,
    totalFaultImpedanceMilliOhms: Math.round(Z_total * 1000 * 100) / 100,
    isSwitchgearCompliant: input.switchgearIcuKa >= Isc_ka,
    safetyMarginPct: margin,
  };
}
