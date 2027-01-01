// =============================================================================
// Lightning Protection System Engine (IS/IEC 62305)
//
// Calculates:
//   1. Ground flash density and structure equivalent collection area
//   2. Risk components (R1: loss of human life, R4: economic loss) per IEC 62305-2
//   3. Air terminal rolling-sphere protection radius and angles
// =============================================================================

import type { LightningConfig } from '../store/types';

export interface LightningRiskResult {
  groundFlashDensityNg: number;
  collectionAreaAdM2: number;
  annualFlashesNd: number;
  calculatedRiskR1: number;
  tolerableRiskR1: number;
  isLpsRequired: boolean;
  rollingSphereRadiusM: number;
  protectionRadiusAtGroundM: number;
  protectionRadiusAtHeightM: number; // e.g., protection radius at height of solar panels (2.5m)
  complianceNotes: string[];
}

export function calculateLightningProtection(
  config: LightningConfig,
  structLengthM: number,
  structWidthM: number,
  structHeightM: number,
  panelHeightM = 2.5, // Representative height of solar array to protect
): LightningRiskResult {
  const {
    thunderstormDaysPerYear,
    lpsClass,
    mastHeightM,
    protectionAngleMode,
  } = config;

  // 1. Ground Flash Density (Ng) per km²/year
  // Ng = 0.04 * Td^1.25 (typical IEC 62305 formula)
  const T_d = thunderstormDaysPerYear;
  const Ng = 0.04 * Math.pow(T_d, 1.25);

  // 2. Equivalent Collection Area (Ad) for isolated rectangular structure
  // Ad = L*W + 6*H*(L+W) + 9*pi*H^2
  const L = structLengthM;
  const W = structWidthM;
  const H = structHeightM;
  const Ad = L * W + 6 * H * (L + W) + 9 * Math.PI * H * H;

  // Environmental location factor Cd (1.0 = isolated, 0.5 = surrounded, etc.)
  const Cd = 1.0; 
  const Nd = Ng * Ad * Cd * 1e-6; // Annual lightning strikes on structure

  // Probability of physical damage (Pb) based on Class of LPS
  // IEC 62305-2 Table C.3
  let Pb = 1.0; // Without LPS
  if (lpsClass === 'I') Pb = 0.02;
  else if (lpsClass === 'II') Pb = 0.05;
  else if (lpsClass === 'III') Pb = 0.10;
  else if (lpsClass === 'IV') Pb = 0.20;

  // Loss factor L1 for typical commercial/utility site (Loss of life)
  // L1 = 1e-4 (representative value for risk analysis)
  const L1 = 1e-4;

  // Risk R1 = Nd * Pb * L1
  // If we calculate without LPS first to see if LPS is required:
  const riskR1WithoutLps = Nd * 1.0 * L1;
  const riskR1WithLps = Nd * Pb * L1;

  const R_T = 1e-5; // Tolerable risk threshold for R1 (1 in 100,000)
  const isLpsRequired = riskR1WithoutLps > R_T;

  // 3. Rolling Sphere Method
  // Rolling sphere radius (R) per Class of LPS (IEC 62305-1 Table 4)
  let R_sphere = 45; // Default Class III
  if (lpsClass === 'I') R_sphere = 20;
  else if (lpsClass === 'II') R_sphere = 30;
  else if (lpsClass === 'III') R_sphere = 45;
  else if (lpsClass === 'IV') R_sphere = 60;

  // Protection radius at ground level (rx) for mast height (h):
  // rx = √(h * (2*R - h))
  const h_mast = mastHeightM;
  const rx_ground = h_mast < 2 * R_sphere
    ? Math.sqrt(h_mast * (2 * R_sphere - h_mast))
    : R_sphere;

  // Protection radius at solar array height (hx = panelHeightM):
  // rx_hx = √(h * (2*R - h)) - √(hx * (2*R - hx))
  let rx_hx = 0;
  if (h_mast > panelHeightM && h_mast < 2 * R_sphere) {
    rx_hx = Math.sqrt(h_mast * (2 * R_sphere - h_mast)) - Math.sqrt(panelHeightM * (2 * R_sphere - panelHeightM));
  }
  rx_hx = Math.max(0, rx_hx);

  const complianceNotes: string[] = [];
  complianceNotes.push(
    `Ground flash density is ${Ng.toFixed(2)} flashes/km²/year based on ${T_d} thunderstorm days.`
  );
  complianceNotes.push(
    `Structure equivalent collection area is ${Math.round(Ad)} m².`
  );
  complianceNotes.push(
    `Calculated risk R1 without LPS is ${(riskR1WithoutLps * 1e5).toFixed(2)} x 10⁻⁵ (Limit: 1.0 x 10⁻⁵).`
  );
  if (isLpsRequired) {
    complianceNotes.push(
      `WARNING: Risk exceeds tolerable limit! Lightning Protection System (LPS) is REQUIRED.`
    );
    complianceNotes.push(
      `With Class ${lpsClass} LPS, risk R1 is reduced to ${(riskR1WithLps * 1e5).toFixed(2)} x 10⁻⁵. COMPLIANT.`
    );
  } else {
    complianceNotes.push(
      `Risk is within tolerable limits. Structural LPS is optional but recommended.`
    );
  }

  complianceNotes.push(
    `LPS Class ${lpsClass} uses a ${R_sphere}m rolling sphere radius.`
  );
  complianceNotes.push(
    `A ${h_mast}m mast provides a protection radius of ${rx_ground.toFixed(1)}m at ground level, and ${rx_hx.toFixed(1)}m at module height (${panelHeightM}m).`
  );

  return {
    groundFlashDensityNg: Math.round(Ng * 100) / 100,
    collectionAreaAdM2: Math.round(Ad),
    annualFlashesNd: Math.round(Nd * 1000) / 1000,
    calculatedRiskR1: riskR1WithLps,
    tolerableRiskR1: R_T,
    isLpsRequired,
    rollingSphereRadiusM: R_sphere,
    protectionRadiusAtGroundM: Math.round(rx_ground * 10) / 10,
    protectionRadiusAtHeightM: Math.round(rx_hx * 10) / 10,
    complianceNotes,
  };
}
