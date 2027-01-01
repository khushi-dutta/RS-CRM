/**
 * SLD Calculator - Usage Examples
 * 
 * This file demonstrates how to use the SLD calculator for various
 * solar system configurations
 */

import {
  generateSLDConfiguration,
  calculateStringConfiguration,
  calculateDCCables,
  calculateACCables,
  calculateProtectionDevices,
  type PanelSpecs,
  type InverterSpecs
} from './sld-calculator';

// ============================================================================
// EXAMPLE 1: Residential 5kW System (Waaree 540W + Growatt 5kW)
// ============================================================================

export const example_5kw_residential = () => {
  const panel: PanelSpecs = {
    wattage: 540,
    voc: 49.9,
    vmpp: 42.0,
    isc: 13.7,
    impp: 12.9,
    tempCoeffVoc: -0.0028
  };

  const inverter: InverterSpecs = {
    capacityKw: 5,
    maxInputVoltage: 600,
    minMpptVoltage: 90,
    maxMpptVoltage: 550,
    mpptCount: 2,
    maxCurrentPerMppt: 22,
    phase: 'Single'
  };

  const systemKw = 5.4;
  const panelCount = 10; // 10 × 540W = 5.4kW

  const config = generateSLDConfiguration(systemKw, panelCount, panel, inverter);

  console.log('=== 5kW Residential System ===');
  console.log(`Panels per String: ${config.stringConfig.panelsPerString}`);
  console.log(`Strings in Parallel: ${config.stringConfig.stringsInParallel}`);
  console.log(`String Voc: ${config.stringConfig.stringVoc}V`);
  console.log(`String Vmpp: ${config.stringConfig.stringVmpp}V`);
  console.log(`DC:AC Ratio: ${(systemKw / inverter.capacityKw).toFixed(2)}`);
  
  return config;
};

// ============================================================================
// EXAMPLE 2: Commercial 50kW System (LONGi 580W + Huawei 50kW)
// ============================================================================

export const example_50kw_commercial = () => {
  const panel: PanelSpecs = {
    wattage: 580,
    voc: 45.7,
    vmpp: 38.8,
    isc: 16.43,
    impp: 14.95,
    tempCoeffVoc: -0.0025
  };

  const inverter: InverterSpecs = {
    capacityKw: 50,
    maxInputVoltage: 1100,
    minMpptVoltage: 200,
    maxMpptVoltage: 1000,
    mpptCount: 4,
    maxCurrentPerMppt: 40,
    phase: 'Three'
  };

  const systemKw = 52.2;
  const panelCount = 90; // 90 × 580W = 52.2kW

  const config = generateSLDConfiguration(systemKw, panelCount, panel, inverter);

  console.log('=== 50kW Commercial System ===');
  console.log(`Panels per String: ${config.stringConfig.panelsPerString}`);
  console.log(`Strings in Parallel: ${config.stringConfig.stringsInParallel}`);
  console.log(`MPPT Assignments:`, config.stringConfig.mpptAssignments);
  console.log(`DC Combiner Required: ${config.stringConfig.dcCombinerRequired}`);
  
  return config;
};

// ============================================================================
// EXAMPLE 3: Cold Climate System (requires temperature consideration)
// ============================================================================

export const example_cold_climate = () => {
  const panel: PanelSpecs = {
    wattage: 440,
    voc: 49.5,
    vmpp: 41.5,
    isc: 10.8,
    impp: 10.3,
    tempCoeffVoc: -0.0028
  };

  const inverter: InverterSpecs = {
    capacityKw: 10,
    maxInputVoltage: 1000,
    mpptCount: 3,
    phase: 'Three'
  };

  const panelCount = 24; // 24 × 440W = 10.56kW
  
  // For cold climates (e.g., Kashmir, Ladakh), use lower minimum temperature
  const stringConfig = calculateStringConfiguration(
    panelCount,
    panel,
    inverter,
    -20, // Min temp -20°C (Voc increases in cold)
    40   // Max temp 40°C (Vmpp decreases in heat)
  );

  // At -20°C, Voc increases:
  // Voc_cold = 49.5 + (-0.0028 × (-20 - 25)) = 49.5 + 0.126 = 49.626V
  // With more panels in series, total string Voc must stay below 1000V

  console.log('=== Cold Climate System ===');
  console.log(`Temperature range: -20°C to 40°C`);
  console.log(`Panels per String: ${stringConfig.panelsPerString}`);
  console.log(`Max String Voc (at -20°C): ${stringConfig.stringVoc}V`);
  console.log(`Note: Reduced panels per string for voltage safety`);
  
  return stringConfig;
};

// ============================================================================
// EXAMPLE 4: Custom Configuration with Manual Verification
// ============================================================================

export const example_custom_verification = () => {
  const panel: PanelSpecs = {
    wattage: 545,
    voc: 50.1,
    vmpp: 42.5,
    isc: 13.8,
    impp: 13.0,
    tempCoeffVoc: -0.0028
  };

  const inverter: InverterSpecs = {
    capacityKw: 10,
    maxInputVoltage: 1000,
    minMpptVoltage: 150,
    maxMpptVoltage: 900,
    mpptCount: 4,
    maxCurrentPerMppt: 30,
    phase: 'Three'
  };

  const panelCount = 20; // 20 × 545W = 10.9kW

  const stringConfig = calculateStringConfiguration(panelCount, panel, inverter);

  console.log('=== Custom System - Manual Verification ===');
  
  // Verification checks
  const checks = {
    vocCheck: stringConfig.stringVoc < inverter.maxInputVoltage * 0.95,
    vmppRangeCheck: stringConfig.stringVmpp >= (inverter.minMpptVoltage || 0) &&
                     stringConfig.stringVmpp <= (inverter.maxMpptVoltage || 1000),
    currentCheck: stringConfig.mpptAssignments.every(m => 
      m.totalCurrent <= (inverter.maxCurrentPerMppt || 30)
    )
  };

  console.log('Voc Safety Check:', checks.vocCheck ? '✓ PASS' : '✗ FAIL');
  console.log('MPPT Range Check:', checks.vmppRangeCheck ? '✓ PASS' : '✗ FAIL');
  console.log('Current Capacity Check:', checks.currentCheck ? '✓ PASS' : '✗ FAIL');

  if (Object.values(checks).every(v => v)) {
    console.log('✓ Configuration is SAFE and OPTIMAL');
  } else {
    console.log('⚠ Configuration needs adjustment');
  }

  return { stringConfig, checks };
};

// ============================================================================
// EXAMPLE 5: Protection Device Sizing
// ============================================================================

export const example_protection_sizing = () => {
  const panel: PanelSpecs = {
    wattage: 580,
    voc: 51.5,
    vmpp: 43.2,
    isc: 14.2,
    impp: 13.4,
    tempCoeffVoc: -0.0028
  };

  const inverter: InverterSpecs = {
    capacityKw: 20,
    maxInputVoltage: 1100,
    mpptCount: 4,
    phase: 'Three'
  };

  const panelCount = 36;
  const stringConfig = calculateStringConfiguration(panelCount, panel, inverter);
  const protectionDevices = calculateProtectionDevices(stringConfig, inverter);

  console.log('=== Protection Device Sizing ===');
  protectionDevices.forEach(device => {
    console.log(`${device.type} - ${device.location}`);
    console.log(`  Rating: ${device.rating}`);
    console.log(`  Quantity: ${device.quantity}`);
    console.log(`  Standard: ${device.standard}`);
    console.log('');
  });

  return protectionDevices;
};

// ============================================================================
// EXAMPLE 6: Cable Sizing for Long Distance
// ============================================================================

export const example_cable_sizing = () => {
  const stringConfig = {
    panelsPerString: 20,
    stringsInParallel: 3,
    totalPanels: 60,
    stringVoc: 1000,
    stringVmpp: 840,
    stringIsc: 14.2,
    stringImpp: 13.4,
    mpptAssignments: [{ mpptNumber: 1, stringsConnected: 3, totalCurrent: 40.2 }],
    dcCombinerRequired: true,
    stringVocColdV: 1000,
    valid: true,
    warnings: [],
  };

  const inverter: InverterSpecs = {
    capacityKw: 20,
    maxInputVoltage: 1100,
    mpptCount: 2,
    phase: 'Three'
  };

  console.log('=== Cable Sizing Example ===');
  
  // DC Cables
  const dcCables = calculateDCCables(stringConfig);
  console.log('DC Cables:');
  dcCables.forEach(cable => {
    console.log(`  ${cable.location}: ${cable.cableSize}, ${cable.currentRating}A`);
    console.log(`  Type: ${cable.type}`);
    console.log(`  Max Voltage Drop: ${cable.voltageDrop}%`);
  });

  // AC Cables (with longer distance)
  const acCables = calculateACCables(inverter, 50); // 50m distance
  console.log('\nAC Cables (50m run):');
  acCables.forEach(cable => {
    console.log(`  ${cable.location}: ${cable.cableSize}, ${cable.currentRating}A`);
  });

  return { dcCables, acCables };
};

// ============================================================================
// Run all examples (for testing)
// ============================================================================

export const runAllExamples = () => {
  console.log('\n'.repeat(2));
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║         SLD CALCULATOR - USAGE EXAMPLES                    ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log('\n');

  example_5kw_residential();
  console.log('\n' + '─'.repeat(60) + '\n');
  
  example_50kw_commercial();
  console.log('\n' + '─'.repeat(60) + '\n');
  
  example_cold_climate();
  console.log('\n' + '─'.repeat(60) + '\n');
  
  example_custom_verification();
  console.log('\n' + '─'.repeat(60) + '\n');
  
  example_protection_sizing();
  console.log('\n' + '─'.repeat(60) + '\n');
  
  example_cable_sizing();
  console.log('\n');
};

// Uncomment to run examples:
// runAllExamples();
