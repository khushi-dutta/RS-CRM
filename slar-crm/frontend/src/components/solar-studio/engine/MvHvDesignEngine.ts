// =============================================================================
// MV/HV Utility-Scale Interconnection Engine
//
// Calculates:
//   1. Inverter-Duty step-up transformer sizing (kVA) & losses
//   2. Short-circuit contribution at MV Bus and PCC (utility + solar)
//   3. MV Relay coordination (50/51, 50N/51N) overcurrent clearing times
//   4. CEA connectivity / grid-code compliance reviews
// =============================================================================

import type { MvConfig } from '../store/types';

export interface MvHvDesignResult {
  requiredTransformerKva: number;
  selectedTransformerKva: number;
  fullLoadCurrentMvA: number;
  transformerImpedanceOhmsMv: number;
  shortCircuitGridContributionKa: number;
  shortCircuitSolarContributionKa: number;
  totalShortCircuitFaultCurrentKa: number;
  relayTripTimeOcS: number;
  relayTripTimeEfS: number;
  isRelayCoordinated: boolean;
  isCeaCompliant: boolean;
  complianceNotes: string[];
}

const STANDARD_TRANSFORMER_SIZES = [
  500, 750, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 7500, 8000, 10000, 12500
];

export function calculateMvHvDesign(
  config: MvConfig,
  totalInverterKw: number,
  targetPowerFactor = 0.95,
): MvHvDesignResult {
  const {
    voltageGradeKv,
    gridFaultLevelMva,
    transformerOverloadMarginPct,
    transformerZPct,
    relayTmsOc,
    relayTmsEf,
    relayPlugSettingOcPct,
    relayPlugSettingEfPct,
  } = config;

  const V_mv = voltageGradeKv * 1000; // e.g. 11000 or 33000 V
  const S_fault_grid = gridFaultLevelMva * 1e6; // VA

  // 1. Transformer Sizing
  // S_req = P_ac / cosφ * (1 + overload_margin / 100)
  const S_req = (totalInverterKw / targetPowerFactor) * (1 + transformerOverloadMarginPct / 100);
  
  // Find standard rating
  let selectedKva = STANDARD_TRANSFORMER_SIZES[STANDARD_TRANSFORMER_SIZES.length - 1];
  for (const size of STANDARD_TRANSFORMER_SIZES) {
    if (size >= S_req) {
      selectedKva = size;
      break;
    }
  }

  const S_tx_va = selectedKva * 1000;
  const I_flc_mv = S_tx_va / (Math.sqrt(3) * V_mv); // Full load current on MV side (A)

  // 2. Short-Circuit Fault Level
  // Grid impedance referred to MV side: Z_g = V^2 / S_fault
  const Z_g = (V_mv * V_mv) / S_fault_grid;
  const R_g = Z_g * 0.1; // X/R ratio of 10 for HV grids
  const X_g = Z_g * 0.995;

  // Transformer impedance referred to MV side: Z_tx = (Z%/100) * (V^2 / S_tx)
  const Z_tx = (transformerZPct / 100) * ((V_mv * V_mv) / S_tx_va);
  const R_tx = Z_tx * 0.2; // X/R ratio of 5 for typical distribution transformers
  const X_tx = Z_tx * 0.98;

  // Total fault impedance at MV busbar
  const R_tot = R_g + R_tx;
  const X_tot = X_g + X_tx;
  const Z_tot = Math.sqrt(R_tot * R_tot + X_tot * X_tot);

  // Symmetrical short circuit current from utility grid (kA)
  const I_sc_grid_ka = Z_tot > 0 ? (V_mv / (Math.sqrt(3) * Z_tot)) / 1000 : 25;

  // PV inverter short-circuit contribution (typically 1.2x rated current)
  // Stepped up: I_sc_solar = 1.2 * P_ac / (√3 * V_mv)
  const I_sc_solar_ka = totalInverterKw > 0
    ? (1.2 * totalInverterKw * 1000) / (Math.sqrt(3) * V_mv * 1000)
    : 0;

  // Total fault current (utility + solar) at MV side
  const I_sc_total_ka = I_sc_grid_ka + I_sc_solar_ka;

  // 3. Relay Coordination (50/51 Overcurrent and 50N/51N Earth Fault)
  // Relay pickup current = Plug Setting % * Nominal CT secondary / secondary current
  // In primary terms: I_pickup = Plug Setting % * CT ratio. Let's assume CT primary matches I_flc_mv.
  const I_pickup_oc = I_flc_mv * (relayPlugSettingOcPct / 100);
  const I_pickup_ef = I_flc_mv * (relayPlugSettingEfPct / 100);

  // Fault currents for relay evaluation
  const faultCurrentOc = I_sc_total_ka * 1000;
  const faultCurrentEf = I_sc_total_ka * 0.3 * 1000; // Assume earth fault current is ~30% of three-phase fault

  // PSM = I_fault / I_pickup
  const psmOc = faultCurrentOc / Math.max(1, I_pickup_oc);
  const psmEf = faultCurrentEf / Math.max(1, I_pickup_ef);

  // Clearing time using IEC Standard Inverse IDMT formula
  // t = TMS * 0.14 / (PSM^0.02 - 1)
  let t_oc = 99;
  if (psmOc > 1) {
    t_oc = relayTmsOc * (0.14 / (Math.pow(psmOc, 0.02) - 1));
  }
  let t_ef = 99;
  if (psmEf > 1) {
    t_ef = relayTmsEf * (0.14 / (Math.pow(psmEf, 0.02) - 1));
  }

  // Coordination check: trip times should be between 0.05s and 1.5s to coordinate with upstream utility breaker (usually 2.0s)
  const isRelayCoordinated = t_oc >= 0.1 && t_oc <= 1.0 && t_ef >= 0.1 && t_ef <= 1.0;

  // 4. CEA Grid Code Compliance
  // - LVRT/HVRT capability check (declared true if standard inverter duty)
  // - Reactive power capability: check if Q_cap >= 0.33 * P_ac
  const qCapKvar = totalInverterKw * Math.tan(Math.acos(targetPowerFactor));
  const isReactivePowerCodeCompliant = qCapKvar >= 0.33 * totalInverterKw;
  const isCeaCompliant = isReactivePowerCodeCompliant;

  const complianceNotes: string[] = [];
  complianceNotes.push(
    `Required step-up capacity is ${S_req.toFixed(1)} kVA. Selected: ${selectedKva} kVA.`
  );
  complianceNotes.push(
    `Transformer full load current on MV side: ${I_flc_mv.toFixed(1)} A.`
  );
  complianceNotes.push(
    `Short-circuit currents at MV Bus: Grid = ${I_sc_grid_ka.toFixed(2)} kA, Solar = ${I_sc_solar_ka.toFixed(3)} kA, Total = ${I_sc_total_ka.toFixed(2)} kA.`
  );
  if (psmOc > 1) {
    complianceNotes.push(
      `Overcurrent Relay (51): PSM = ${psmOc.toFixed(1)}, Primary Pickup = ${Math.round(I_pickup_oc)} A, Trip Time = ${t_oc.toFixed(2)} s (TMS = ${relayTmsOc}).`
    );
  } else {
    complianceNotes.push(`WARNING: Overcurrent relay pickup (${Math.round(I_pickup_oc)} A) is above fault current!`);
  }
  if (psmEf > 1) {
    complianceNotes.push(
      `Earth Fault Relay (51N): PSM = ${psmEf.toFixed(1)}, Primary Pickup = ${Math.round(I_pickup_ef)} A, Trip Time = ${t_ef.toFixed(2)} s (TMS = ${relayTmsEf}).`
    );
  } else {
    complianceNotes.push(`WARNING: Earth fault relay pickup (${Math.round(I_pickup_ef)} A) is above earth fault current!`);
  }

  if (isCeaCompliant) {
    complianceNotes.push(`CEA Connectivity: Inverter reactive power capability matches grid-code requirements (33% Q/P ratio).`);
  } else {
    complianceNotes.push(`WARNING: Inverter reactive capability is below CEA requirement (33% of nameplate)! Adjust target power factor.`);
  }

  return {
    requiredTransformerKva: Math.round(S_req),
    selectedTransformerKva: selectedKva,
    fullLoadCurrentMvA: Math.round(I_flc_mv * 10) / 10,
    transformerImpedanceOhmsMv: Math.round(Z_tx * 1000) / 1000,
    shortCircuitGridContributionKa: Math.round(I_sc_grid_ka * 100) / 100,
    shortCircuitSolarContributionKa: Math.round(I_sc_solar_ka * 1000) / 1000,
    totalShortCircuitFaultCurrentKa: Math.round(I_sc_total_ka * 100) / 100,
    relayTripTimeOcS: t_oc < 99 ? Math.round(t_oc * 100) / 100 : 9.9,
    relayTripTimeEfS: t_ef < 99 ? Math.round(t_ef * 100) / 100 : 9.9,
    isRelayCoordinated,
    isCeaCompliant,
    complianceNotes,
  };
}
