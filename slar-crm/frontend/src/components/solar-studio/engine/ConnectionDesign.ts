// =============================================================================
// Connection design — IS 800:2007 cl. 10 bolting/welding and base anchorage.
//
// This module is deliberately pure and unit-consistent: public forces are kN
// and moments are kNm; internal resistance calculations use N and mm. It is a
// preliminary design calculator. Project-specific edge distances, hole type,
// prying, block shear, concrete breakout and proprietary clamp test data still
// require the engineer/manufacturer to verify the final detail.
// =============================================================================

import type {
  BasePlateDesignSummary,
  BoltGroupDesign,
  ClampDesignSummary,
  ConnectionDesignSummary,
  WeldDesignSummary,
} from '../store/types';

const GAMMA_MB = 1.25;
const GAMMA_M0 = 1.10;
const GAMMA_MW_SHOP = 1.25;
const SQRT3 = Math.sqrt(3);

const BOLT_OPTIONS = [
  { diameterMm: 8, grade: '8.8', fubMpa: 800, fybMpa: 640 },
  { diameterMm: 10, grade: '8.8', fubMpa: 800, fybMpa: 640 },
  { diameterMm: 12, grade: '8.8', fubMpa: 800, fybMpa: 640 },
  { diameterMm: 16, grade: '8.8', fubMpa: 800, fybMpa: 640 },
  { diameterMm: 20, grade: '8.8', fubMpa: 800, fybMpa: 640 },
] as const;

export interface BoltGroupInput {
  connection: BoltGroupDesign['connection'];
  shearKN: number;
  tensionKN?: number;
  connectedPlateThicknessMm: number;
  /** Ultimate strength of the connected steel. Default: E250 steel, 410 MPa. */
  connectedFuMpa?: number;
  /** IS 800 bearing coefficient kb after pitch/end-distance checks. */
  bearingCoefficientKb?: number;
  minBolts?: number;
  maxBolts?: number;
  preferredDiameterMm?: number;
}

function round(value: number, digits = 3): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

function boltAreas(diameterMm: number): { shankMm2: number; netMm2: number } {
  const shankMm2 = Math.PI * diameterMm ** 2 / 4;
  // IS 800 permits the threaded-area approximation Anb = 0.78 Asb.
  return { shankMm2, netMm2: 0.78 * shankMm2 };
}

/** Design a bearing-type bolt group for combined shear and tension. */
export function designBoltGroup(input: BoltGroupInput): BoltGroupDesign {
  const shearN = Math.max(0, input.shearKN) * 1000;
  const tensionN = Math.max(0, input.tensionKN ?? 0) * 1000;
  const fu = input.connectedFuMpa ?? 410;
  const kb = Math.min(1, Math.max(0.25, input.bearingCoefficientKb ?? 0.5));
  const minBolts = Math.max(1, Math.ceil(input.minBolts ?? 2));
  const maxBolts = Math.max(minBolts, Math.ceil(input.maxBolts ?? 12));
  const options = input.preferredDiameterMm
    ? [...BOLT_OPTIONS].sort((a, b) => Math.abs(a.diameterMm - input.preferredDiameterMm!) - Math.abs(b.diameterMm - input.preferredDiameterMm!))
    : [...BOLT_OPTIONS];

  let last: BoltGroupDesign | undefined;
  for (const bolt of options) {
    const area = boltAreas(bolt.diameterMm);
    // Threads conservatively assumed in the single shear plane.
    const shearPerBoltN = bolt.fubMpa * area.netMm2 / (SQRT3 * GAMMA_MB);
    const bearingPerBoltN = 2.5 * kb * bolt.diameterMm * input.connectedPlateThicknessMm * fu / GAMMA_MB;
    const shearPerBoltDesignN = Math.min(shearPerBoltN, bearingPerBoltN);
    const tensionRuptureN = 0.9 * bolt.fubMpa * area.netMm2 / GAMMA_MB;
    const tensionYieldN = bolt.fybMpa * area.shankMm2 / GAMMA_M0;
    const tensionPerBoltDesignN = Math.min(tensionRuptureN, tensionYieldN);

    for (let count = minBolts; count <= maxBolts; count++) {
      const shearCapN = count * shearPerBoltDesignN;
      const tensionCapN = count * tensionPerBoltDesignN;
      const interaction = (shearN / shearCapN) ** 2 + (tensionN / tensionCapN) ** 2;
      last = {
        connection: input.connection,
        boltsPerConnection: count,
        diameterMm: bolt.diameterMm,
        grade: bolt.grade,
        shearDemandKN: round(shearN / 1000),
        tensionDemandKN: round(tensionN / 1000),
        shearCapacityKN: round(shearCapN / 1000),
        tensionCapacityKN: round(tensionCapN / 1000),
        interaction: round(interaction),
        status: interaction <= 1 ? 'PASS' : 'FAIL',
      };
      if (interaction <= 1) return last;
    }
  }
  return last!;
}

export interface FilletWeldInput {
  connection: WeldDesignSummary['connection'];
  shearKN: number;
  tensionKN?: number;
  /** Length available for the weld run, excluding end returns. */
  availableLengthMm: number;
  thinnerPartMm: number;
  ultimateStrengthMpa?: number;
  shopWeld?: boolean;
}

/** Size a two-sided fillet weld from its effective throat resistance. */
export function designFilletWeld(input: FilletWeldInput): WeldDesignSummary {
  const forceN = Math.hypot(Math.max(0, input.shearKN), Math.max(0, input.tensionKN ?? 0)) * 1000;
  const fu = input.ultimateStrengthMpa ?? 410;
  const gammaMw = input.shopWeld === false ? 1.5 : GAMMA_MW_SHOP;
  const fwd = fu / (SQRT3 * gammaMw);
  const maxSize = Math.max(3, Math.floor(input.thinnerPartMm - 1.5));
  const effectiveLengthMm = Math.max(0, input.availableLengthMm);
  let result: WeldDesignSummary | undefined;
  for (let size = 3; size <= maxSize; size++) {
    // Two longitudinal weld lines; throat = 0.7s.
    const capacityN = 2 * effectiveLengthMm * 0.7 * size * fwd;
    const utilization = capacityN > 0 ? forceN / capacityN : Infinity;
    result = {
      connection: input.connection,
      filletSizeMm: size,
      effectiveLengthMm: round(effectiveLengthMm, 1),
      demandKN: round(forceN / 1000),
      capacityKN: round(capacityN / 1000),
      utilization: round(utilization),
      status: utilization <= 1 ? 'PASS' : 'FAIL',
    };
    if (utilization <= 1) return result;
  }
  return result ?? {
    connection: input.connection, filletSizeMm: 3, effectiveLengthMm: 0,
    demandKN: round(forceN / 1000), capacityKN: 0, utilization: Infinity, status: 'FAIL',
  };
}

export interface BasePlateInput {
  axialCompressionKN: number;
  upliftKN: number;
  shearKN: number;
  momentKNm?: number;
  columnWidthMm: number;
  columnDepthMm?: number;
  steelFyMpa?: number;
  concreteGradeMpa?: number;
}

/** Preliminary square base plate and anchor group design. */
export function designBasePlate(input: BasePlateInput): { plate: BasePlateDesignSummary; anchors: BoltGroupDesign } {
  const fck = input.concreteGradeMpa ?? 25;
  const fy = input.steelFyMpa ?? 250;
  const colW = Math.max(40, input.columnWidthMm);
  const colD = Math.max(40, input.columnDepthMm ?? colW);
  const compressionN = Math.max(0, input.axialCompressionKN) * 1000;
  const bearingStrength = 0.45 * fck; // conservative design bearing, N/mm²
  const requiredArea = compressionN / Math.max(bearingStrength, 0.1);
  const sideFromBearing = Math.sqrt(requiredArea);
  const side = Math.ceil(Math.max(colW + 100, colD + 100, sideFromBearing) / 25) * 25;
  const bearingPressure = compressionN / side ** 2;
  const projection = Math.max((side - colW) / 2, (side - colD) / 2);
  // Cantilever strip: M = q a²/2; plastic resistance per mm = fy t²/(4 gamma_m0).
  const requiredThickness = projection * Math.sqrt((2 * bearingPressure * GAMMA_M0) / Math.max(fy, 1));
  const thickness = Math.max(8, Math.ceil(requiredThickness / 2) * 2);

  const momentTensionKN = Math.max(0, input.momentKNm ?? 0) * 1000 / Math.max(0.8 * side, 1);
  const anchors = designBoltGroup({
    connection: 'base_plate',
    shearKN: input.shearKN,
    tensionKN: input.upliftKN + momentTensionKN,
    connectedPlateThicknessMm: thickness,
    minBolts: 4,
    maxBolts: 8,
    preferredDiameterMm: 12,
    bearingCoefficientKb: 0.5,
  });
  const bearingUtilization = bearingPressure / bearingStrength;
  const plateUtilization = requiredThickness > 0 ? (requiredThickness / thickness) ** 2 : 0;
  const status = bearingUtilization <= 1 && plateUtilization <= 1 && anchors.status === 'PASS' ? 'PASS' : 'FAIL';
  return {
    anchors,
    plate: {
      widthMm: side,
      lengthMm: side,
      thicknessMm: thickness,
      anchorBolts: anchors.boltsPerConnection,
      anchorDiameterMm: anchors.diameterMm,
      concreteGradeMpa: fck,
      bearingUtilization: round(bearingUtilization),
      plateUtilization: round(plateUtilization),
      anchorUtilization: anchors.interaction,
      status,
    },
  };
}

export interface ClampInput {
  moduleUpliftKN: number;
  fastenersPerModule?: number;
  /** Tested allowable pull-out per clamp/fastener; replace with OEM data. */
  testedPullOutCapacityKN?: number;
}

export function designModuleClamps(input: ClampInput): ClampDesignSummary[] {
  const perClamp = Math.max(0, input.moduleUpliftKN) / Math.max(1, input.fastenersPerModule ?? 4);
  const capacity = input.testedPullOutCapacityKN ?? 2.5;
  return (['mid', 'end'] as const).map(kind => ({
    kind,
    pullOutDemandKN: round(perClamp),
    pullOutCapacityKN: round(capacity),
    utilization: round(perClamp / capacity),
    status: perClamp <= capacity ? 'PASS' : 'FAIL',
  }));
}

export interface ConnectionDesignInput {
  purlinReactionKN: number;
  rafterShearKN: number;
  rafterTensionKN?: number;
  columnAxialCompressionKN: number;
  columnMomentKNm?: number;
  baseShearKN: number;
  upliftPerSupportKN: number;
  moduleUpliftKN: number;
  connectedPlateThicknessMm?: number;
  columnWidthMm?: number;
}

/** Design the standard connection set for one representative solar table. */
export function designConnections(input: ConnectionDesignInput): ConnectionDesignSummary {
  const plateT = input.connectedPlateThicknessMm ?? 6;
  const purlin = designBoltGroup({
    connection: 'purlin_to_rafter', shearKN: input.purlinReactionKN,
    connectedPlateThicknessMm: plateT, minBolts: 2, preferredDiameterMm: 8,
  });
  const knee = designBoltGroup({
    connection: 'rafter_to_column', shearKN: input.rafterShearKN,
    tensionKN: input.rafterTensionKN, connectedPlateThicknessMm: plateT,
    minBolts: 2, preferredDiameterMm: 10,
  });
  const kneeWeld = designFilletWeld({
    connection: 'rafter_to_column', shearKN: input.rafterShearKN,
    tensionKN: input.rafterTensionKN, availableLengthMm: 120,
    thinnerPartMm: plateT,
  });
  const base = designBasePlate({
    axialCompressionKN: input.columnAxialCompressionKN,
    upliftKN: input.upliftPerSupportKN,
    shearKN: input.baseShearKN,
    momentKNm: input.columnMomentKNm,
    columnWidthMm: input.columnWidthMm ?? 100,
  });
  const baseWeld = designFilletWeld({
    connection: 'base_plate', shearKN: input.baseShearKN,
    tensionKN: input.upliftPerSupportKN, availableLengthMm: 4 * (input.columnWidthMm ?? 100),
    thinnerPartMm: Math.min(base.plate.thicknessMm, plateT),
  });
  const clamps = designModuleClamps({ moduleUpliftKN: input.moduleUpliftKN });
  const boltGroups = [purlin, knee, base.anchors];
  const welds = [kneeWeld, baseWeld];
  const utilizations = [
    ...boltGroups.map(b => b.interaction), ...welds.map(w => w.utilization),
    base.plate.bearingUtilization, base.plate.plateUtilization, base.plate.anchorUtilization,
    ...clamps.map(c => c.utilization),
  ];
  const status = [...boltGroups, ...welds, base.plate, ...clamps].every(x => x.status === 'PASS') ? 'PASS' : 'FAIL';
  return {
    boltGroups, welds, basePlate: base.plate, clamps,
    governingUtilization: round(Math.max(...utilizations)), status,
    assumptions: [
      'Bearing-type bolts, standard clearance holes, threads in one shear plane; kb=0.5 pending final pitch and edge-distance detailing.',
      'Shop fillet welds use two effective weld lines and IS 800 design weld stress; site welds require gamma_mw=1.5.',
      'Base plate uses M25 concrete and conservative 0.45 fck bearing; final anchor embedment, breakout, pry-out and edge distances require the selected anchor system.',
      'Clamp pull-out capacity defaults to 2.5 kN per fastener and must be replaced by the module/mounting manufacturer tested value.',
    ],
  };
}
