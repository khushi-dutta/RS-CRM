// =============================================================================
// Thermal Sizing Engine for Inverter / Transformer / BESS Enclosures
//
// Calculates total heat dissipation inside equipment enclosures from internal
// electrical losses (inverter inefficiency, transformer core/winding losses,
// busbar I²R) and solar radiation gain on exterior walls.
//
// Evaluates natural surface convection cooling and calculates required forced-air
// ventilation flow rates (m³/h and CFM) or active HVAC refrigeration capacity
// to maintain internal equipment temperatures below critical derating limits.
// =============================================================================

export interface EnclosureSurfaceSpec {
  /** Width W (m) */
  widthM: number;
  /** Depth D (m) */
  depthM: number;
  /** Height H (m) */
  heightM: number;
  /** Exterior solar absorptance α (0.20 for gloss white, 0.60 for grey, 0.90 for black, default 0.40) */
  solarAbsorptanceAlpha?: number;
  /** Overall heat transfer coefficient U (W/m²·K, default 5.5 W/m²·K for sheet metal) */
  heatTransferCoeffUWPerM2K?: number;
}

export interface HeatSourceSpec {
  id: string;
  name: string;
  /** Nominal active power rating (kW) */
  powerRatingKw: number;
  /** Operating efficiency (0.90 to 0.999, e.g., 0.985 for central inverter, 0.990 for transformer) */
  efficiency?: number;
  /** Fixed stand-by / core iron loss (W, default 0) */
  fixedLossW?: number;
}

export interface ThermalEnclosureInput {
  enclosure: EnclosureSurfaceSpec;
  heatSources: HeatSourceSpec[];
  /** Maximum design ambient outdoor temperature T_amb (°C, default 40°C) */
  ambientTemperatureC?: number;
  /** Maximum allowable internal equipment temperature T_max (°C, default 50°C) */
  maxAllowableInternalTempC?: number;
  /** Peak solar irradiance incident on enclosure roof/walls (W/m², default 800 W/m²) */
  solarIrradianceWm2?: number;
  /** Elevation above sea level for air density adjustment (m, default 0) */
  elevationM?: number;
}

export interface ThermalEnclosureResult {
  /** Total internal electrical heat dissipation (W) */
  internalElectricalLossW: number;
  /** Total solar radiation heat gain through enclosure shell (W) */
  solarRadiationGainW: number;
  /** Total net heat load requiring dissipation (W) */
  totalHeatLoadW: number;
  /** Heat dissipated via natural surface convection at max allowable temp (W) */
  naturalConvectionDissipationW: number;
  /** Net remaining heat requiring forced cooling (W) */
  netCoolingRequiredW: number;
  /** Required forced air ventilation volumetric flow rate (m³/h) */
  requiredAirflowM3PerHour: number;
  /** Required forced air ventilation volumetric flow rate (CFM) */
  requiredAirflowCfm: number;
  /** Recommended cooling method ('natural-convection' | 'forced-air-ventilation' | 'active-hvac-refrigeration') */
  recommendedCoolingMethod: 'natural-convection' | 'forced-air-ventilation' | 'active-hvac-refrigeration';
  /** Recommended HVAC air conditioner rating if forced air is insufficient or delta T is zero/negative (kW thermal) */
  recommendedHvacCapacityKw: number;
  /** Thermal report summary */
  summaryReport: string;
}

/**
 * Evaluates enclosure thermal loads and sizes ventilation or HVAC equipment.
 */
export function calculateEnclosureThermalSizing(input: ThermalEnclosureInput): ThermalEnclosureResult {
  const enc = input.enclosure;
  const T_amb = input.ambientTemperatureC ?? 40.0;
  const T_max = input.maxAllowableInternalTempC ?? 50.0;
  const G_solar = input.solarIrradianceWm2 ?? 800.0;
  const elev = input.elevationM ?? 0;

  const deltaT = T_max - T_amb;

  // Calculate internal electrical heat dissipation
  let internalLossW = 0;
  for (const src of input.heatSources) {
    const eta = Math.min(0.9999, Math.max(0.50, src.efficiency ?? 0.985));
    const varLoss = src.powerRatingKw * 1000 * (1 - eta);
    const fixedLoss = src.fixedLossW ?? 0;
    internalLossW += varLoss + fixedLoss;
  }

  // Calculate enclosure exposed surface area (roof + 4 walls, excluding bottom floor)
  const roofArea = enc.widthM * enc.depthM;
  const wallArea = 2 * (enc.widthM * enc.heightM + enc.depthM * enc.heightM);
  const totalSurfaceArea = roofArea + wallArea;

  // Solar radiation heat gain: Q_solar = α * G * Area_effective (assume ~40% of surface area sees direct sun simultaneously)
  const alpha = enc.solarAbsorptanceAlpha ?? 0.40;
  const solarGainW = alpha * G_solar * (roofArea + wallArea * 0.30);

  const totalHeatLoadW = internalLossW + solarGainW;

  // Natural convection cooling through enclosure shell: Q_conv = U * A * ΔT
  const U = enc.heatTransferCoeffUWPerM2K ?? 5.5;
  const naturalDissipationW = deltaT > 0 ? U * totalSurfaceArea * deltaT : 0;

  const netCoolingW = Math.max(0, totalHeatLoadW - naturalDissipationW);

  // Air density adjustment for elevation: ρ = ρ0 * exp(-z / 8400)
  const airDensityRatio = Math.exp(-elev / 8400);

  // Volumetric airflow required: V (m3/h) = (3300 * P_net_kw) / (ΔT * ρ_ratio)
  let m3h = 0;
  let cfm = 0;
  let hvacKw = 0;
  let method: 'natural-convection' | 'forced-air-ventilation' | 'active-hvac-refrigeration' = 'natural-convection';

  if (netCoolingW <= 0) {
    method = 'natural-convection';
  } else if (deltaT >= 3.0) {
    method = 'forced-air-ventilation';
    m3h = (3300 * (netCoolingW / 1000)) / (deltaT * airDensityRatio);
    cfm = m3h * 0.588578; // m3/h to CFM
  } else {
    // If ambient temperature is close to or exceeds max allowable internal temperature, forced air cannot cool
    method = 'active-hvac-refrigeration';
    hvacKw = Math.ceil((netCoolingW / 1000) * 1.25 * 10) / 10; // 25% safety margin
  }

  let report = `Natural convection dissipates ${Math.round(naturalDissipationW)} W. No forced cooling required.`;
  if (method === 'forced-air-ventilation') {
    report = `Forced-air ventilation required: ${Math.round(m3h)} m³/h (${Math.round(cfm)} CFM) with filter fans to maintain $\Delta T = ${Math.round(deltaT)}^\circ\text{C}$.`;
  } else if (method === 'active-hvac-refrigeration') {
    report = `Active HVAC refrigeration required (${hvacKw} kW thermal capacity). Forced air is ineffective due to low/negative temperature difference ($\Delta T = ${Math.round(deltaT)}^\circ\text{C}$).`;
  }

  return {
    internalElectricalLossW: Math.round(internalLossW),
    solarRadiationGainW: Math.round(solarGainW),
    totalHeatLoadW: Math.round(totalHeatLoadW),
    naturalConvectionDissipationW: Math.round(naturalDissipationW),
    netCoolingRequiredW: Math.round(netCoolingW),
    requiredAirflowM3PerHour: Math.round(m3h),
    requiredAirflowCfm: Math.round(cfm),
    recommendedCoolingMethod: method,
    recommendedHvacCapacityKw: hvacKw,
    summaryReport: report,
  };
}
