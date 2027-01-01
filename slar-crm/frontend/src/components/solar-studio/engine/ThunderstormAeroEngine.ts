// =============================================================================
// Thunderstorm & Aerodynamic Uplift Engine — IS 875 (Part 3) & IS 800 (LSD)
// Computes live storm pressures, net uplift vs hold-down resistance, critical
// wind speed (V_crit) where panels lift off the roof, and rainfall runoff load.
//
// Uplift check is the IS 800 Table 4 C3 combination:  0.9·DL − 1.5·WL↑
// (same combination StructuralDesignEngine documents and applies).
// =============================================================================

import { terrainHeightFactorK2, riskCoefficientK1, netPressureCoefficient } from './StructuralDesignEngine';

const G = 9.81;
const NU_WATER = 1.0e-6;     // kinematic viscosity of water at ~20 °C (m²/s)
const GAMMA_WATER = 9.81;    // unit weight of water (kN/m³)

/** IS 800 Table 4, combination C3 (uplift): 0.9·DL − 1.5·WL↑. */
const DEAD_LOAD_FACTOR = 0.9;
const WIND_LOAD_FACTOR = 1.5;

export interface ThunderstormSimulationInput {
  basicWindSpeedMs: number;       // Current wind speed Vb (m/s), a 3-sec gust per IS 875-3
  rainfallRateMmHr: number;       // Rainfall intensity (mm/hr)
  structureType: string;          // e.g. 'fixed_tilt_double', 'elevated_roof', 'flush_roof'
  tiltDeg: number;                // Tilt angle (degrees)
  tableAreaM2: number;            // Surface area of panel array (m2)
  deadWeightKN: number;           // Total dead weight of modules + rails (kN)
  numAnchors: number;             // Number of hold-down anchors / footings
  anchorPulloutCapacityKN: number;// Design pullout resistance per anchor (kN)
  heightAboveGroundM: number;     // Building / roof height (m)
  terrainCategory: 1 | 2 | 3 | 4; // Terrain category
  /** Slope length of the panel plane (m) — sets the runoff film. Default 2.0 (one portrait module). */
  panelSlopeLengthM?: number;
  /** IS 875-3 cl. 6.3.3 topography factor k3. Default 1.0 (flat terrain). */
  topographyK3?: number;
  /** IS 875-3 cl. 6.3.4 importance factor k4 for CYCLONIC REGIONS only.
   *  Default 1.0. Use 1.15 for industrial structures / 1.30 for post-cyclone
   *  importance, and only along the declared cyclone-prone coastline. */
  cycloneImportanceK4?: number;
}

export interface ThunderstormSimulationResult {
  // Live Wind Parameters
  currentWindSpeedMs: number;
  currentWindSpeedKmh: number;
  designWindSpeedVzMs: number;
  designPressurePzPa: number;
  designPressureKPa: number;

  // Aerodynamic Forces (characteristic, i.e. unfactored)
  netPressureCoeffCp: number;
  upliftForceKN: number;          // Suction normal to the panel plane (kN)
  verticalUpliftKN: number;       // Vertical component of that suction (kN)
  lateralDragForceKN: number;     // Downwind lateral shear force (kN)

  // Factored uplift demand
  designUpliftKN: number;         // 1.5 * verticalUplift (IS 800 C3 wind term)

  // Hold-down & Resistance
  factoredDeadLoadKN: number;     // 0.9 * DeadWeight (IS 800 C3 dead term)
  totalAnchorCapacityKN: number;  // Total anchor hold-down resistance
  totalHoldDownResistanceKN: number; // Factored DL + Anchors

  // Critical Failure Thresholds
  criticalWindSpeedMs: number;    // V_crit where designUplift >= hold-down (m/s)
  criticalWindSpeedKmh: number;   // V_crit in km/h
  safetyFactorUplift: number;     // HoldDown / designUplift (>=1 passes C3)
  remainingCapacityKN: number;    // HoldDown - designUplift (>0 safe, <0 failure)

  // Rain / Storm Effects — reported as gravity load only, NEVER as uplift ballast
  rainWaterLoadKN: number;        // Weight of the runoff film on the panel plane
  rainAccumulationMm: number;     // Mean runoff film depth

  // Status & Animation Stage
  status: 'SAFE' | 'WARNING_VIBRATION' | 'CRITICAL_DETACHED';
  statusMessage: string;
  detachmentProgress: number;     // 0 = grounded, 0..1 transition, 1 = fully airborne
}

/**
 * Mean depth (mm) of the water film retained on a draining, tilted panel plane.
 *
 * A tilted module does not pond — it sheds continuously, so what sits on the
 * glass is a gravity-driven runoff film. Its thickness follows Nusselt
 * falling-film theory for laminar flow down an inclined plane:
 *
 *   δ(x) = (3·ν·q(x) / (g·sin θ))^(1/3),   q(x) = R·x   [flow per unit width]
 *
 * δ ∝ x^(1/3), so the slope-length average is (3/4)·δ(L). At 100 mm/hr on a
 * 15° / 2 m module this yields ~0.3 mm — sub-millimetre even in a cloudburst.
 *
 * Below ~2° the plane is effectively flat and true ponding becomes possible,
 * but that is governed by roof drainage rather than the module: sin θ is floored
 * and the result capped, so this stays an estimate and not a drainage design.
 */
export function runoffFilmDepthMm(
  rainfallRateMmHr: number,
  tiltDeg: number,
  slopeLengthM: number,
): number {
  const R = Math.max(0, rainfallRateMmHr) / 1000 / 3600; // mm/hr -> m/s
  if (R <= 0) return 0;
  const L = Math.max(0.5, slopeLengthM);
  const sinT = Math.max(
    Math.sin((2 * Math.PI) / 180),
    Math.sin((Math.max(0, Math.min(90, tiltDeg)) * Math.PI) / 180),
  );
  const qAtBottomEdge = R * L;                                        // m²/s per unit width
  const deltaMaxM = Math.cbrt((3 * NU_WATER * qAtBottomEdge) / (G * sinT));
  return Math.min(5, 0.75 * deltaMaxM * 1000);
}

/**
 * Calculates thunderstorm aerodynamic uplift, critical lift-off wind speed,
 * and failure state for a solar array.
 */
export function calculateThunderstormUplift(
  input: ThunderstormSimulationInput
): ThunderstormSimulationResult {
  const vb = Math.max(0.1, input.basicWindSpeedMs);
  const tilt = Math.max(0, Math.min(90, input.tiltDeg || 15));
  const area = Math.max(1, input.tableAreaM2 || 20);
  const height = Math.max(3, input.heightAboveGroundM || 10);
  const cat = input.terrainCategory || 2;

  // 1. Factors per IS 875 Part 3
  const k1 = riskCoefficientK1(vb, 50);
  const k2 = terrainHeightFactorK2(height, cat);
  const k3 = input.topographyK3 ?? 1.0;
  // k4 is the cyclonic-region importance factor, not a gust allowance: Vb is
  // already a 3-sec gust, so squall gustiness must not be added on top of it.
  const k4 = input.cycloneImportanceK4 ?? 1.0;

  const vz = vb * k1 * k2 * k3 * k4;
  const pz = 0.6 * vz * vz; // N/m2 (Pa)

  // Net pressure coefficient (suction upward)
  const cpNet = Math.abs(netPressureCoefficient(tilt, input.structureType));

  // Suction acts normal to the panel plane; only its vertical component is
  // resisted by dead weight and anchor pullout.
  const tiltRad = (tilt * Math.PI) / 180;
  const upliftForceKN = (pz * cpNet * area) / 1000;
  const verticalUpliftKN = upliftForceKN * Math.cos(tiltRad);
  const designUpliftKN = WIND_LOAD_FACTOR * verticalUpliftKN;

  // Drag force in kN
  const cDrag = 1.2 * Math.sin(tiltRad) + 0.2;
  const lateralDragForceKN = (pz * cDrag * area) / 1000;

  // Hold-Down resistance — IS 800 C3: only reliably-present dead load resists
  // uplift. Rain runoff is a transient live load (the same storm sheds and
  // strips it), so it is reported below but deliberately excluded here.
  const dl = Math.max(0.5, input.deadWeightKN || 2.5);
  const factoredDeadLoadKN = DEAD_LOAD_FACTOR * dl;
  const numAnchors = Math.max(2, input.numAnchors || 4);
  const pulloutPerAnchor = Math.max(0.5, input.anchorPulloutCapacityKN || 4.0);
  const totalAnchorCapacityKN = numAnchors * pulloutPerAnchor;
  const totalHoldDownResistanceKN = factoredDeadLoadKN + totalAnchorCapacityKN;

  // Rain runoff film — gravity load reporting only (see runoffFilmDepthMm).
  const rainAccumulationMm = runoffFilmDepthMm(
    input.rainfallRateMmHr,
    tilt,
    input.panelSlopeLengthM ?? 2.0,
  );
  const rainWaterLoadKN = area * (rainAccumulationMm / 1000) * GAMMA_WATER;

  // Critical Wind Speed V_crit (m/s) where designUplift == totalHoldDown:
  //   1.5 · (0.6·(V_crit·K)² · Cp · A · cos θ) / 1000 = R_hold
  //   (V_crit·K)² = R_hold·1000 / (1.5 · 0.6 · Cp · A · cos θ)
  const kCombined = k1 * k2 * k3 * k4;
  const critVzSquared =
    (totalHoldDownResistanceKN * 1000) /
    (WIND_LOAD_FACTOR * 0.6 * cpNet * area * Math.max(0.05, Math.cos(tiltRad)));
  const critVz = Math.sqrt(Math.max(1, critVzSquared));
  const criticalWindSpeedMs = critVz / Math.max(0.1, kCombined);
  const criticalWindSpeedKmh = criticalWindSpeedMs * 3.6;

  // Safety factor against uplift — capacity / factored demand, so <1 fails C3.
  const safetyFactorUplift = designUpliftKN > 0.001 ? totalHoldDownResistanceKN / designUpliftKN : 99.9;
  const remainingCapacityKN = totalHoldDownResistanceKN - designUpliftKN;

  // Status determination. safetyFactorUplift <= 1 is exactly vb >= V_crit
  // (demand scales with vb²), so V_crit alone drives the thresholds.
  let status: 'SAFE' | 'WARNING_VIBRATION' | 'CRITICAL_DETACHED' = 'SAFE';
  let statusMessage = 'Structure stable. Aerodynamic uplift well within hold-down limits.';
  let detachmentProgress = 0;

  if (vb >= criticalWindSpeedMs) {
    status = 'CRITICAL_DETACHED';
    const overageRatio = (vb - criticalWindSpeedMs) / Math.max(1, criticalWindSpeedMs * 0.25);
    detachmentProgress = Math.min(1, Math.max(0.15, overageRatio));
    statusMessage = `⚠️ CRITICAL STRUCTURAL FAILURE: Wind speed (${(vb * 3.6).toFixed(0)} km/h) exceeds critical threshold (${criticalWindSpeedKmh.toFixed(0)} km/h)! Factored uplift (${designUpliftKN.toFixed(1)} kN) overcomes anchor hold-down (${totalHoldDownResistanceKN.toFixed(1)} kN). Structure broken, buckled, and collapsed on roof deck!`;
  } else if (vb >= criticalWindSpeedMs * 0.75) {
    status = 'WARNING_VIBRATION';
    statusMessage = `⚡ WARNING: High aerodynamic suction (${upliftForceKN.toFixed(1)} kN). Approaching critical lift-off at ${criticalWindSpeedMs.toFixed(1)} m/s (${criticalWindSpeedKmh.toFixed(0)} km/h). Severe frame vibration and bolt fatigue stress.`;
  }

  return {
    currentWindSpeedMs: vb,
    currentWindSpeedKmh: vb * 3.6,
    designWindSpeedVzMs: vz,
    designPressurePzPa: pz,
    designPressureKPa: pz / 1000,
    netPressureCoeffCp: cpNet,
    upliftForceKN,
    verticalUpliftKN,
    lateralDragForceKN,
    designUpliftKN,
    factoredDeadLoadKN,
    totalAnchorCapacityKN,
    totalHoldDownResistanceKN,
    criticalWindSpeedMs,
    criticalWindSpeedKmh,
    safetyFactorUplift,
    remainingCapacityKN,
    rainWaterLoadKN,
    rainAccumulationMm,
    status,
    statusMessage,
    detachmentProgress,
  };
}
