// =============================================================================
// Civil & Site Works Engineering Engine
//
// Calculates:
//   1. Stormwater runoff flow and concrete open drain sizing (Rational Method + Manning)
//   2. Fencing and internal perimeter road layouts
//   3. Control room and inverter station foundation clearance sizing
// =============================================================================

import type { CivilConfig } from '../store/types';

export interface CivilSiteResult {
  peakRunoffFlowM3s: number;
  drainVelocityMs: number;
  drainCapacityM3s: number;
  isDrainAdequate: boolean;
  recommendedDrainWidthMm: number;
  recommendedDrainDepthMm: number;
  calculatedRoadLengthM: number;
  calculatedFenceLengthM: number;
  controlRoomFoundationAreaM2: number;
  complianceNotes: string[];
}

export function calculateCivilSite(
  config: CivilConfig,
  siteAreaM2: number,
  sitePerimeterM: number,
  inverterCount: number,
): CivilSiteResult {
  const {
    rainfallIntensityMmHr,
    roadWidthM,
    fenceHeightM,
    controlRoomX,
    controlRoomY,
    controlRoomWidth,
    controlRoomLength,
  } = config;

  // 1. Storm-water Drainage Sizing (Rational Method: Q = C * I * A / 360)
  // Catchment area in Hectares (1 Hectare = 10,000 m2)
  const A_ha = siteAreaM2 / 10000;
  // Combined Runoff coefficient (assume 60% soil [0.3] + 40% PV panels [0.9] => 0.54 average)
  const C_runoff = 0.54;
  const I_rain = rainfallIntensityMmHr;
  
  // Peak runoff Q (m3/s)
  const Q_peak = (C_runoff * I_rain * A_ha) / 360;

  // Drain Sizing using Manning's Equation: V = (1/n) * Rh^(2/3) * S^(1/2)
  // Let's assume a rectangular brick/concrete drain:
  const n_manning = 0.015; // smooth concrete
  const S_slope = 0.005; // 0.5% standard slope for gravity drainage
  
  // Recommended drain width and depth
  let w_drain = 0.45; // m (450mm width)
  let d_drain = 0.45; // m (450mm depth)
  
  // Iterate to find adequate dimensions
  let attempts = 0;
  let isAdequate = false;
  let V_ms = 0;
  let Q_cap = 0;

  while (!isAdequate && attempts < 10) {
    const areaDrain = w_drain * d_drain;
    const wettedPerimeter = w_drain + 2 * d_drain;
    const Rh = wettedPerimeter > 0 ? areaDrain / wettedPerimeter : 0;
    
    V_ms = (1 / n_manning) * Math.pow(Rh, 2/3) * Math.sqrt(S_slope);
    Q_cap = areaDrain * V_ms;
    
    // Check if capacity satisfies peak flow with a 20% freeboard margin
    if (Q_cap >= Q_peak * 1.2) {
      isAdequate = true;
    } else {
      w_drain += 0.15; // increase in standard 150mm increments
      d_drain += 0.15;
      attempts++;
    }
  }

  // 2. Roads and Fencing Layout
  // Road goes around the inner boundary of the site perimeter
  const calculatedRoadLength = Math.max(0, sitePerimeterM - 4 * roadWidthM);
  // Boundary fence length follows the perimeter
  const calculatedFenceLength = sitePerimeterM;

  // 3. Control Room Foundation
  const crFoundationArea = controlRoomWidth * controlRoomLength;

  const complianceNotes: string[] = [];
  complianceNotes.push(
    `Peak stormwater runoff for ${A_ha.toFixed(2)} ha catchment area is ${Q_peak.toFixed(3)} m³/s.`
  );
  complianceNotes.push(
    `Concrete open drain sizing: Width = ${Math.round(w_drain * 1000)} mm, Depth = ${Math.round(d_drain * 1000)} mm (Discharge capacity = ${Q_cap.toFixed(3)} m³/s at ${V_ms.toFixed(1)} m/s velocity).`
  );
  if (isAdequate) {
    complianceNotes.push(`Stormwater drain design is ADEQUATE for the 25-year peak rainfall event.`);
  } else {
    complianceNotes.push(`WARNING: Sized drain is INSUFFICIENT for peak runoff! Consider split catchment routing.`);
  }
  complianceNotes.push(
    `Internal road: ${Math.round(calculatedRoadLength)} m length at ${roadWidthM.toFixed(1)} m width.`
  );
  complianceNotes.push(
    `Perimeter security fence: ${Math.round(calculatedFenceLength)} m length at ${fenceHeightM.toFixed(1)} m height.`
  );
  complianceNotes.push(
    `Control Room foundation footprint: ${controlRoomLength}m x ${controlRoomWidth}m (${crFoundationArea} m²).`
  );

  return {
    peakRunoffFlowM3s: Math.round(Q_peak * 1000) / 1000,
    drainVelocityMs: Math.round(V_ms * 10) / 10,
    drainCapacityM3s: Math.round(Q_cap * 1000) / 1000,
    isDrainAdequate: isAdequate,
    recommendedDrainWidthMm: Math.round(w_drain * 1000),
    recommendedDrainDepthMm: Math.round(d_drain * 1000),
    calculatedRoadLengthM: Math.round(calculatedRoadLength),
    calculatedFenceLengthM: Math.round(calculatedFenceLength),
    controlRoomFoundationAreaM2: crFoundationArea,
    complianceNotes,
  };
}
