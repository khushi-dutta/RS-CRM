// =============================================================================
// Battery Energy Storage System (BESS) Sizing & Dispatch Simulation Engine
//
// 1. BESS Sizing & BOM Generation:
//    Sizes LFP (Lithium Iron Phosphate) or NMC battery racks for backup power,
//    peak-shaving, or solar arbitrage, accounting for Depth of Discharge (DOD),
//    round-trip efficiency (RTE), HVAC auxiliary parasitics, and 10/15-year
//    End-of-Life (EOL) capacity retention buffers. Generates equipment BOM.
//
// 2. Dispatch Profile & Degradation Simulation:
//    Simulates hourly SOC (State of Charge) dispatch across TOU (Time of Use)
//    tariff structures, quantifying cycle life aging, round-trip energy losses,
//    and peak demand clipping savings.
// =============================================================================

export type BESSChemistry = 'lfp-lifepo4' | 'nmc-lithium';
export type BESSApplication = 'backup' | 'peak-shaving' | 'tou-arbitrage' | 'solar-self-consumption';

export interface BESSSizingInput {
  application: BESSApplication;
  /** Target power rating P_target (kW, e.g., 500 kW inverter PCS) */
  targetPowerKw: number;
  /** Target duration at rated power (hours, e.g. 4.0 hours for 2 MWh) */
  targetDurationHours: number;
  /** Battery chemistry (default lfp-lifepo4) */
  chemistry?: BESSChemistry;
  /** Maximum allowable Depth of Discharge (DOD, 0.50 to 1.0, default 0.90 for LFP) */
  maxDepthOfDischarge?: number;
  /** One-way charge/discharge efficiency (default 0.96 -> 92.16% RTE) */
  oneWayEfficiency?: number;
  /** End-of-Life (EOL) capacity retention target after warranty period (default 0.70 = 70%) */
  eolRetentionLimit?: number;
  /** Auxiliary HVAC / thermal management parasitic loss fraction (% of power rating, default 2.5%) */
  hvacAuxiliaryLossPct?: number;
  /** Standard modular rack/container size in kWh (default 100 kWh for commercial, 5000 kWh for utility) */
  modularBlockSizeKwh?: number;
}

export interface BESSBOMItem {
  category: string;
  description: string;
  quantity: number;
  unit: string;
  unitSpec: string;
}

export interface BESSSizingResult {
  /** Required usable energy capacity (kWh) */
  requiredUsableEnergyKwh: number;
  /** Required nominal installed energy capacity including DOD and EOL buffers (kWh) */
  nominalInstalledEnergyKwh: number;
  /** Recommended PCS (Bidirectional Inverter) AC power rating (kW) */
  pcsPowerRatingKw: number;
  /** System Round-Trip Efficiency (RTE, %) */
  roundTripEfficiencyPct: number;
  /** Continuous auxiliary HVAC parasitic load (kW) */
  auxiliaryHvacLoadKw: number;
  /** Estimated battery cycle life at rated DOD (cycles, e.g. 6000 for LFP) */
  estimatedCycleLife: number;
  /** Generated equipment Bill of Materials for BESS */
  bom: BESSBOMItem[];
}

/**
 * Sizes BESS capacity and generates equipment BOM.
 */
export function sizeBESS(input: BESSSizingInput): BESSSizingResult {
  const P = Math.max(1, input.targetPowerKw);
  const H = Math.max(0.5, input.targetDurationHours);
  const chem = input.chemistry ?? 'lfp-lifepo4';
  const dod = Math.min(1.0, Math.max(0.4, input.maxDepthOfDischarge ?? (chem === 'lfp-lifepo4' ? 0.90 : 0.80)));
  const etaOneWay = Math.min(0.99, Math.max(0.85, input.oneWayEfficiency ?? 0.96));
  const eol = Math.min(0.95, Math.max(0.50, input.eolRetentionLimit ?? 0.70));
  const hvacPct = input.hvacAuxiliaryLossPct ?? 2.5;
  const blockSize = input.modularBlockSizeKwh ?? (P >= 1000 ? 5000 : 100);

  const rtePct = Math.round((etaOneWay * etaOneWay) * 1000) / 10;
  const auxLoadKw = Math.round((P * (hvacPct / 100)) * 10) / 10;

  // Usable energy needed at inverter output over target duration
  const requiredUsableKwh = P * H;

  // Nominal installed energy capacity = Usable / (DOD * Discharge Efficiency * EOL Retention)
  const rawNominalKwh = requiredUsableKwh / (dod * etaOneWay * eol);

  // Round up to nearest modular block size
  const numBlocks = Math.ceil(rawNominalKwh / blockSize);
  const nominalInstalledKwh = numBlocks * blockSize;

  const cycleLife = chem === 'lfp-lifepo4' ? 6500 : 3500;

  const bom: BESSBOMItem[] = [
    {
      category: 'Battery Enclosure',
      description: `${chem === 'lfp-lifepo4' ? 'LFP' : 'NMC'} Battery Storage Block (${blockSize} kWh nominal)`,
      quantity: numBlocks,
      unit: 'Blocks',
      unitSpec: `${blockSize} kWh / ${Math.round(blockSize * dod)} kWh usable at ${dod * 100}% DOD`,
    },
    {
      category: 'Power Conversion System (PCS)',
      description: `Bidirectional Battery Inverter (${P} kW AC rated, Grid-Forming/Grid-Following)`,
      quantity: Math.ceil(P / (P >= 1000 ? 1000 : 250)),
      unit: 'Units',
      unitSpec: `${P} kW continuous discharge / charge`,
    },
    {
      category: 'Battery Management System (BMS)',
      description: 'Master BMS Controller & Thermal Interlock System',
      quantity: 1,
      unit: 'System',
      unitSpec: 'CAN / Modbus TCP communication, cell balancing, thermal runaway protection',
    },
    {
      category: 'HVAC & Fire Suppression',
      description: 'Precision Liquid/Air Cooling & NFPA 855 Aerosol/Gas Fire Suppression',
      quantity: numBlocks,
      unit: 'Sets',
      unitSpec: `${auxLoadKw} kW continuous cooling parasitic capacity`,
    },
  ];

  return {
    requiredUsableEnergyKwh: Math.round(requiredUsableKwh),
    nominalInstalledEnergyKwh: Math.round(nominalInstalledKwh),
    pcsPowerRatingKw: Math.round(P),
    roundTripEfficiencyPct: rtePct,
    auxiliaryHvacLoadKw: auxLoadKw,
    estimatedCycleLife: cycleLife,
    bom,
  };
}

export interface BESSDispatchHourInput {
  hour: number;
  solarGenerationKw: number;
  siteLoadKw: number;
  /** Tariff electricity price per kWh ($/kWh) */
  electricityPricePerKwh: number;
}

export interface BESSDispatchInput {
  hourlyProfiles: BESSDispatchHourInput[];
  nominalEnergyKwh: number;
  pcsPowerKw: number;
  oneWayEfficiency?: number;
  maxDod?: number;
  initialSocPct?: number;
}

export interface BESSDispatchHourResult {
  hour: number;
  socPct: number;
  batteryPowerKw: number; // positive = discharge (supply to site), negative = charge
  gridImportKw: number;
  gridExportKw: number;
}

export interface BESSDispatchResult {
  hourlyResults: BESSDispatchHourResult[];
  totalDischargedKwh: number;
  totalChargedKwh: number;
  roundTripLossesKwh: number;
  equivalentFullCycles: number;
  peakGridDemandKw: number;
  peakDemandReductionKw: number;
}

/**
 * Simulates 24-hour solar + storage dispatch maximizing self-consumption and peak shaving.
 */
export function simulateBESSDispatch(input: BESSDispatchInput): BESSDispatchResult {
  const eta = input.oneWayEfficiency ?? 0.96;
  const dod = input.maxDod ?? 0.90;
  const cap = Math.max(1, input.nominalEnergyKwh);
  const maxP = Math.max(1, input.pcsPowerKw);
  const minSoc = (1 - dod) * 100;
  const maxSoc = 100.0;

  let currentSoc = input.initialSocPct ?? 50.0;
  const hourlyResults: BESSDispatchHourResult[] = [];

  let totalDischarge = 0;
  let totalCharge = 0;
  let peakDemandWithBess = 0;
  let peakDemandNoBess = 0;

  // Determine price thresholds for smart TOU dispatch
  const prices = input.hourlyProfiles.map(p => p.electricityPricePerKwh).filter(p => p > 0);
  const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
  const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
  const isTouTariff = maxPrice > minPrice * 1.1;

  for (const h of input.hourlyProfiles) {
    const netLoad = h.siteLoadKw - h.solarGenerationKw; // > 0 means deficit (need grid/battery), < 0 means excess solar
    if (h.siteLoadKw > peakDemandNoBess) peakDemandNoBess = h.siteLoadKw;

    let batP = 0;
    let gridImp = 0;
    let gridExp = 0;

    if (netLoad > 0) {
      // Deficit: discharge battery if not TOU, or if during TOU peak/shoulder hours (price > minPrice)
      const shouldDischarge = !isTouTariff || h.electricityPricePerKwh > minPrice;
      if (shouldDischarge) {
        const maxDischargeFromSoc = ((currentSoc - minSoc) / 100) * cap * eta;
        const desiredDischarge = Math.min(netLoad, maxP, maxDischargeFromSoc);

        if (desiredDischarge > 0) {
          batP = desiredDischarge;
          const energyFromStorage = desiredDischarge / eta;
          currentSoc -= (energyFromStorage / cap) * 100;
          totalDischarge += desiredDischarge;
        }
      }
      gridImp = Math.max(0, netLoad - batP);
    } else if (netLoad < 0) {
      // Excess solar: try to charge battery
      const excess = Math.abs(netLoad);
      const maxChargeToSoc = ((maxSoc - currentSoc) / 100) * cap / eta;
      const desiredCharge = Math.min(excess, maxP, maxChargeToSoc);

      if (desiredCharge > 0) {
        batP = -desiredCharge; // negative = charging
        const energyToStorage = desiredCharge * eta;
        currentSoc += (energyToStorage / cap) * 100;
        totalCharge += desiredCharge;
      }
      gridExp = Math.max(0, excess - desiredCharge);
    }

    if (gridImp > peakDemandWithBess) peakDemandWithBess = gridImp;

    hourlyResults.push({
      hour: h.hour,
      socPct: Math.round(currentSoc * 10) / 10,
      batteryPowerKw: Math.round(batP * 10) / 10,
      gridImportKw: Math.round(gridImp * 10) / 10,
      gridExportKw: Math.round(gridExp * 10) / 10,
    });
  }

  const cycles = totalDischarge / (cap * dod);
  const losses = totalCharge - totalDischarge;

  return {
    hourlyResults,
    totalDischargedKwh: Math.round(totalDischarge * 10) / 10,
    totalChargedKwh: Math.round(totalCharge * 10) / 10,
    roundTripLossesKwh: Math.max(0, Math.round(losses * 10) / 10),
    equivalentFullCycles: Math.round(cycles * 100) / 100,
    peakGridDemandKw: Math.round(peakDemandWithBess * 10) / 10,
    peakDemandReductionKw: Math.round(Math.max(0, peakDemandNoBess - peakDemandWithBess) * 10) / 10,
  };
}
