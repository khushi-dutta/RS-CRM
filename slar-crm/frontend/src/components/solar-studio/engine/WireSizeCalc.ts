// =============================================================================
// Wire Size Calculator (India / IEC Standards)
// =============================================================================

export interface WireSizeInput {
  stringVoltageVoc: number;    // V (Voc × modules per string)
  stringCurrentIsc: number;    // A
  wireLengthM: number;
  cableType: 'copper' | 'aluminium';
  allowableDropPercent?: number; // default 1%
  ambientTempC?: number;         // default 45°C for Indian roof
  cablesInConduit?: number;      // default 2 (positive & negative)
}

export interface WireSizeResult {
  minCrossSectionMm2: number;
  recommendedSizeMm2: number;
  voltageDrop: number;
  voltageDropPercent: number;
  requiredAmpacityA: number;
  deratingFactor: number;
}

const STANDARD_SIZES = [2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120];

// Approximate ampacities for single core solar cables (XLPE 90°C) in free air at 30°C
const AMPACITY_TABLE: Record<number, number> = {
  2.5: 40,
  4: 55,
  6: 70,
  10: 98,
  16: 132,
  25: 176,
  35: 218,
  50: 276,
  70: 347,
  95: 416,
  120: 488,
};

export function calculateWireSize(input: WireSizeInput): WireSizeResult {
  const { 
    stringVoltageVoc, 
    stringCurrentIsc, 
    wireLengthM, 
    cableType, 
    allowableDropPercent = 1,
    ambientTempC = 45,
    cablesInConduit = 2
  } = input;

  // 1. Resistivity at 70°C operating temperature (Ω·mm²/m)
  // Copper at 20C = 0.0175 -> at 70C ≈ 0.021
  // Aluminium at 20C = 0.028 -> at 70C ≈ 0.033
  const rho = cableType === 'copper' ? 0.021 : 0.033;

  // 2. Continuous Current Safety Factor (NEC/IEC)
  const designCurrent = stringCurrentIsc * 1.25;

  // 3. Derating Factors
  // Temperature derating for XLPE 90C cable (approximate): 
  // 30C = 1.0, 40C = 0.91, 45C = 0.87, 50C = 0.82
  let tempDerating = 1.0;
  if (ambientTempC >= 50) tempDerating = 0.82;
  else if (ambientTempC >= 45) tempDerating = 0.87;
  else if (ambientTempC >= 40) tempDerating = 0.91;
  else if (ambientTempC > 30) tempDerating = 0.96;

  // Grouping derating (approximate for cables in conduit)
  let groupingDerating = 1.0;
  if (cablesInConduit > 6) groupingDerating = 0.55;
  else if (cablesInConduit > 4) groupingDerating = 0.65;
  else if (cablesInConduit > 2) groupingDerating = 0.70;
  else groupingDerating = 0.80; // 2 cables in conduit

  const totalDerating = tempDerating * groupingDerating;
  const requiredAmpacity = designCurrent / totalDerating;

  // 4. Voltage Drop Limit (V)
  const deltaV = (allowableDropPercent / 100) * stringVoltageVoc;

  // 5. Minimum cross-section area for voltage drop: A = (ρ × L × I) / ΔV
  // L = 2 × wireLengthM for round trip. Use Isc or designCurrent? Usually use Isc or Impp for VD.
  const minAreaForVD = (rho * 2 * wireLengthM * stringCurrentIsc) / deltaV;

  // 6. Find recommended size that satisfies BOTH Voltage Drop and Ampacity
  let recommended = STANDARD_SIZES[STANDARD_SIZES.length - 1]; // default to max
  for (const size of STANDARD_SIZES) {
    const cableAmpacity = AMPACITY_TABLE[size] || 0;
    // For Aluminium, ampacity is roughly 78% of copper
    const adjustedAmpacity = cableType === 'aluminium' ? cableAmpacity * 0.78 : cableAmpacity;
    
    if (size >= minAreaForVD && adjustedAmpacity >= requiredAmpacity) {
      recommended = size;
      break;
    }
  }

  // 7. Actual voltage drop with recommended size
  const actualDrop = (rho * 2 * wireLengthM * stringCurrentIsc) / recommended;
  const actualDropPercent = (actualDrop / stringVoltageVoc) * 100;

  return {
    minCrossSectionMm2: Math.round(minAreaForVD * 100) / 100,
    recommendedSizeMm2: recommended,
    voltageDrop: Math.round(actualDrop * 100) / 100,
    voltageDropPercent: Math.round(actualDropPercent * 100) / 100,
    requiredAmpacityA: Math.round(requiredAmpacity * 100) / 100,
    deratingFactor: Math.round(totalDerating * 100) / 100,
  };
}
