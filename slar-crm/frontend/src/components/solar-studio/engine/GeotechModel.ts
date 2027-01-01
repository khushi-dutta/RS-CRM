// =============================================================================
// Preliminary geotechnical foundation model.
// Axial piles use alpha (cohesive) / beta (granular) shaft resistance plus
// end bearing. Pads use Terzaghi bearing factors and elastic settlement.
// Lateral pile resistance is a conservative Broms-style screening check.
// =============================================================================

import type { FoundationType, GeotechnicalSummary, SoilLayer, SoilProfile } from '../store/types';

const WATER_UNIT_WEIGHT = 9.81;

export const DEFAULT_SOIL_PROFILE: SoilProfile = {
  waterTableDepthM: 10,
  factorOfSafety: 2.5,
  layers: [{
    id: 'layer-1', type: 'sand', thicknessM: 5,
    unitWeightKNm3: 18, sptN: 15, cohesionKPa: 0, frictionAngleDeg: 30,
  }],
};

export interface PileCapacityResult {
  depthM: number;
  ultimateShaftKN: number;
  ultimateTipKN: number;
  allowableCompressionKN: number;
  allowableUpliftKN: number;
  allowableLateralKN: number;
  method: string;
}

function round(v: number, d = 2): number {
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

function safeProfile(profile?: SoilProfile): SoilProfile {
  if (!profile?.layers?.length) return DEFAULT_SOIL_PROFILE;
  return {
    ...profile,
    factorOfSafety: Math.max(1.5, profile.factorOfSafety ?? 2.5),
    waterTableDepthM: Math.max(0, profile.waterTableDepthM ?? 100),
    layers: profile.layers.map((l, i) => ({
      ...l,
      id: l.id || `layer-${i + 1}`,
      thicknessM: Math.max(0.1, l.thicknessM),
      unitWeightKNm3: Math.max(10, l.unitWeightKNm3),
    })),
  };
}

function soilAt(profile: SoilProfile, depthM: number): SoilLayer {
  let z = 0;
  for (const layer of profile.layers) {
    z += layer.thicknessM;
    if (depthM <= z + 1e-9) return layer;
  }
  return profile.layers[profile.layers.length - 1];
}

/** Effective vertical overburden stress at depth, accounting for water table. */
export function effectiveStressKPa(profileInput: SoilProfile, depthM: number): number {
  const profile = safeProfile(profileInput);
  let stress = 0;
  let top = 0;
  let remaining = Math.max(0, depthM);
  for (let i = 0; remaining > 1e-9; i++) {
    const layer = profile.layers[Math.min(i, profile.layers.length - 1)];
    const dz = Math.min(remaining, layer.thicknessM);
    const wt = profile.waterTableDepthM ?? 100;
    const dryDz = Math.max(0, Math.min(top + dz, wt) - top);
    const wetDz = dz - dryDz;
    stress += dryDz * layer.unitWeightKNm3;
    stress += wetDz * Math.max(1, layer.unitWeightKNm3 - WATER_UNIT_WEIGHT);
    top += dz;
    remaining -= dz;
  }
  return stress;
}

function inferredCu(layer: SoilLayer): number {
  return Math.max(5, layer.cohesionKPa ?? 5 * Math.max(1, layer.sptN ?? 4));
}

function inferredPhi(layer: SoilLayer): number {
  return Math.min(42, Math.max(20, layer.frictionAngleDeg ?? (27 + 0.3 * Math.max(0, layer.sptN ?? 10))));
}

function bearingFactors(phiDeg: number): { Nc: number; Nq: number; Ngamma: number } {
  const phi = Math.min(44, Math.max(0, phiDeg)) * Math.PI / 180;
  if (phi < 1e-6) return { Nc: 5.7, Nq: 1, Ngamma: 0 };
  const Nq = Math.exp(Math.PI * Math.tan(phi)) * Math.tan(Math.PI / 4 + phi / 2) ** 2;
  const Nc = (Nq - 1) / Math.tan(phi);
  const Ngamma = 2 * (Nq + 1) * Math.tan(phi);
  return { Nc, Nq, Ngamma };
}

/** Axial and lateral capacity of a circular pile/anchor shaft. */
export function calculatePileCapacity(
  profileInput: SoilProfile,
  diameterM: number,
  depthM: number,
  kind: 'pile' | 'screw_pile' = 'pile',
): PileCapacityResult {
  const profile = safeProfile(profileInput);
  const d = Math.max(0.08, diameterM);
  const L = Math.max(0.1, depthM);
  const perimeter = Math.PI * d;
  const area = Math.PI * d ** 2 / 4;
  const step = 0.1;
  let shaftKN = 0;
  for (let z = step / 2; z < L; z += step) {
    const dz = Math.min(step, L - (z - step / 2));
    const layer = soilAt(profile, z);
    if (layer.type === 'clay' || layer.type === 'silt' || layer.type === 'fill') {
      const cu = inferredCu(layer);
      const alpha = cu <= 25 ? 1 : cu >= 100 ? 0.5 : 1 - (cu - 25) / 150;
      shaftKN += alpha * cu * perimeter * dz;
    } else if (layer.type === 'rock') {
      shaftKN += Math.max(250, 10 * inferredCu(layer)) * perimeter * dz;
    } else {
      const phi = inferredPhi(layer) * Math.PI / 180;
      const beta = Math.min(0.8, Math.max(0.2, 0.7 * Math.tan(0.75 * phi)));
      shaftKN += beta * effectiveStressKPa(profile, z) * perimeter * dz;
    }
  }

  const tipLayer = soilAt(profile, L);
  let tipStressKPa: number;
  if (tipLayer.type === 'clay' || tipLayer.type === 'silt' || tipLayer.type === 'fill') {
    tipStressKPa = 9 * inferredCu(tipLayer);
  } else if (tipLayer.type === 'rock') {
    tipStressKPa = Math.max(1000, 20 * inferredCu(tipLayer));
  } else {
    const { Nq } = bearingFactors(inferredPhi(tipLayer));
    tipStressKPa = Math.min(10000, Nq * effectiveStressKPa(profile, L));
  }
  let tipKN = tipStressKPa * area;
  if (kind === 'screw_pile') {
    // Approximate helix area as 2.5D; final capacity must use OEM helix geometry.
    const helixArea = Math.PI * (2.5 * d) ** 2 / 4;
    tipKN = tipStressKPa * helixArea;
  }

  const fs = profile.factorOfSafety ?? 2.5;
  const layerMid = soilAt(profile, L / 2);
  let lateralUltimateKN: number;
  if (layerMid.type === 'clay' || layerMid.type === 'silt' || layerMid.type === 'fill') {
    lateralUltimateKN = 3 * inferredCu(layerMid) * d * L;
  } else {
    const phi = inferredPhi(layerMid) * Math.PI / 180;
    const kp = Math.tan(Math.PI / 4 + phi / 2) ** 2;
    const gammaEff = Math.max(8, layerMid.unitWeightKNm3 - ((profile.waterTableDepthM ?? 100) < L / 2 ? WATER_UNIT_WEIGHT : 0));
    lateralUltimateKN = 0.5 * 3 * kp * gammaEff * d * L ** 2;
  }
  return {
    depthM: round(L),
    ultimateShaftKN: round(shaftKN),
    ultimateTipKN: round(tipKN),
    allowableCompressionKN: round((shaftKN + tipKN) / fs),
    allowableUpliftKN: round((shaftKN + (kind === 'screw_pile' ? tipKN : 0)) / fs),
    allowableLateralKN: round(lateralUltimateKN / fs),
    method: kind === 'screw_pile' ? 'alpha/beta shaft + equivalent helix bearing; Broms lateral screening' : 'alpha/beta shaft + end bearing; Broms lateral screening',
  };
}

export interface PadCapacityResult {
  allowableBearingKPa: number;
  appliedBearingKPa: number;
  settlementMm: number;
  allowableUpliftKN: number;
}

/** Shallow square pad capacity and immediate settlement screening. */
export function calculatePadCapacity(
  profileInput: SoilProfile,
  widthM: number,
  depthM: number,
  compressionKN: number,
): PadCapacityResult {
  const profile = safeProfile(profileInput);
  const B = Math.max(0.25, widthM);
  const D = Math.max(0, depthM);
  const layer = soilAt(profile, Math.max(0.1, D + B / 2));
  const c = layer.type === 'clay' || layer.type === 'silt' ? inferredCu(layer) : Math.max(0, layer.cohesionKPa ?? 0);
  const phi = layer.type === 'clay' ? 0 : inferredPhi(layer);
  const { Nc, Nq, Ngamma } = bearingFactors(phi);
  const q = effectiveStressKPa(profile, D);
  const gamma = Math.max(8, layer.unitWeightKNm3 - ((profile.waterTableDepthM ?? 100) <= D + B ? WATER_UNIT_WEIGHT : 0));
  // Terzaghi square footing shape terms.
  const qult = 1.3 * c * Nc + q * Nq + 0.4 * gamma * B * Ngamma;
  const allowable = qult / Math.max(2.5, profile.factorOfSafety ?? 3);
  const applied = Math.max(0, compressionKN) / (B ** 2);
  const n = Math.max(2, layer.sptN ?? 10);
  const modulusKPa = layer.type === 'clay' ? 500 * n : 2500 * n;
  const nu = layer.type === 'clay' ? 0.45 : 0.3;
  const settlementMm = applied * B * (1 - nu ** 2) / modulusKPa * 1000;
  const concreteWeightKN = B ** 2 * Math.max(D, 0.2) * 24;
  return {
    allowableBearingKPa: round(allowable), appliedBearingKPa: round(applied),
    settlementMm: round(settlementMm), allowableUpliftKN: round(concreteWeightKN / 1.1),
  };
}

/** Find the minimum pile depth satisfying uplift and lateral demand. */
export function requiredPileDepthM(
  profile: SoilProfile,
  kind: 'pile' | 'screw_pile',
  diameterM: number,
  upliftKN: number,
  lateralKN = 0,
  minimumM = 0.5,
  maximumM = 8,
): number {
  for (let depth = Math.max(0.5, minimumM); depth <= maximumM + 1e-9; depth += 0.25) {
    const cap = calculatePileCapacity(profile, diameterM, depth, kind);
    if (cap.allowableUpliftKN >= upliftKN && cap.allowableLateralKN >= lateralKN) return round(depth);
  }
  return maximumM;
}

export interface GeotechnicalDesignInput {
  profile: SoilProfile;
  foundationType: FoundationType;
  widthM: number;
  depthM: number;
  compressionKN: number;
  upliftKN: number;
  lateralKN: number;
  settlementLimitMm?: number;
}

export function evaluateFoundation(input: GeotechnicalDesignInput): GeotechnicalSummary {
  const notes: string[] = [];
  if (input.foundationType === 'pile' || input.foundationType === 'screw_pile') {
    const cap = calculatePileCapacity(input.profile, input.widthM, input.depthM, input.foundationType);
    const ratios = {
      compression: input.compressionKN / Math.max(cap.allowableCompressionKN, 0.001),
      uplift: input.upliftKN / Math.max(cap.allowableUpliftKN, 0.001),
      lateral: input.lateralKN / Math.max(cap.allowableLateralKN, 0.001),
    };
    const governing = (Object.entries(ratios).sort((a, b) => b[1] - a[1])[0][0]) as 'compression' | 'uplift' | 'lateral';
    notes.push('Pile capacities are preliminary; confirm layer parameters and lateral deflection with a site investigation and project-specific p-y analysis.');
    if (input.foundationType === 'screw_pile') notes.push('Equivalent helix diameter is assumed as 2.5x shaft diameter pending manufacturer geometry.');
    return {
      foundationType: input.foundationType, designDepthM: input.depthM,
      allowableCompressionKN: cap.allowableCompressionKN,
      allowableUpliftKN: cap.allowableUpliftKN,
      allowableLateralKN: cap.allowableLateralKN,
      governing, status: Math.max(...Object.values(ratios)) <= 1 ? 'PASS' : 'FAIL',
      method: cap.method, notes,
    };
  }

  const pad = calculatePadCapacity(input.profile, input.widthM, input.depthM, input.compressionKN);
  const bearingRatio = pad.appliedBearingKPa / Math.max(pad.allowableBearingKPa, 0.001);
  const upliftRatio = input.upliftKN / Math.max(pad.allowableUpliftKN, 0.001);
  const settlementRatio = pad.settlementMm / (input.settlementLimitMm ?? 25);
  const max = Math.max(bearingRatio, upliftRatio, settlementRatio);
  const governing: GeotechnicalSummary['governing'] = max === settlementRatio ? 'settlement' : max === upliftRatio ? 'uplift' : 'bearing';
  notes.push('Pad bearing uses Terzaghi square-footing factors; immediate settlement uses an SPT-correlated elastic modulus.');
  return {
    foundationType: input.foundationType, designDepthM: input.depthM,
    allowableCompressionKN: round(pad.allowableBearingKPa * input.widthM ** 2),
    allowableUpliftKN: pad.allowableUpliftKN, allowableLateralKN: 0,
    bearingPressureKPa: pad.appliedBearingKPa, allowableBearingKPa: pad.allowableBearingKPa,
    settlementMm: pad.settlementMm, governing, status: max <= 1 ? 'PASS' : 'FAIL',
    method: 'Terzaghi bearing capacity + elastic immediate settlement', notes,
  };
}
