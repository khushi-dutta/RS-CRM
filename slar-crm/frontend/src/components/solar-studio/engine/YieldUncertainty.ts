// =============================================================================
// Energy Yield Uncertainty — P50 / P75 / P90 / P99 Exceedance
//
// Lenders and IE reviews require the annual generation stated not as a single
// number but as an exceedance probability: "P90" = the annual energy that will
// be exceeded in 90% of years. It is derived by combining the independent
// sources of uncertainty into one standard deviation and reading the normal
// exceedance quantile:
//
//     P(x) = P50 × (1 − z(x) · σ_total)
//
// where σ_total = √(Σ σ_i²) over independent components and z(x) is the
// standard-normal quantile (z90 = 1.2816, z75 = 0.6745, z99 = 2.3263).
//
// Components (1-sigma, fraction of annual energy) follow standard bankability
// practice (e.g. kWh Analytics / DNV / IEC 61724-2 guidance):
//   • Resource interannual variability — year-to-year GHI scatter. Measured
//     datasets ≈ 3–4%; climatology/satellite-only ≈ 5–6%.
//   • Long-term resource (data source) uncertainty — bias of the dataset.
//   • Transposition & POA modelling.
//   • Soiling / snow estimation.
//   • Module/system power tolerance & degradation-year uncertainty.
//   • Availability (grid + plant).
//
// This is a P50-anchored parametric model — it does NOT run a Monte-Carlo over
// 8760-hour histories — but it uses the same component taxonomy the banks do,
// so the P90/P50 ratio is directly comparable to a formal energy assessment.
// =============================================================================

/** Standard-normal quantile z for common exceedance probabilities. */
export const EXCEEDANCE_Z: Record<number, number> = {
  50: 0.0,
  75: 0.6745,
  90: 1.2816,
  95: 1.6449,
  99: 2.3263,
};

export interface UncertaintyComponents {
  /** Year-to-year resource (GHI) variability, 1σ fraction. */
  resourceInterannual: number;
  /** Long-term resource dataset bias/uncertainty, 1σ fraction. */
  resourceLongTerm: number;
  /** Irradiance transposition + POA model, 1σ fraction. */
  transposition: number;
  /** Soiling / snow estimation, 1σ fraction. */
  soiling: number;
  /** Module power tolerance, degradation & system-loss model, 1σ fraction. */
  powerAndDegradation: number;
  /** Plant + grid availability, 1σ fraction. */
  availability: number;
}

/**
 * Default 1σ uncertainty budget. `measuredResource` = true when the yield is
 * driven by an imported TMY / ground-station dataset (tighter interannual and
 * long-term terms) vs. satellite climatology (NASA-POWER default).
 */
export function defaultUncertaintyComponents(measuredResource: boolean): UncertaintyComponents {
  return {
    resourceInterannual: measuredResource ? 0.035 : 0.055,
    resourceLongTerm: measuredResource ? 0.020 : 0.040,
    transposition: 0.025,
    soiling: 0.015,
    powerAndDegradation: 0.020,
    availability: 0.010,
  };
}

/** Combined 1σ (fraction) = root-sum-square of independent components. */
export function combinedSigma(c: UncertaintyComponents): number {
  return Math.sqrt(
    c.resourceInterannual ** 2 +
    c.resourceLongTerm ** 2 +
    c.transposition ** 2 +
    c.soiling ** 2 +
    c.powerAndDegradation ** 2 +
    c.availability ** 2,
  );
}

export interface ExceedanceResult {
  /** Median (P50) annual energy, kWh. Equal to the input estimate. */
  p50Kwh: number;
  p75Kwh: number;
  p90Kwh: number;
  p99Kwh: number;
  /** Combined 1σ as a fraction of P50. */
  sigmaFraction: number;
  /** P90 / P50 ratio (a headline bankability metric). */
  p90OverP50: number;
  /** The component budget used (for display / audit). */
  components: UncertaintyComponents;
}

/** Energy at an arbitrary exceedance probability (0–100). */
export function energyAtExceedance(p50Kwh: number, sigmaFraction: number, exceedancePct: number): number {
  // z is the positive standard-normal quantile of the exceedance probability
  // (P90 → +1.2816), so higher exceedance ⇒ lower guaranteed energy.
  const z = EXCEEDANCE_Z[exceedancePct] ?? invStandardNormalCdf(exceedancePct / 100);
  return p50Kwh * (1 - z * sigmaFraction);
}

/**
 * Full P50/P75/P90/P99 result for an annual energy estimate.
 * @param p50Kwh      The P50 (median) annual generation, kWh.
 * @param components  Optional custom uncertainty budget; defaults applied by
 *                    `measuredResource`.
 * @param measuredResource  Whether a measured/TMY resource dataset was used.
 */
export function computeExceedance(
  p50Kwh: number,
  measuredResource: boolean,
  components?: Partial<UncertaintyComponents>,
): ExceedanceResult {
  const budget = { ...defaultUncertaintyComponents(measuredResource), ...components };
  const sigma = combinedSigma(budget);
  return {
    p50Kwh: Math.round(p50Kwh),
    p75Kwh: Math.round(energyAtExceedance(p50Kwh, sigma, 75)),
    p90Kwh: Math.round(energyAtExceedance(p50Kwh, sigma, 90)),
    p99Kwh: Math.round(energyAtExceedance(p50Kwh, sigma, 99)),
    sigmaFraction: Math.round(sigma * 10000) / 10000,
    p90OverP50: p50Kwh > 0 ? Math.round((energyAtExceedance(p50Kwh, sigma, 90) / p50Kwh) * 1000) / 1000 : 0,
    components: budget,
  };
}

/**
 * Acklam's rational approximation of the inverse standard-normal CDF.
 * Accurate to ~1e-9 over the open interval (0,1); used for exceedance
 * probabilities not in the EXCEEDANCE_Z table.
 */
export function invStandardNormalCdf(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425, pHigh = 1 - pLow;
  let q: number, r: number;
  if (p < pLow) {
    q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= pHigh) {
    q = p - 0.5; r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}
