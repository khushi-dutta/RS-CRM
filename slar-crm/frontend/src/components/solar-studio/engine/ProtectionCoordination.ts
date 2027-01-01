// =============================================================================
// Protection Coordination & Selectivity (Discrimination) Engine
//
// Models Time-Current Characteristic (TCC) curves for solar array protection
// devices: PV String Fuses (gPV), molded case circuit breakers (MCCB with
// thermal-magnetic trips), and electronic trip units (LSI curve: Long-time,
// Short-time, Instantaneous).
//
// Evaluates selectivity/discrimination between downstream devices (e.g., string
// combiner fuse or string inverter MCCB) and upstream devices (e.g., AC main
// switchboard MCCB or ACB relay), verifying that downstream faults clear faster
// than upstream trip curves across the fault current spectrum.
// =============================================================================

export type DeviceType = 'fuse-gpv' | 'mccb-thermal-mag' | 'acb-electronic-lsi';

export interface ProtectionDeviceSpec {
  id: string;
  name: string;
  type: DeviceType;
  /** Nominal current rating In (A) */
  nominalCurrentA: number;
  /** For MCCB/ACB: Thermal/Long-time pickup Ir as a multiplier of In (0.4 to 1.0, default 1.0) */
  thermalPickupIr?: number;
  /** For MCCB: Magnetic instantaneous pickup Im as multiplier of In (e.g., 5 to 10) */
  magneticPickupIm?: number;
  /** For ACB LSI: Long-time delay tr (seconds at 6x Ir, default 5s) */
  longTimeDelaySec?: number;
  /** For ACB LSI: Short-time pickup Isd as multiplier of Ir (e.g., 2 to 10, default 5) */
  shortTimePickupIsd?: number;
  /** For ACB LSI: Short-time delay tsd (seconds, default 0.1s) */
  shortTimeDelaySec?: number;
  /** Rated ultimate short-circuit breaking capacity Icu (kA, e.g., 25, 36, 50, 65 kA) */
  breakingCapacityKa: number;
}

export interface TCCPoint {
  /** Fault current (A) */
  currentA: number;
  /** Minimum operating/melting time (seconds) */
  minTimeSec: number;
  /** Maximum total clearing time (seconds) */
  maxTimeSec: number;
}

export interface SelectivityCheckInput {
  downstreamDevice: ProtectionDeviceSpec;
  upstreamDevice: ProtectionDeviceSpec;
  /** Maximum prospective short-circuit fault current at the downstream point (A) */
  maxFaultCurrentA: number;
  /** Minimum required time margin between curves for relay discrimination (seconds, default 0.10s) */
  requiredTimeMarginSec?: number;
}

export interface SelectivityCheckResult {
  isSelective: boolean;
  /** Maximum current up to which total discrimination is achieved (A) */
  selectivityLimitCurrentA: number;
  /** Explanatory summary of coordination status */
  coordinationStatus: string;
  /** Sampled TCC curves for plotting or report generation */
  downstreamCurve: TCCPoint[];
  upstreamCurve: TCCPoint[];
}

/**
 * Generates Time-Current Characteristic points for a protection device.
 */
export function generateTCCCurve(device: ProtectionDeviceSpec, currentPoints?: number[]): TCCPoint[] {
  const points = currentPoints ?? [
    device.nominalCurrentA * 1.2,
    device.nominalCurrentA * 1.5,
    device.nominalCurrentA * 2.0,
    device.nominalCurrentA * 3.0,
    device.nominalCurrentA * 5.0,
    device.nominalCurrentA * 8.0,
    device.nominalCurrentA * 10.0,
    device.nominalCurrentA * 15.0,
    device.nominalCurrentA * 20.0,
    device.nominalCurrentA * 30.0,
    device.breakingCapacityKa * 1000,
  ];

  const tcc: TCCPoint[] = [];
  const In = Math.max(1, device.nominalCurrentA);

  for (const I of points) {
    if (I <= In * 1.13) {
      tcc.push({ currentA: Math.round(I), minTimeSec: Infinity, maxTimeSec: Infinity });
      continue;
    }

    let minT = 0.01;
    let maxT = 0.02;

    if (device.type === 'fuse-gpv') {
      // gPV solar fuse characteristic: extremely fast clearing above 2x In
      const ratio = I / In;
      if (ratio < 1.45) {
        minT = 100; maxT = 3600;
      } else {
        // Inverse square approximation I^2 * t = const
        const kMin = 12 * In * In;
        const kMax = 25 * In * In;
        minT = Math.max(0.002, kMin / (I * I));
        maxT = Math.max(0.005, kMax / (I * I));
      }
    } else if (device.type === 'mccb-thermal-mag') {
      const Ir = In * (device.thermalPickupIr ?? 1.0);
      const Im = In * (device.magneticPickupIm ?? 8.0);
      const ratio = I / Ir;

      if (I >= Im) {
        // Instantaneous magnetic trip
        minT = 0.008;
        maxT = 0.020;
      } else {
        // Thermal trip curve: t ≈ tr * (6^2 / ratio^2)
        const tr = 6.0; // standard 6s at 6x Ir
        const tBase = tr * (36 / Math.max(1.1, ratio * ratio));
        minT = Math.max(0.02, tBase * 0.8);
        maxT = Math.max(0.03, tBase * 1.2);
      }
    } else if (device.type === 'acb-electronic-lsi') {
      const Ir = In * (device.thermalPickupIr ?? 1.0);
      const Isd = Ir * (device.shortTimePickupIsd ?? 5.0);
      const Iinst = In * (device.magneticPickupIm ?? 12.0);
      const tr = device.longTimeDelaySec ?? 5.0;
      const tsd = device.shortTimeDelaySec ?? 0.10;

      if (I >= Iinst) {
        minT = 0.010;
        maxT = 0.025;
      } else if (I >= Isd) {
        // Short time delay band
        minT = Math.max(0.015, tsd * 0.9);
        maxT = Math.max(0.025, tsd * 1.1 + 0.02);
      } else {
        // Long time inverse delay: t = tr * (6 / (I/Ir))^2
        const ratio = I / Ir;
        const tBase = tr * Math.pow(6 / Math.max(1.1, ratio), 2);
        minT = Math.max(0.05, tBase * 0.85);
        maxT = Math.max(0.08, tBase * 1.15);
      }
    }

    tcc.push({ currentA: Math.round(I), minTimeSec: minT, maxTimeSec: maxT });
  }

  return tcc;
}

/**
 * Checks protection selectivity / discrimination between upstream and downstream devices.
 */
export function checkSelectivity(input: SelectivityCheckInput): SelectivityCheckResult {
  const maxI = Math.min(
    input.maxFaultCurrentA,
    input.upstreamDevice.breakingCapacityKa * 1000,
  );
  const margin = input.requiredTimeMarginSec ?? 0.08;

  // Generate test currents logarithmic up to maxI
  const testCurrents: number[] = [];
  let curr = input.downstreamDevice.nominalCurrentA * 1.2;
  while (curr <= maxI) {
    testCurrents.push(curr);
    curr *= 1.35;
  }
  testCurrents.push(maxI);

  const downCurve = generateTCCCurve(input.downstreamDevice, testCurrents);
  const upCurve = generateTCCCurve(input.upstreamDevice, testCurrents);

  let selectivityLimit = maxI;
  let isSelective = true;
  let failCurrent = 0;

  for (let i = 0; i < downCurve.length; i++) {
    const dPoint = downCurve[i];
    const uPoint = upCurve[i];
    if (!uPoint) continue;

    // If upstream never trips at this current, selectivity is preserved
    if (!Number.isFinite(uPoint.minTimeSec) || uPoint.minTimeSec === Infinity) continue;

    // Selectivity requires: Downstream max clearing time + margin < Upstream min trip time
    if (dPoint.maxTimeSec + margin >= uPoint.minTimeSec) {
      isSelective = false;
      failCurrent = dPoint.currentA;
      selectivityLimit = dPoint.currentA;
      break;
    }
  }

  let status = `Total selectivity achieved up to maximum prospective fault current (${Math.round(maxI)} A).`;
  if (!isSelective) {
    status = `Partial selectivity: curves overlap or lose margin at ${Math.round(failCurrent)} A (limit = ${Math.round(selectivityLimit)} A). Adjust upstream short-time delay or pickup.`;
  }

  return {
    isSelective,
    selectivityLimitCurrentA: Math.round(selectivityLimit),
    coordinationStatus: status,
    downstreamCurve: downCurve,
    upstreamCurve: upCurve,
  };
}
