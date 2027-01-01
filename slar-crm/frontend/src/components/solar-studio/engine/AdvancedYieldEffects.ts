// =============================================================================
// Advanced Yield Effects Engine: Bifacial View-Factor, Soiling Time-Series & Lifecycle Degradation
//
// 1. Bifacial View-Factor Model:
//    Calculates rear-side irradiance using geometric view factors between the
//    ground and the module rear surface, accounting for ground albedo, row
//    pitch, clearance height, and structural shading from torque tubes/purlins.
//
// 2. Rain-Cleaning Soiling Time-Series:
//    Models daily dust accumulation (%/day) with rainfall wash-off events when
//    precipitation exceeds a cleaning threshold (mm/day), returning daily and
//    monthly soiling profiles.
//
// 3. Lifecycle Degradation & P50/P75/P90 Analysis:
//    Simulates 25-30 year project yield accounting for initial Light-Induced
//    Degradation (LID) and annual compound degradation, calculating bankable
//    P50, P75, and P90 lifetime yield bands.
// =============================================================================

export interface BifacialViewFactorInput {
  /** Ground albedo (0.10 to 0.80, default 0.20 for grass/soil, 0.60 for white membrane) */
  albedo?: number;
  /** Module tilt angle (degrees, default 25) */
  tiltDeg?: number;
  /** Row-to-row pitch / spacing (m, default 6.0) */
  rowPitchM?: number;
  /** Table / collector slant width (m, default 4.0 for 2-in-portrait) */
  tableWidthM?: number;
  /** Ground clearance height to lowest table edge (m, default 1.0) */
  clearanceHeightM?: number;
  /** Module bifaciality factor (0.65 to 0.85, default 0.80 for TOPCon/HJT) */
  bifacialityFactor?: number;
  /** Structural rear shading loss fraction from purlins/torque tubes (default 0.05 = 5%) */
  structuralRearShadingLoss?: number;
  /** Front plane-of-array irradiance (W/m2, default 800) */
  frontPoaWm2?: number;
}

export interface BifacialViewFactorResult {
  /** View factor from unshaded ground between rows to module rear surface (0 - 1.0) */
  vfGroundToRear: number;
  /** Effective rear-side irradiance (W/m2) */
  effectiveRearPoaWm2: number;
  /** Effective bifacial power gain fraction (0.0 to 0.30, e.g., 0.12 = 12% gain) */
  bifacialGainFraction: number;
  /** Total equivalent front irradiance including rear contribution (W/m2) */
  totalEquivalentPoaWm2: number;
}

export function calculateBifacialViewFactor(input: BifacialViewFactorInput): BifacialViewFactorResult {
  const albedo = Math.min(0.9, Math.max(0.05, input.albedo ?? 0.20));
  const tiltRad = (input.tiltDeg ?? 25) * (Math.PI / 180);
  const pitch = Math.max(1, input.rowPitchM ?? 6.0);
  const width = Math.max(0.5, input.tableWidthM ?? 4.0);
  const clearance = Math.max(0.1, input.clearanceHeightM ?? 1.0);
  const bifaciality = Math.min(1.0, Math.max(0.4, input.bifacialityFactor ?? 0.80));
  const structLoss = Math.min(0.3, Math.max(0, input.structuralRearShadingLoss ?? 0.05));
  const frontPoa = Math.max(0, input.frontPoaWm2 ?? 800);

  // Ground Coverage Ratio (GCR)
  const gcr = Math.min(0.9, width / pitch);

  // Unshaded ground width between tables
  const groundVisibleWidth = Math.max(0.1, pitch - width * Math.cos(tiltRad));

  // Geometric view factor from ground to rear surface
  // Approximated by Hottel's crossed-string method for infinite parallel rows:
  // Rear tilt angle facing ground is (180° - tilt)
  const rearTiltFactor = (1 + Math.cos(Math.PI - tiltRad)) / 2;
  const clearanceFactor = Math.min(1.0, clearance / (clearance + width * 0.3));
  const rowShadowingFactor = Math.max(0.2, 1 - gcr * 0.7);

  const vfGroundToRear = Math.min(0.6, rearTiltFactor * clearanceFactor * rowShadowingFactor);

  // Ground-reflected irradiance reaching rear surface
  const groundReflectedWm2 = frontPoa * albedo * vfGroundToRear;

  // Apply structural obstruction (purlins/tubes) and module bifaciality
  const effectiveRearPoaWm2 = groundReflectedWm2 * (1 - structLoss);
  const rearEquivalentFrontWm2 = effectiveRearPoaWm2 * bifaciality;

  const bifacialGainFraction = frontPoa > 0
    ? Math.round((rearEquivalentFrontWm2 / frontPoa) * 1000) / 1000
    : 0;
  const totalEquivalentPoaWm2 = Math.round((frontPoa + rearEquivalentFrontWm2) * 10) / 10;

  return {
    vfGroundToRear: Math.round(vfGroundToRear * 1000) / 1000,
    effectiveRearPoaWm2: Math.round(effectiveRearPoaWm2 * 10) / 10,
    bifacialGainFraction,
    totalEquivalentPoaWm2,
  };
}

export interface SoilingTimeSeriesInput {
  /** Array of daily precipitation amounts over 365 days (mm/day) */
  dailyPrecipitationMm: number[];
  /** Daily dust/soiling accumulation rate (%/day, default 0.20%/day) */
  dailyAccumulationRatePct?: number;
  /** Rainfall threshold required to wash panels clean (mm/day, default 5.0 mm) */
  rainCleanThresholdMm?: number;
  /** Residual un-washable soiling even after heavy rain (%, default 0.5%) */
  residualSoilingPct?: number;
  /** Maximum possible soiling cap before wind/gravity self-shedding (%, default 25%) */
  maxSoilingCapPct?: number;
}

export interface SoilingTimeSeriesResult {
  /** Array of daily soiling loss percentages over 365 days (%) */
  dailySoilingLossPct: number[];
  /** Array of monthly average soiling loss percentages (12 values, %) */
  monthlyAverageSoilingPct: number[];
  /** Annual average soiling loss percentage (%) */
  annualAverageSoilingPct: number;
  /** Number of rain cleaning events triggered over the year */
  cleanEventsCount: number;
}

export function calculateSoilingTimeSeries(input: SoilingTimeSeriesInput): SoilingTimeSeriesResult {
  const precip = input.dailyPrecipitationMm;
  const nDays = precip.length || 365;
  const rate = input.dailyAccumulationRatePct ?? 0.20;
  const thresh = input.rainCleanThresholdMm ?? 5.0;
  const residual = input.residualSoilingPct ?? 0.5;
  const maxCap = input.maxSoilingCapPct ?? 25.0;

  const dailySoilingLossPct: number[] = [];
  let currentSoiling = residual;
  let cleanEventsCount = 0;

  for (let day = 0; day < nDays; day++) {
    const rain = precip[day] ?? 0;
    if (rain >= thresh) {
      // Cleaned by rain
      currentSoiling = residual;
      cleanEventsCount++;
    } else if (rain > 1.0) {
      // Partial wash
      currentSoiling = Math.max(residual, currentSoiling - rain * 0.5);
    } else {
      // Dry day accumulation
      currentSoiling = Math.min(maxCap, currentSoiling + rate);
    }
    dailySoilingLossPct.push(Math.round(currentSoiling * 100) / 100);
  }

  // Calculate monthly and annual averages
  const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const monthlyAverageSoilingPct: number[] = [];
  let dayIdx = 0;
  let totalSum = 0;

  for (let m = 0; m < 12; m++) {
    const mDays = daysInMonth[m] || 30;
    let mSum = 0;
    let count = 0;
    for (let d = 0; d < mDays && dayIdx < nDays; d++, dayIdx++) {
      mSum += dailySoilingLossPct[dayIdx];
      count++;
    }
    const mAvg = count > 0 ? (mSum / count) : residual;
    monthlyAverageSoilingPct.push(Math.round(mAvg * 100) / 100);
    totalSum += mSum;
  }

  const annualAverageSoilingPct = Math.round((totalSum / nDays) * 100) / 100;

  return {
    dailySoilingLossPct,
    monthlyAverageSoilingPct,
    annualAverageSoilingPct,
    cleanEventsCount,
  };
}

export interface LifecycleDegradationInput {
  /** Year 1 initial Light-Induced Degradation (LID, %, default 1.0% for N-type TOPCon) */
  year1LidPct?: number;
  /** Annual linear degradation rate after Year 1 (%/year, default 0.45%/year) */
  annualDegradationRatePct?: number;
  /** Year 1 baseline annual energy yield (MWh or kWh, default 1000) */
  year1BaseYield: number;
  /** Project lifespan in years (default 25, max 35) */
  projectYears?: number;
  /** Inter-annual weather variability standard deviation (%, default 4.5%) */
  weatherUncertaintyPct?: number;
  /** Degradation modeling uncertainty standard deviation (%, default 1.5%) */
  degradationUncertaintyPct?: number;
}

export interface LifecycleYearResult {
  year: number;
  p50Yield: number;
  p75Yield: number;
  p90Yield: number;
  degradationPct: number;
}

export interface LifecycleDegradationResult {
  /** Annual yield projection for each project year */
  yearlyResults: LifecycleYearResult[];
  /** Total cumulative energy generation over project lifespan (P50) */
  totalP50LifetimeYield: number;
  /** Total cumulative energy generation over project lifespan (P75) */
  totalP75LifetimeYield: number;
  /** Total cumulative energy generation over project lifespan (P90) */
  totalP90LifetimeYield: number;
  /** Levelized degradation loss over lifespan (%) */
  levelizedDegradationPct: number;
}

export function calculateLifecycleDegradation(input: LifecycleDegradationInput): LifecycleDegradationResult {
  const years = Math.min(35, Math.max(1, input.projectYears ?? 25));
  const lid = input.year1LidPct ?? 1.0;
  const annualRate = input.annualDegradationRatePct ?? 0.45;
  const baseYield = Math.max(0, input.year1BaseYield);
  const sigmaWeather = (input.weatherUncertaintyPct ?? 4.5) / 100;
  const sigmaDeg = (input.degradationUncertaintyPct ?? 1.5) / 100;

  // Combined uncertainty standard deviation (RSS)
  const totalSigma = Math.sqrt(sigmaWeather * sigmaWeather + sigmaDeg * sigmaDeg);

  // Normal distribution z-scores: P75 ≈ -0.674, P90 ≈ -1.282
  const z75 = 0.674;
  const z90 = 1.282;

  const yearlyResults: LifecycleYearResult[] = [];
  let sumP50 = 0;
  let sumP75 = 0;
  let sumP90 = 0;

  for (let y = 1; y <= years; y++) {
    // Cumulative degradation in year y
    const degPct = y === 1 ? lid : (lid + (y - 1) * annualRate);
    const p50 = baseYield * (1 - degPct / 100);

    // Uncertainty band widens slightly over time due to compounding degradation uncertainty
    const yearSigma = Math.sqrt(sigmaWeather * sigmaWeather + (sigmaDeg * Math.sqrt(y)) * (sigmaDeg * Math.sqrt(y)));
    const p75 = Math.max(0, p50 * (1 - z75 * yearSigma));
    const p90 = Math.max(0, p50 * (1 - z90 * yearSigma));

    yearlyResults.push({
      year: y,
      p50Yield: Math.round(p50 * 10) / 10,
      p75Yield: Math.round(p75 * 10) / 10,
      p90Yield: Math.round(p90 * 10) / 10,
      degradationPct: Math.round(degPct * 100) / 100,
    });

    sumP50 += p50;
    sumP75 += p75;
    sumP90 += p90;
  }

  const levelizedDegradationPct = baseYield > 0
    ? Math.round((1 - (sumP50 / (baseYield * years))) * 1000) / 10
    : 0;

  return {
    yearlyResults,
    totalP50LifetimeYield: Math.round(sumP50 * 10) / 10,
    totalP75LifetimeYield: Math.round(sumP75 * 10) / 10,
    totalP90LifetimeYield: Math.round(sumP90 * 10) / 10,
    levelizedDegradationPct,
  };
}
