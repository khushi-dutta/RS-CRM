// =============================================================================
// String & Cell-Level Near-Shading Electrical Mismatch Engine
//
// In standard yield simulations, near-shading is treated as a linear reduction
// in incident irradiance (e.g., 10% shaded area = 10% power loss). In physical
// PV arrays, however, modules are wired in series strings where the lowest-
// performing cell limits string current. Bypass diodes activate to prevent hot-
// spotting and allow unshaded submodules to pass current, creating stepped I-V
// characteristics with multiple local power maxima.
//
// This engine simulates submodule I-V curves under individual shading profiles,
// models bypass diode conduction (-Vf), scans for the global MPPT operating
// point, and quantifies the non-linear electrical mismatch loss vs linear models.
// =============================================================================

export interface SubmoduleSpec {
  /** Open-circuit voltage per submodule / diode group (V, default ~13.3V for 3-diode 400W panel) */
  vocV?: number;
  /** Voltage at maximum power point per submodule (V, default ~11.0V) */
  vmpV?: number;
  /** Short-circuit current (A, default ~13.5A) */
  iscA?: number;
  /** Current at maximum power point (A, default ~12.8A) */
  impA?: number;
  /** Diode forward voltage drop when bypassed (V, default 0.7V) */
  diodeVf?: number;
}

export interface ShadedStringInput {
  /** Array of shading fractions for each submodule in the series string (0.0 = unshaded, 1.0 = 100% shaded) */
  submoduleShades: number[];
  /** Submodule electrical specifications */
  spec?: SubmoduleSpec;
  /** Effective POA irradiance ratio (1.0 = 1000 W/m2 STC) */
  irradianceRatio?: number;
  /** Cell temperature (C, default 25C) */
  cellTempC?: number;
  /** Temperature coefficient of voltage (%/C, default -0.28%/C) */
  tempCoeffVoc?: number;
}

export interface ShadedStringResult {
  /** Global maximum power point power of the string (W) */
  pmpWatts: number;
  /** String voltage at global MPPT (V) */
  vmpVolts: number;
  /** String current at global MPPT (A) */
  impAmps: number;
  /** Total ideal power if all submodules had 0% shade (W) */
  idealUnshadedWatts: number;
  /** Estimated power if shading loss were purely linear (W) */
  linearShadedWatts: number;
  /** Electrical mismatch loss (W) = linearShadedWatts - pmpWatts */
  mismatchLossWatts: number;
  /** Electrical mismatch loss percentage relative to unshaded power (%) */
  mismatchLossPct: number;
  /** Number of bypass diodes conducting at the MPPT operating point */
  activeBypassDiodes: number;
  /** I-V curve points for visualization or debugging: [voltage, current, power] */
  ivCurve: Array<{ v: number; i: number; p: number }>;
}

/**
 * Calculates string power and non-linear electrical mismatch under partial shading.
 */
export function calculateNearShadingMismatch(input: ShadedStringInput): ShadedStringResult {
  const shades = input.submoduleShades;
  const nSub = shades.length;
  if (nSub === 0) {
    return {
      pmpWatts: 0, vmpVolts: 0, impAmps: 0, idealUnshadedWatts: 0,
      linearShadedWatts: 0, mismatchLossWatts: 0, mismatchLossPct: 0,
      activeBypassDiodes: 0, ivCurve: [],
    };
  }

  const spec = input.spec ?? {};
  const voc0 = spec.vocV ?? 13.33;
  const vmp0 = spec.vmpV ?? 11.0;
  const isc0 = spec.iscA ?? 13.5;
  const imp0 = spec.impA ?? 12.8;
  const vf = spec.diodeVf ?? 0.7;

  const irr = Math.max(0.01, input.irradianceRatio ?? 1.0);
  const temp = input.cellTempC ?? 25;
  const gammaV = (input.tempCoeffVoc ?? -0.28) / 100;
  const tempFactorV = Math.max(0.7, 1 + gammaV * (temp - 25));

  const voc = voc0 * tempFactorV;
  const vmp = vmp0 * tempFactorV;
  const isc = isc0 * irr;
  const imp = imp0 * irr;

  // Approximate slope of submodule IV curve between (0, Voc) and (Imp, Vmp)
  // For I <= Imp, V ≈ Voc - (Voc - Vmp) * (I / Imp)^2
  // For I > Imp up to Isc, voltage drops steeply to 0.
  const idealSubPower = imp * vmp;
  const idealUnshadedWatts = nSub * idealSubPower;

  let sumShade = 0;
  let minShade = 1;
  let maxShade = 0;
  for (const s of shades) {
    const clamped = Math.min(1, Math.max(0, s));
    sumShade += clamped;
    minShade = Math.min(minShade, clamped);
    maxShade = Math.max(maxShade, clamped);
  }
  const meanShade = sumShade / nSub;
  const linearShadedWatts = idealUnshadedWatts * (1 - meanShade);

  // If all submodules have uniform shading (within 0.1%), there is zero mismatch loss
  if (maxShade - minShade < 0.001) {
    const uniformPower = idealUnshadedWatts * (1 - meanShade);
    return {
      pmpWatts: Math.round(uniformPower * 10) / 10,
      vmpVolts: Math.round(nSub * vmp * 10) / 10,
      impAmps: Math.round(imp * (1 - meanShade) * 100) / 100,
      idealUnshadedWatts: Math.round(idealUnshadedWatts * 10) / 10,
      linearShadedWatts: Math.round(linearShadedWatts * 10) / 10,
      mismatchLossWatts: 0,
      mismatchLossPct: 0,
      activeBypassDiodes: 0,
      ivCurve: [
        { v: 0, i: isc * (1 - meanShade), p: 0 },
        { v: nSub * vmp, i: imp * (1 - meanShade), p: uniformPower },
        { v: nSub * voc, i: 0, p: 0 },
      ],
    };
  }

  // Scan current from 0 to max possible short-circuit current, including exact Imp points
  const steps = 250;
  const maxI = isc * 1.05;
  const candidateCurrents = new Set<number>();
  for (let idx = 0; idx <= steps; idx++) {
    candidateCurrents.add((idx * maxI) / steps);
  }
  for (const s of shades) {
    candidateCurrents.add(imp * (1 - s));
    candidateCurrents.add(isc * (1 - s));
  }

  let bestP = 0;
  let bestV = 0;
  let bestI = 0;
  let bestBypassed = 0;
  const ivCurve: Array<{ v: number; i: number; p: number }> = [];

  const sortedCurrents = Array.from(candidateCurrents).sort((a, b) => a - b);
  for (const current of sortedCurrents) {
    if (current === 0) {
      ivCurve.push({ v: nSub * voc, i: 0, p: 0 });
      continue;
    }

    let stringV = 0;
    let bypassedCount = 0;

    for (const shade of shades) {
      const s = Math.min(1, Math.max(0, shade));
      const subIsc = isc * (1 - s);
      const subImp = imp * (1 - s);

      if (current > subIsc) {
        // Current exceeds submodule photogenerated current -> reverse biased, diode conducts
        stringV -= vf;
        bypassedCount++;
      } else if (current <= subImp) {
        // Normal operating voltage region
        const ratio = subImp > 0 ? (current / subImp) : 1;
        const vSub = voc - (voc - vmp) * Math.pow(ratio, 1.8);
        stringV += Math.max(0, vSub);
      } else {
        // Steep drop between Imp and Isc
        const ratio = (subIsc - current) / Math.max(0.001, subIsc - subImp);
        const vSub = vmp * Math.pow(Math.max(0, ratio), 0.8);
        stringV += Math.max(0, vSub);
      }
    }

    const power = Math.max(0, stringV * current);
    ivCurve.push({ v: Math.max(0, stringV), i: current, p: power });

    if (power > bestP) {
      bestP = power;
      bestV = Math.max(0, stringV);
      bestI = current;
      bestBypassed = bypassedCount;
    }
  }

  const mismatchLossWatts = Math.max(0, linearShadedWatts - bestP);
  const mismatchLossPct = idealUnshadedWatts > 0
    ? Math.round((mismatchLossWatts / idealUnshadedWatts) * 1000) / 10
    : 0;

  return {
    pmpWatts: Math.round(bestP * 10) / 10,
    vmpVolts: Math.round(bestV * 10) / 10,
    impAmps: Math.round(bestI * 100) / 100,
    idealUnshadedWatts: Math.round(idealUnshadedWatts * 10) / 10,
    linearShadedWatts: Math.round(linearShadedWatts * 10) / 10,
    mismatchLossWatts: Math.round(mismatchLossWatts * 10) / 10,
    mismatchLossPct,
    activeBypassDiodes: bestBypassed,
    ivCurve,
  };
}
