// =============================================================================
// Auxiliary Power, UPS Battery, Water Demand & Safety Signage Sizing Engine
// =============================================================================

export interface AuxSizingInput {
  systemKwp: number;
  trackerCount: number;
  autonomyHours?: number; // default 4.0 hr
  batteryVoltage?: number; // default 48 V
  litersPerModule?: number; // default 4.0 L
  cleaningCyclesPerYear?: number; // default 24
  inverterCount: number;
  gridVoltageKv?: number; // default 11 or 33 kV
  structureType: string;
  moduleCount: number;
}

export interface SafetySignageItem {
  tag: string;
  description: string;
  material: string;
  dimensionsMm: string;
  quantity: number;
  standard: string;
}

export interface AuxSizingResult {
  upsContinuousLoadW: number;
  upsBatteryAh: number;
  auxTransformerKva: number;
  waterPerWashL: number;
  waterTankL: number;
  signages: SafetySignageItem[];
}

export function calculateAuxPowerSizing(input: AuxSizingInput): AuxSizingResult {
  const tAutonomy = input.autonomyHours ?? 4.0;
  const vBatt = input.batteryVoltage ?? 48.0;
  const litersPerMod = input.litersPerModule ?? 4.0;
  const vGrid = input.gridVoltageKv ?? 11.0;
  
  // 1. UPS Load Sizing (SCADA Server, Media Converters, Weather Station, Metering)
  // Base SCADA server load = 500W, RTU/switches = 250W, met station = 150W.
  // Add 10W per inverter communication controller.
  const upsContinuousLoadW = 500 + 250 + 150 + input.inverterCount * 10;
  
  // Battery Sizing (Ah): Capacity = (Load * Autonomy) / (Inverter Eff * Volt * DOD)
  // DoD = 80%, Inverter Eff = 90%
  const upsInverterEfficiency = 0.90;
  const dod = 0.80;
  const upsBatteryAh = Math.ceil((upsContinuousLoadW * tAutonomy) / (upsInverterEfficiency * vBatt * dod));

  // 2. Aux Transformer capacity (kVA)
  // Continuous load: UPS Charger (approx 1.5x UPS load), Control Room Lighting & HVAC, CCTV Security.
  // Intermittent peak load: Tracker motors (if tracker, approx 150W running, 600W start per motor),
  // module wash pump (approx 3.7 kW / 5 HP starting).
  const upsChargerLoadW = upsContinuousLoadW * 1.5;
  const hvacLightingCctvW = 3500 + (input.systemKwp > 1000 ? 2000 : 500); // 3.5 kW base + scales
  
  const trackerRunningW = input.structureType === 'sat_single_axis' ? input.trackerCount * 150 : 0;
  const trackerPeakStartW = input.structureType === 'sat_single_axis' ? Math.min(input.trackerCount, 4) * 600 + (input.trackerCount - Math.min(input.trackerCount, 4)) * 150 : 0;
  const pumpW = 3700; // 5 HP wash pump

  const totalContinuousW = upsChargerLoadW + hvacLightingCctvW + trackerRunningW;
  const peakStartW = totalContinuousW - trackerRunningW + trackerPeakStartW + pumpW * 2.5; // Pump DOL starting factor

  // Transformer kVA sizing (continuous + peak starting with safety factor)
  // S = 1.25 * Peak / cos(phi). Let cos(phi) = 0.85
  const pf = 0.85;
  const auxTransformerKva = Math.max(5.0, Math.ceil((1.25 * peakStartW) / 1000 / pf));

  // 3. Module Cleaning Water demand
  const waterPerWashL = input.moduleCount * litersPerMod;
  // Tank capacity sized for 2 full washing cycles to ensure storage margin
  const waterTankL = waterPerWashL * 2;

  // 4. Safety Signage Schedule
  const signages: SafetySignageItem[] = [
    {
      tag: 'SIGN-HV',
      description: `DANGER - HIGH VOLTAGE ${vGrid}kV SUBSTATION`,
      material: 'Enamelled Steel',
      dimensionsMm: '300x200',
      quantity: 4,
      standard: 'IS 2551',
    },
    {
      tag: 'SIGN-LOTO',
      description: 'LOTO STATION - LOCK OUT / TAG OUT REQUIRED BEFORE MAINTENANCE',
      material: 'Rigid PVC',
      dimensionsMm: '400x300',
      quantity: 2,
      standard: 'OSHA 1910.147',
    },
    {
      tag: 'SIGN-EARTH',
      description: 'EARTH CHEMICAL CHAMBER - DO NOT DISCONNECT',
      material: 'Aluminium Plate',
      dimensionsMm: '150x100',
      quantity: 4 + input.inverterCount * 2,
      standard: 'IS 3043',
    },
    {
      tag: 'SIGN-PV-DC',
      description: 'WARNING - SOLAR DC CABLES UNDER VOLTAGE 1000V/1500V',
      material: 'Polycarbonate Reflective',
      dimensionsMm: '250x150',
      quantity: Math.max(10, input.inverterCount * 4),
      standard: 'IEC 62446',
    },
    {
      tag: 'SIGN-CPR',
      description: 'CPR CHART & FIRST AID WORK INSTRUCTIONS',
      material: 'Laminated Board',
      dimensionsMm: '600x450',
      quantity: 2,
      standard: 'IS 2217',
    },
    {
      tag: 'SIGN-GATE',
      description: 'MAIN GATE - SOLAR POWER PLANT, AUTHORISED PERSONS ONLY',
      material: 'Retroreflective Sheet',
      dimensionsMm: '500x400',
      quantity: 2,
      standard: 'IS 9457',
    },
    {
      tag: 'SIGN-FIRE',
      description: 'CO2 / DRY POWDER FIRE EXTINGUISHER MARKER',
      material: 'Photoluminescent PVC',
      dimensionsMm: '150x150',
      quantity: input.inverterCount + 3,
      standard: 'IS 12349',
    },
  ];

  return {
    upsContinuousLoadW,
    upsBatteryAh,
    auxTransformerKva,
    waterPerWashL,
    waterTankL,
    signages,
  };
}
