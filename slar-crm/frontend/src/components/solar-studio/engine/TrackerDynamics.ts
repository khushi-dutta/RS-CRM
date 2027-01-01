// =============================================================================
// Single-axis tracker dynamics and fatigue screening.
//
// Natural frequencies are extracted from finite-element stiffness and lumped
// mass matrices using a symmetric generalized eigenvalue solution. The checks
// are screening-level: project-specific wind-tunnel coefficients and OEM
// bearing/drive S-N data remain required for final tracker certification.
// =============================================================================

import type { TrackerDynamicsSummary, TrackerWindCaseSummary } from '../store/types';

const RHO_AIR = 1.225;
const STEEL_DENSITY = 7850;

function zeros(n: number): number[][] {
  return Array.from({ length: n }, () => new Array(n).fill(0));
}

function round(v: number, d = 3): number {
  const p = 10 ** d;
  return Math.round(v * p) / p;
}

/** Jacobi eigenvalues for a small real symmetric matrix. */
export function symmetricEigenvalues(input: number[][]): number[] {
  const n = input.length;
  const a = input.map(row => [...row]);
  for (let sweep = 0; sweep < Math.max(20, n * n * 8); sweep++) {
    let p = 0, q = 0, max = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (Math.abs(a[i][j]) > max) { max = Math.abs(a[i][j]); p = i; q = j; }
    }
    if (max < 1e-9) break;
    const angle = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(angle), s = Math.sin(angle);
    const app = c * c * a[p][p] - 2 * s * c * a[p][q] + s * s * a[q][q];
    const aqq = s * s * a[p][p] + 2 * s * c * a[p][q] + c * c * a[q][q];
    for (let k = 0; k < n; k++) {
      if (k === p || k === q) continue;
      const akp = a[k][p], akq = a[k][q];
      a[k][p] = a[p][k] = c * akp - s * akq;
      a[k][q] = a[q][k] = s * akp + c * akq;
    }
    a[p][p] = app; a[q][q] = aqq; a[p][q] = a[q][p] = 0;
  }
  return a.map((row, i) => row[i]).sort((x, y) => x - y);
}

/** Solve K phi = omega² M phi for diagonal positive M. */
export function generalizedFrequenciesHz(K: number[][], massDiagonal: number[]): number[] {
  if (!K.length || K.length !== massDiagonal.length || massDiagonal.some(m => m <= 0)) return [];
  const normalized = K.map((row, i) => row.map((v, j) => v / Math.sqrt(massDiagonal[i] * massDiagonal[j])));
  return symmetricEigenvalues(normalized)
    .filter(lambda => lambda > 1e-8 && Number.isFinite(lambda))
    .map(lambda => Math.sqrt(lambda) / (2 * Math.PI));
}

function addSubmatrix(K: number[][], indices: number[], local: number[][]): void {
  for (let i = 0; i < indices.length; i++) for (let j = 0; j < indices.length; j++) {
    K[indices[i]][indices[j]] += local[i][j];
  }
}

type Stiffness = 'tubeYoungsModulusPa' | 'tubeShearModulusPa' | 'columnYoungsModulusPa' | 'columnSecondMomentM4' | 'bearingRotationalStiffnessNmRad';
type ResolvedInput = TrackerDynamicsInput & Required<Pick<TrackerDynamicsInput, Stiffness>>;

function trackerModalFrequencies(input: ResolvedInput): { bendingHz: number; torsionalHz: number } {
  const span = Math.max(0.5, input.supportSpacingM);
  const length = Math.max(span, input.axisLengthM);
  const segments = Math.max(1, Math.ceil(length / span));
  const L = length / segments;
  const n = segments + 1;
  const d = Math.max(0.05, input.tubeDiameterM);
  const t = Math.min(d * 0.45, Math.max(0.0015, input.tubeThicknessM));
  const di = d - 2 * t;
  const area = Math.PI * (d * d - di * di) / 4;
  const I = Math.PI * (d ** 4 - di ** 4) / 64;
  const J = 2 * I;
  const panelMassPerM = input.moduleMassKgM2 * input.chordM;
  const tubeMassPerM = area * STEEL_DENSITY;
  const translationalMassPerM = panelMassPerM + tubeMassPerM;
  const polarMassPerM = panelMassPerM * input.chordM ** 2 / 12 + tubeMassPerM * d ** 2 / 8;

  // Lateral bending: Euler-Bernoulli tube DOFs [y, theta] at each support,
  // with post lateral stiffness springs at translations.
  const Kb = zeros(2 * n);
  const Mb = new Array(2 * n).fill(0);
  const kcol = 3 * input.columnYoungsModulusPa * input.columnSecondMomentM4 / Math.max(input.columnHeightM, 0.2) ** 3;
  for (let node = 0; node < n; node++) {
    Kb[2 * node][2 * node] += kcol;
    const tributary = (node === 0 || node === n - 1) ? L / 2 : L;
    Mb[2 * node] = translationalMassPerM * tributary;
    Mb[2 * node + 1] = Math.max(0.01, translationalMassPerM * tributary * L ** 2 / 12);
  }
  const EI = input.tubeYoungsModulusPa * I;
  const beam = [
    [12, 6 * L, -12, 6 * L],
    [6 * L, 4 * L ** 2, -6 * L, 2 * L ** 2],
    [-12, -6 * L, 12, -6 * L],
    [6 * L, 2 * L ** 2, -6 * L, 4 * L ** 2],
  ].map(row => row.map(v => v * EI / L ** 3));
  for (let e = 0; e < segments; e++) addSubmatrix(Kb, [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3], beam);
  const bendingHz = generalizedFrequenciesHz(Kb, Mb)[0] ?? 0;

  // Torsion chain, restrained by the drive at node zero and finite bearing
  // rotational stiffness at the remaining supports.
  const KtFull = zeros(n);
  const MtFull = new Array(n).fill(0);
  const kt = input.tubeShearModulusPa * J / L;
  for (let e = 0; e < segments; e++) {
    KtFull[e][e] += kt; KtFull[e][e + 1] -= kt;
    KtFull[e + 1][e] -= kt; KtFull[e + 1][e + 1] += kt;
  }
  for (let node = 0; node < n; node++) {
    const tributary = (node === 0 || node === n - 1) ? L / 2 : L;
    MtFull[node] = Math.max(0.01, polarMassPerM * tributary);
    if (node > 0) KtFull[node][node] += input.bearingRotationalStiffnessNmRad;
  }
  const Kt = KtFull.slice(1).map(row => row.slice(1));
  const torsionalHz = generalizedFrequenciesHz(Kt, MtFull.slice(1))[0] ?? 0;
  return { bendingHz, torsionalHz };
}

export interface TrackerDynamicsInput {
  axisLengthM: number;
  chordM: number;
  supportSpacingM: number;
  columnHeightM: number;
  moduleMassKgM2: number;
  tubeDiameterM: number;
  tubeThicknessM: number;
  designWindSpeedMs: number;
  designPressurePa: number;
  currentAngleDeg?: number;
  stowAngleDeg?: number;
  dampingRatio?: number;
  designLifeYears?: number;
  fatigueCyclesPerDay?: number;
  bearingRatedTorqueKNm?: number;
  driveRatedTorqueKNm?: number;
  tubeYoungsModulusPa?: number;
  tubeShearModulusPa?: number;
  columnYoungsModulusPa?: number;
  columnSecondMomentM4?: number;
  bearingRotationalStiffnessNmRad?: number;
}

function windCoefficient(angleDeg: number): number {
  const a = Math.abs(angleDeg) * Math.PI / 180;
  return 0.35 + 1.45 * Math.abs(Math.sin(a)) + 0.25 * Math.abs(Math.sin(2 * a));
}

export function analyzeTrackerDynamics(raw: TrackerDynamicsInput): TrackerDynamicsSummary {
  const input: ResolvedInput = {
    ...raw,
    tubeYoungsModulusPa: raw.tubeYoungsModulusPa ?? 200e9,
    tubeShearModulusPa: raw.tubeShearModulusPa ?? 77e9,
    columnYoungsModulusPa: raw.columnYoungsModulusPa ?? 200e9,
    columnSecondMomentM4: raw.columnSecondMomentM4 ?? 7e-6,
    bearingRotationalStiffnessNmRad: raw.bearingRotationalStiffnessNmRad ?? 2e4,
  };
  const modal = trackerModalFrequencies(input);
  const damping = Math.max(0.005, input.dampingRatio ?? 0.02);
  const stowAngle = input.stowAngleDeg ?? 0;
  const current = input.currentAngleDeg ?? 0;
  const angles = Array.from(new Set([current, -60, 0, 60, stowAngle]));
  const windCases: TrackerWindCaseSummary[] = angles.map(angleDeg => {
    const pressure = input.designPressurePa * windCoefficient(angleDeg);
    const torque = pressure * input.chordM ** 2 * input.axisLengthM / 8 / 1000;
    return {
      angleDeg, pressureKPa: round(pressure / 1000), torquePerDriveKNm: round(torque),
      label: angleDeg === stowAngle ? 'stow' : 'operating',
    };
  });
  const stowTorque = windCases.find(c => c.angleDeg === stowAngle)?.torquePerDriveKNm ?? 0;
  const operatingTorque = Math.max(...windCases.filter(c => c.label === 'operating').map(c => c.torquePerDriveKNm), stowTorque);

  const strouhal = 0.2;
  const criticalVortex = modal.bendingHz * input.tubeDiameterM / strouhal;
  // Den Hartog-style onset screening with an assumed destabilizing slope of 1.
  const massPerLength = input.moduleMassKgM2 * input.chordM + 15;
  const galloping = 4 * Math.PI * damping * modal.bendingHz * massPerLength / (RHO_AIR * Math.max(input.chordM, 0.1));
  // Reduced-velocity flutter screen; 4 is a conservative section-dependent threshold.
  const flutter = 4 * modal.torsionalHz * input.chordM;

  const years = input.designLifeYears ?? 25;
  const trackingCycles = years * 365.25 * (input.fatigueCyclesPerDay ?? 2);
  const stormCycles = years * 20 * 1000;
  const bearingRating = input.bearingRatedTorqueKNm ?? 12;
  const driveRating = input.driveRatedTorqueKNm ?? 35;
  // Miner damage using an m=3 nominal S-N slope and 2e6-cycle reference rating.
  const bearingDamage = trackingCycles / 2e6 * (0.25 * operatingTorque / bearingRating) ** 3
    + stormCycles / 2e6 * (stowTorque / bearingRating) ** 3;
  const driveDamage = trackingCycles / 2e6 * (0.35 * operatingTorque / driveRating) ** 3
    + stormCycles / 2e6 * (stowTorque / driveRating) ** 3;

  const ratios = {
    vortex: input.designWindSpeedMs / Math.max(criticalVortex, 0.01),
    galloping: input.designWindSpeedMs / Math.max(galloping, 0.01),
    flutter: input.designWindSpeedMs / Math.max(flutter, 0.01),
    bearing_fatigue: bearingDamage,
    drive_fatigue: driveDamage,
  };
  const governing = Object.entries(ratios).sort((a, b) => b[1] - a[1])[0][0] as TrackerDynamicsSummary['governing'];
  const aeroPass = input.designWindSpeedMs < Math.min(criticalVortex, galloping, flutter);
  const status = aeroPass && bearingDamage <= 1 && driveDamage <= 1 ? 'PASS' : 'FAIL';
  return {
    bendingFrequencyHz: round(modal.bendingHz), torsionalFrequencyHz: round(modal.torsionalHz),
    criticalVortexWindMs: round(criticalVortex), gallopingOnsetWindMs: round(galloping),
    flutterScreenWindMs: round(flutter), designWindMs: round(input.designWindSpeedMs),
    stowAngleDeg: stowAngle, windCases,
    bearingFatigueUtilization: round(bearingDamage), driveFatigueUtilization: round(driveDamage),
    fatigueLifeYears: years, governing, status,
    notes: [
      'Modal frequencies use finite-element tube/column stiffness with lumped module, tube and polar mass.',
      'Vortex, galloping and flutter values are screening thresholds; final tracker design requires project-specific aero coefficients or wind-tunnel data.',
      'Fatigue uses Miner accumulation with an m=3 nominal S-N slope; replace default bearing and drive torque ratings with OEM test data.',
    ],
  };
}
