/**
 * SLD Calculator - Calculates string configurations and electrical parameters
 * Compliant with IS 732, IEC 62446, CEA 2013 regulations
 */

export interface PanelSpecs {
  wattage: number;
  voc: number;      // Open circuit voltage
  vmpp: number;     // Max power point voltage
  isc: number;      // Short circuit current
  impp: number;     // Max power point current
  tempCoeffVoc: number; // Temperature coefficient (V/°C)
}

export interface InverterSpecs {
  brand?: string;
  model?: string;
  capacityKw: number;
  maxInputVoltage: number;
  minMpptVoltage?: number;
  maxMpptVoltage?: number;
  mpptCount: number;
  maxCurrentPerMppt?: number;
  efficiency?: number;
  phase: 'Single' | 'Three';
}

export interface StringConfiguration {
  panelsPerString: number;
  stringsInParallel: number;
  totalPanels: number;
  stringVoc: number;
  stringVmpp: number;
  stringIsc: number;
  stringImpp: number;
  mpptAssignments: MPPTAssignment[];
  dcCombinerRequired: boolean;
}

export interface MPPTAssignment {
  mpptNumber: number;
  stringsConnected: number;
  totalCurrent: number;
}

export interface CableSpecification {
  location: string;
  currentRating: number;
  cableSize: string;
  type: string;
  voltageDrop: number;
  length?: number;
}

export interface ProtectionDevice {
  type: 'MCB' | 'MCCB' | 'Fuse' | 'SPD' | 'Isolator';
  location: string;
  rating: string;
  standard: string;
  quantity: number;
}

export interface SLDConfiguration {
  systemKw: number;
  panelCount: number;
  panel: PanelSpecs;
  inverter: InverterSpecs;
  stringConfig: StringConfiguration;
  dcCables: CableSpecification[];
  acCables: CableSpecification[];
  protectionDevices: ProtectionDevice[];
  earthingSystem: EarthingSpec;
  technicalNotes: string[];
}

export interface EarthingSpec {
  earthPitCount: number;
  earthingResistance: string;
  earthingConductor: string;
  lightningProtection: boolean;
}

/**
 * Calculate optimal string configuration
 */
export function calculateStringConfiguration(
  panelCount: number,
  panel: PanelSpecs,
  inverter: InverterSpecs,
  ambientTempMin: number = -10, // Minimum temperature (°C) for Voc calculation
  ambientTempMax: number = 45    // Maximum temperature (°C) for Vmpp calculation
): StringConfiguration {
  // Temperature-corrected voltages (per IEC 61215)
  const vocAtMinTemp = panel.voc + (panel.tempCoeffVoc * (ambientTempMin - 25));
  const vmppAtMaxTemp = panel.vmpp + (panel.tempCoeffVoc * (ambientTempMax - 25));

  // Determine MPPT voltage range (typical values if not specified)
  const minMpptV = inverter.minMpptVoltage || inverter.maxInputVoltage * 0.15;
  const maxMpptV = inverter.maxMpptVoltage || inverter.maxInputVoltage * 0.9;
  const maxCurrentPerMppt = inverter.maxCurrentPerMppt || 30; // Default 30A per MPPT

  // Calculate max panels per string (limited by Voc and max input voltage)
  const maxPanelsVoc = Math.floor((inverter.maxInputVoltage * 0.95) / vocAtMinTemp);
  
  // Calculate min panels per string (limited by min MPPT voltage)
  const minPanelsVmpp = Math.ceil(minMpptV / vmppAtMaxTemp);
  
  // Optimal panels per string (target 80-90% of max voltage range at STC)
  const optimalPanelsPerString = Math.floor((maxMpptV * 0.85) / panel.vmpp);
  
  // Final panels per string (must be within constraints)
  let panelsPerString = Math.min(maxPanelsVoc, optimalPanelsPerString);
  panelsPerString = Math.max(panelsPerString, minPanelsVmpp);

  // Calculate number of strings
  const stringsInParallel = Math.ceil(panelCount / panelsPerString);
  
  // Recalculate actual total panels (might be more than requested to complete strings)
  const actualTotalPanels = panelsPerString * stringsInParallel;

  // String electrical parameters
  const stringVoc = panel.voc * panelsPerString;
  const stringVmpp = panel.vmpp * panelsPerString;
  const stringIsc = panel.isc;
  const stringImpp = panel.impp;

  // Distribute strings across MPPTs
  const stringsPerMppt = Math.ceil(stringsInParallel / inverter.mpptCount);
  const mpptAssignments: MPPTAssignment[] = [];
  
  let remainingStrings = stringsInParallel;
  for (let i = 0; i < inverter.mpptCount && remainingStrings > 0; i++) {
    const stringsForThisMppt = Math.min(stringsPerMppt, remainingStrings);
    const totalCurrent = stringImpp * stringsForThisMppt;
    
    mpptAssignments.push({
      mpptNumber: i + 1,
      stringsConnected: stringsForThisMppt,
      totalCurrent: Math.round(totalCurrent * 100) / 100
    });
    
    remainingStrings -= stringsForThisMppt;
  }

  return {
    panelsPerString,
    stringsInParallel,
    totalPanels: actualTotalPanels,
    stringVoc: Math.round(stringVoc * 10) / 10,
    stringVmpp: Math.round(stringVmpp * 10) / 10,
    stringIsc: Math.round(stringIsc * 100) / 100,
    stringImpp: Math.round(stringImpp * 100) / 100,
    mpptAssignments,
    dcCombinerRequired: stringsInParallel > 1
  };
}

/**
 * Calculate DC cable specifications (per IS 694, IEC 60364-7-712)
 */
export function calculateDCCables(stringConfig: StringConfiguration): CableSpecification[] {
  const cables: CableSpecification[] = [];

  // String cables (each string to combiner or inverter)
  const stringCurrent = stringConfig.stringIsc * 1.25; // 125% safety factor
  let stringCableSize = '4 mm²';
  if (stringCurrent > 15) stringCableSize = '6 mm²';
  if (stringCurrent > 22) stringCableSize = '10 mm²';

  cables.push({
    location: 'String Cables (Panel to Combiner/Inverter)',
    currentRating: Math.round(stringCurrent * 10) / 10,
    cableSize: stringCableSize,
    type: 'DC Solar Cable (1.8 kV, UV resistant, EN 50618)',
    voltageDrop: 1.5, // Target max 1.5%
    length: 30 // Typical length
  });

  // Main DC cable (combiner to inverter)
  if (stringConfig.dcCombinerRequired) {
    const totalDcCurrent = stringConfig.stringImpp * stringConfig.stringsInParallel * 1.25;
    let mainDcCableSize = '10 mm²';
    if (totalDcCurrent > 30) mainDcCableSize = '16 mm²';
    if (totalDcCurrent > 45) mainDcCableSize = '25 mm²';
    if (totalDcCurrent > 60) mainDcCableSize = '35 mm²';

    cables.push({
      location: 'Main DC Cable (Combiner to Inverter)',
      currentRating: Math.round(totalDcCurrent * 10) / 10,
      cableSize: mainDcCableSize,
      type: 'DC Solar Cable (1.8 kV, EN 50618)',
      voltageDrop: 1.0,
      length: 15
    });
  }

  return cables;
}

/**
 * Calculate AC cable specifications
 */
export function calculateACCables(
  inverter: InverterSpecs,
  distance: number = 20
): CableSpecification[] {
  const cables: CableSpecification[] = [];

  const acCurrent = inverter.phase === 'Single' 
    ? (inverter.capacityKw * 1000 * 1.25) / 230  // Single phase @ 230V
    : (inverter.capacityKw * 1000 * 1.25) / (400 * Math.sqrt(3)); // Three phase @ 400V

  let acCableSize = '4 mm²';
  if (acCurrent > 15) acCableSize = '6 mm²';
  if (acCurrent > 22) acCableSize = '10 mm²';
  if (acCurrent > 32) acCableSize = '16 mm²';
  if (acCurrent > 45) acCableSize = '25 mm²';

  cables.push({
    location: 'AC Cable (Inverter to ACDB)',
    currentRating: Math.round(acCurrent * 10) / 10,
    cableSize: acCableSize,
    type: `${inverter.phase === 'Three' ? '4-Core' : '3-Core'} Copper (IS 694, 1100V)`,
    voltageDrop: 1.0,
    length: distance
  });

  return cables;
}

/**
 * Calculate protection devices (per CEA 2013, IS 3043)
 */
export function calculateProtectionDevices(
  stringConfig: StringConfiguration,
  inverter: InverterSpecs
): ProtectionDevice[] {
  const devices: ProtectionDevice[] = [];

  // DC String fuses/MCBs (per string)
  const stringFuseRating = Math.ceil(stringConfig.stringIsc * 1.56 * 1.2); // 156% of Isc, rounded up
  devices.push({
    type: 'Fuse',
    location: 'DC String Fuse (per string)',
    rating: `${stringFuseRating}A DC, 1000V gPV (IEC 60269-6)`,
    standard: 'IS/IEC 60269-6',
    quantity: stringConfig.stringsInParallel
  });

  // DC Main MCB/MCCB (after combiner)
  if (stringConfig.dcCombinerRequired) {
    const dcMainCurrent = stringConfig.stringImpp * stringConfig.stringsInParallel * 1.25;
    const dcMainMcbRating = Math.ceil(dcMainCurrent / 10) * 10; // Round to nearest 10A
    
    devices.push({
      type: dcMainMcbRating > 63 ? 'MCCB' : 'MCB',
      location: 'DC Main Circuit Breaker',
      rating: `${dcMainMcbRating}A DC, 1000V, C-curve`,
      standard: 'IEC 60947-2',
      quantity: 1
    });
  }

  // DC Isolator
  devices.push({
    type: 'Isolator',
    location: 'DC Isolator (before Inverter)',
    rating: `${Math.ceil(inverter.capacityKw * 1.5 / 10) * 10}A DC, 1000V`,
    standard: 'IEC 60947-3',
    quantity: 1
  });

  // DC SPD (Surge Protection Device)
  devices.push({
    type: 'SPD',
    location: 'DC Surge Protection Device',
    rating: `Type II, 1000V DC, Iimp 15kA`,
    standard: 'IEC 61643-31',
    quantity: 1
  });

  // AC Protection
  const acCurrent = inverter.phase === 'Single'
    ? (inverter.capacityKw * 1000 * 1.25) / 230
    : (inverter.capacityKw * 1000 * 1.25) / (400 * Math.sqrt(3));
  const acMcbRating = Math.ceil(acCurrent / 5) * 5; // Round to nearest 5A

  devices.push({
    type: 'MCB',
    location: 'AC Circuit Breaker (ACDB)',
    rating: `${acMcbRating}A AC, ${inverter.phase === 'Three' ? '4-pole' : '2-pole'}, C-curve`,
    standard: 'IEC 60898',
    quantity: 1
  });

  // AC SPD
  devices.push({
    type: 'SPD',
    location: 'AC Surge Protection Device',
    rating: `Type II, ${inverter.phase === 'Single' ? '230V' : '400V'} AC, Iimp 15kA`,
    standard: 'IEC 61643-11',
    quantity: 1
  });

  // RCCB (Residual Current Circuit Breaker) for safety
  devices.push({
    type: 'MCB',
    location: 'RCCB (Earth Leakage Protection)',
    rating: `${acMcbRating}A, 300mA, ${inverter.phase === 'Three' ? '4-pole' : '2-pole'}`,
    standard: 'IEC 61008',
    quantity: 1
  });

  return devices;
}

/**
 * Calculate earthing system specifications
 */
export function calculateEarthingSystem(systemKw: number): EarthingSpec {
  return {
    earthPitCount: systemKw > 10 ? 2 : 1,
    earthingResistance: '< 5Ω (as per IS 3043)',
    earthingConductor: systemKw > 10 ? '6 mm² Cu (IS 732)' : '4 mm² Cu (IS 732)',
    lightningProtection: systemKw > 10
  };
}

/**
 * Generate complete SLD configuration
 */
export function generateSLDConfiguration(
  systemKw: number,
  panelCount: number,
  panel: PanelSpecs,
  inverter: InverterSpecs
): SLDConfiguration {
  const stringConfig = calculateStringConfiguration(panelCount, panel, inverter);
  const dcCables = calculateDCCables(stringConfig);
  const acCables = calculateACCables(inverter);
  const protectionDevices = calculateProtectionDevices(stringConfig, inverter);
  const earthingSystem = calculateEarthingSystem(systemKw);

  const technicalNotes = [
    `System designed for ${systemKw.toFixed(1)} kWp DC capacity`,
    `DC:AC ratio = ${(systemKw / inverter.capacityKw).toFixed(2)}:1`,
    `All installations as per CEA (Technical Standards) Regulations 2013`,
    `Cable sizing per IS 694 and IEC 60364-7-712`,
    `Maximum voltage drop: DC = 3%, AC = 1%`,
    `Panel frame and inverter body must be earthed as per IS 3043`,
    `All junction boxes must be IP65 rated (IEC 60529)`,
    `Lightning arrestor ${earthingSystem.lightningProtection ? 'required' : 'recommended'} as per IS 2309`,
    `Minimum clearance: 1m around array for maintenance access`,
    `DC cable identification: Red (+ve), Black (-ve) as per IS 732`
  ];

  return {
    systemKw,
    panelCount: stringConfig.totalPanels,
    panel,
    inverter,
    stringConfig,
    dcCables,
    acCables,
    protectionDevices,
    earthingSystem,
    technicalNotes
  };
}
