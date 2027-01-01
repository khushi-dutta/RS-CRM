// =============================================================================
// Earthing & Grounding Design Engine (IS 3043 / IEEE 80)
//
// Calculates:
//   1. Earthing Conductor cross-section sizing based on fault current (IEEE 80 cl 11.3)
//   2. Grounding grid & electrode resistance (IS 3043 / Sverak / Dwight)
//   3. Tolerable touch and step voltages vs. actual mesh & step potentials (IEEE 80)
// =============================================================================

import type { EarthingConfig } from '../store/types';

export interface EarthingDesignResult {
  conductorMinAreaMm2: number;
  selectedConductorLabel: string;
  singleElectrodeResistanceOhms: number;
  gridOnlyResistanceOhms: number;
  totalSystemResistanceOhms: number;
  tolerableTouchVoltageV: number;
  tolerableStepVoltageV: number;
  calculatedMeshVoltageV: number;
  calculatedStepVoltageV: number;
  isTouchSafe: boolean;
  isStepSafe: boolean;
  isResistanceCompliant: boolean;
  complianceNotes: string[];
}

export function calculateEarthingDesign(
  config: EarthingConfig,
  gridAreaM2: number,
  gridPerimeterM: number,
  gridLengthM: number,
  rodCount: number,
  // IS 3043: ≤ 1 Ω for power stations / MV substations, ≤ 5 Ω for distribution
  // and PV array earthing. Pass 1.0 when the plant has an MV/HV yard.
  targetResistanceOhms: number = 5.0,
): EarthingDesignResult {
  const {
    soilResistivityOm,
    faultCurrentKa,
    faultDurationS,
    electrodeType,
    electrodeLengthM,
    electrodeDiameterMm,
    surfaceLayerType,
    surfaceLayerResistivityOm,
    surfaceLayerThicknessM,
  } = config;

  const I_f = faultCurrentKa * 1000; // Amps
  const t_c = faultDurationS;

  // 1. Conductor Sizing (IEEE 80 cl. 11.3)
  // Constant values from IEEE 80 Table 1
  let TCAP = 3.28; // J/cm3/C (Steel)
  let alpha_r = 0.0016; // 1/C (Steel)
  let rho_r = 20.1; // micro-ohm-cm (Steel)
  let K_0 = 607; // C (Steel)
  let T_m = 620; // Max temp for GI steel (C)
  let T_a = 40; // Ambient (C)

  if (electrodeType === 'copper') {
    TCAP = 3.42; // Copper
    alpha_r = 0.00393;
    rho_r = 1.72;
    K_0 = 234;
    T_m = 1084; // Max temp for copper (C)
  }

  // IEEE 80 Eq. 37: A[mm²] = I[kA] / sqrt((TCAP·1e-4)/(t_c·α_r·ρ_r) · ln((K0+Tm)/(K0+Ta))).
  // With I in amps the 1e-4 scale combines with the 1e6 from kA→A inside the
  // square root to give TCAP·1e2.
  const denom = (TCAP * 100) / (t_c * alpha_r * rho_r);
  const lnTerm = Math.log((K_0 + T_m) / (K_0 + T_a));
  const areaMm2 = I_f / Math.sqrt(denom * lnTerm);

  // Round up to standard sizes (IS 2062/IS 3043 strips or cables)
  let selectedLabel = '';
  if (electrodeType === 'gi') {
    if (areaMm2 <= 75) selectedLabel = '25x3 mm GI Strip (75 mm²)';
    else if (areaMm2 <= 150) selectedLabel = '25x6 mm GI Strip (150 mm²)';
    else if (areaMm2 <= 240) selectedLabel = '40x6 mm GI Strip (240 mm²)';
    else selectedLabel = '50x8 mm GI Strip (400 mm²)';
  } else {
    if (areaMm2 <= 16) selectedLabel = '16 mm² Cu Cable';
    else if (areaMm2 <= 25) selectedLabel = '25 mm² Cu Cable';
    else if (areaMm2 <= 35) selectedLabel = '35 mm² Cu Cable';
    else if (areaMm2 <= 50) selectedLabel = '50 mm² Cu Cable';
    else if (areaMm2 <= 70) selectedLabel = '70 mm² Cu Cable';
    else selectedLabel = '95 mm² Cu Cable';
  }

  // 2. Electrode Resistance
  // Single vertical rod/pipe electrode (IS 3043 / BS 7430)
  const d_electrode = electrodeDiameterMm / 1000;
  const singleElectrodeResistance =
    (soilResistivityOm / (2 * Math.PI * electrodeLengthM)) *
    (Math.log((8 * electrodeLengthM) / d_electrode) - 1);

  // Parallel rod resistance combined (with spacing factor)
  // Assuming rods are spaced at twice their length, group reduction factor η ≈ 0.9 / √N
  const combinedRodsR = rodCount > 0
    ? (singleElectrodeResistance / rodCount) * (1 + 0.1 * Math.sqrt(rodCount))
    : Infinity;

  // Grid-only resistance (Laurent & Nieman formula)
  // R_g = ρ/4r + ρ/L (r = equivalent circle radius = √(A/π))
  const eqRadius = Math.sqrt(gridAreaM2 / Math.PI);
  const gridOnlyR = gridAreaM2 > 0
    ? (soilResistivityOm / (4 * eqRadius)) + (soilResistivityOm / gridLengthM)
    : Infinity;

  // Combined system resistance (Sverak's formula)
  // R_total = (R_grid * R_rods - R_mut^2) / (R_grid + R_rods - 2*R_mut)
  // Simplified parallel combination is standard engineering approximation for large yards
  const totalR = rodCount > 0
    ? (gridOnlyR * combinedRodsR) / (gridOnlyR + combinedRodsR)
    : gridOnlyR;

  // 3. Safety Voltages (IEEE 80)
  const h_s = surfaceLayerThicknessM;
  const rho_s = surfaceLayerType === 'none' ? soilResistivityOm : surfaceLayerResistivityOm;

  // Surface layer derating factor C_s (IEEE 80 Eq 28)
  const C_s = surfaceLayerType === 'none'
    ? 1.0
    : 1 - (0.09 * (1 - soilResistivityOm / rho_s)) / (2 * h_s + 0.09);

  // Tolerable voltages (IEEE 80 cl 8.3 & 8.4, 50 kg body weight)
  const E_touch_tol = (1000 + 1.5 * C_s * rho_s) * (0.116 / Math.sqrt(t_c));
  const E_step_tol = (1000 + 6.0 * C_s * rho_s) * (0.116 / Math.sqrt(t_c));

  // 4. Actual Grid Potentials (IEEE 80 cl 16.5)
  // Mesh voltage: E_m = ρ * I_g * K_m * K_i / L_M
  // Step voltage: E_s = ρ * I_g * K_s * K_i / L_S
  // Let's assume standard grid parameters for calculation:
  const gridDepth = 0.5; // h = 0.5m
  const D_mesh = 6.0; // Mesh spacing (m)
  
  // Grid parameters
  const L_M = gridLengthM + (1.15 * rodCount * electrodeLengthM); // Effective length for mesh voltage
  const L_S = gridLengthM + (1.05 * rodCount * electrodeLengthM); // Effective length for step voltage

  // Ki (correction factor for grid geometry)
  // Ki = 0.644 + 0.148 * n (n = number of parallel conductors)
  // Estimating n based on grid area and mesh size:
  const n_cond = Math.max(3, Math.round(gridPerimeterM / (4 * D_mesh)));
  const K_i = 0.644 + 0.148 * n_cond;

  // Km (spacing factor for mesh voltage)
  const K_ii = 1.0; // for grid with ground rods at corners
  const K_h = Math.sqrt(1 + gridDepth); // K_h = √(1 + h)
  const K_m = (1 / (2 * Math.PI)) * (
    Math.log((D_mesh * D_mesh) / (16 * gridDepth * (electrodeDiameterMm / 1000)) + 
    ((D_mesh + 2 * gridDepth) * (D_mesh + 2 * gridDepth)) / (8 * D_mesh * (electrodeDiameterMm / 1000)) - 
    gridDepth / (4 * (electrodeDiameterMm / 1000))) + 
    (K_ii / K_h) * Math.log(8 / (Math.PI * (2 * n_cond - 1)))
  );

  // Ks (spacing factor for step voltage)
  const K_s = (1 / Math.PI) * (
    (1 / (2 * gridDepth)) + 
    (1 / (D_mesh + gridDepth)) + 
    (1 / D_mesh) * (1 - Math.pow(0.5, n_cond - 2))
  );

  // Max grid current Ig. Assume 60% of fault current disperses into the earth (40% returns via shield wires)
  const I_g = 0.6 * I_f;

  const calculatedMesh = (soilResistivityOm * I_g * K_m * K_i) / L_M;
  const calculatedStep = (soilResistivityOm * I_g * K_s * K_i) / L_S;

  // Compliance Checks
  const isTouchSafe = calculatedMesh <= E_touch_tol;
  const isStepSafe = calculatedStep <= E_step_tol;
  // Compare at report precision so the printed resistance and the verdict agree
  const totalRRounded = Math.round(totalR * 100) / 100;
  const isResistanceCompliant = totalRRounded <= targetResistanceOhms;

  const complianceNotes: string[] = [];
  complianceNotes.push(
    `Fault current sizing requires ${areaMm2.toFixed(1)} mm² conductor. Selected: ${selectedLabel}.`
  );
  complianceNotes.push(
    `Earth grid resistance is ${totalR.toFixed(2)} Ω (Target: ≤ ${targetResistanceOhms.toFixed(1)} Ω per IS 3043).`
  );
  complianceNotes.push(
    `Assumptions: grid burial depth ${gridDepth} m, mesh spacing ${D_mesh} m, ` +
    `${Math.round((I_g / I_f) * 100)}% of fault current dissipated to earth (remainder via shield wires/cable sheaths), ` +
    `grid conductor diameter taken as electrode diameter (${electrodeDiameterMm} mm). Verify against final grid layout.`
  );
  if (isTouchSafe) {
    complianceNotes.push(`Mesh voltage (${Math.round(calculatedMesh)} V) is below tolerable touch voltage (${Math.round(E_touch_tol)} V). Safe.`);
  } else {
    complianceNotes.push(`WARNING: Mesh voltage (${Math.round(calculatedMesh)} V) exceeds tolerable touch limit (${Math.round(E_touch_tol)} V)!`);
  }
  if (isStepSafe) {
    complianceNotes.push(`Step voltage (${Math.round(calculatedStep)} V) is below tolerable step voltage (${Math.round(E_step_tol)} V). Safe.`);
  } else {
    complianceNotes.push(`WARNING: Step voltage (${Math.round(calculatedStep)} V) exceeds tolerable step limit (${Math.round(E_step_tol)} V)!`);
  }

  return {
    conductorMinAreaMm2: Math.round(areaMm2 * 10) / 10,
    selectedConductorLabel: selectedLabel,
    singleElectrodeResistanceOhms: Math.round(singleElectrodeResistance * 100) / 100,
    gridOnlyResistanceOhms: Math.round(gridOnlyR * 100) / 100,
    totalSystemResistanceOhms: Math.round(totalR * 100) / 100,
    tolerableTouchVoltageV: Math.round(E_touch_tol),
    tolerableStepVoltageV: Math.round(E_step_tol),
    calculatedMeshVoltageV: Math.round(calculatedMesh),
    calculatedStepVoltageV: Math.round(calculatedStep),
    isTouchSafe,
    isStepSafe,
    isResistanceCompliant,
    complianceNotes,
  };
}
