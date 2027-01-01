// =============================================================================
// Mounting Structure Engine — pure TypeScript structural geometry + BOM
// =============================================================================

import type {
  BOMItem,
  DesignSubArray,
  FoundationDescriptor,
  ModuleSpec,
  MountingConfig,
  MountingStructureType,
  StructuralAssembly,
  ConnectionDesignSummary,
  StructuralMaterial,
  StructuralMember,
  StructuralMemberType,
} from '../store/types';
import { DEFAULT_MOUNTING_CONFIGS } from '../store/types';

import type { ProfileConfig } from '../store/types';
import { DEFAULT_COMPONENT_CONFIG, getProfileWidthHeight, MATERIAL_DENSITIES_KG_M3 } from './StandardPresets';
import { resolveWindZone, type WindZone } from './IndiaWindZones';
import { runStructuralDesign, requiredFoundationDepthM, requiredBallastKgPerSupport } from './StructuralDesignEngine';
import { computePileSchedule, type TerrainModel } from './TerrainModel';
import { evaluateFoundation } from './GeotechModel';


const DEG = Math.PI / 180;

export interface StructureGenerationInput {
  subArray: DesignSubArray;
  moduleSpec: ModuleSpec;
  pxPerMeter: number;
  baseElevationM?: number;
  /** Site latitude (deg). When provided, the IS 875 wind zone/speed is resolved
   *  from the real location instead of the generic default. */
  siteLat?: number;
  /** Site longitude (deg). See siteLat. */
  siteLng?: number;
  /** Optional parent roof object for canopy structural calculations */
  roof?: any;
  /** Optional site terrain slope for ground-mount pile scheduling. */
  terrain?: TerrainModel;
  /** Optional real DEM/TIN elevation sampler (overrides the planar slope). */
  terrainSampler?: (x: number, z: number) => number;
}

type Vec3 = [number, number, number];

interface AssemblyDraft {
  members: StructuralMember[];
  foundations: FoundationDescriptor[];
}



const MEMBER_LABELS: Record<StructuralMemberType, string> = {
  column: 'Vertical support posts',
  rail: 'Module support rails',
  rafter: 'Tilt rafters',
  purlin: 'Longitudinal purlins',
  brace: 'Diagonal bracing',
  torque_tube: 'Tracker torque tube',
  clamp: 'Module clamps',
  foundation: 'Foundation hardware',
  ballast: 'Concrete ballast blocks',
  l_foot: 'Roof L-feet',
  bearing: 'Tracker bearings',
  drive_unit: 'Tracker drive unit',
  crossbeam: 'Crossbeams',
};

export function resolveMountingConfig(
  subArray: DesignSubArray,
  site?: { lat?: number; lng?: number },
  roof?: any
): MountingConfig {
  const isCanopy = roof?.structureType === 'carport' || roof?.structureType === 'bike_shelter' || subArray.structureType === 'carport' || subArray.structureType === 'bike_shelter';
  const structureType = subArray.mountingConfig?.structureType
    ?? structureTypeFromTemplate(subArray.templateType, isCanopy ? (roof?.structureType || subArray.structureType) : undefined);
  const defaults = DEFAULT_MOUNTING_CONFIGS[structureType];

  // Resolve the real IS 875 wind zone/speed from the site coordinates when
  // available. This replaces the previous hardcoded "Zone IV / Delhi" default so
  // the design is correct anywhere in India.
  const siteWind = (site && typeof site.lat === 'number' && typeof site.lng === 'number')
    ? resolveWindZone(site.lat, site.lng)
    : null;

  const config: MountingConfig = {
    structureType,
    tilt: subArray.tilt,
    azimuth: subArray.azimuth,
    groundClearanceM: subArray.mountHeight || defaults.groundClearanceM || 0.2,
    legSpacingM: defaults.legSpacingM || 2,
    tableWidthM: 0,
    tableHeightM: 0,
    foundationType: defaults.foundationType || 'pile',
    foundationDepthM: defaults.foundationDepthM || 0,
    columnSectionMm: defaults.columnSectionMm || 80,
    railSectionW: defaults.railSectionW || 50,
    railSectionH: defaults.railSectionH || 35,
    bracingEnabled: defaults.bracingEnabled ?? false,
    material: defaults.material || 'steel_galv',
    windZone: siteWind?.windZone ?? defaults.windZone ?? 'IV',
    basicWindSpeedMs: siteWind?.basicWindSpeedMs,
    snowLoadKPa: defaults.snowLoadKPa || 0.75,
    ewTiltDeg: defaults.ewTiltDeg ?? 10,
    trackerRotationDeg: defaults.trackerRotationDeg ?? 0,
    driveAisleWidthM: defaults.driveAisleWidthM ?? 1,
    ...subArray.mountingConfig,
  };

  // Ensure basicWindSpeedMs is consistent with the (possibly user-overridden)
  // wind zone if no explicit speed has been resolved/stored.
  if (config.basicWindSpeedMs === undefined) {
    config.basicWindSpeedMs = BASIC_WIND_SPEED_BY_ZONE[config.windZone];
  }

  // IS 875 high-wind reinforcement: brace and up-size for Zone IV and above
  // (Vb ≥ 47 m/s), covering Delhi/plains as well as the cyclone-prone coasts.
  if (config.basicWindSpeedMs >= 47) {
    if (['elevated_roof', 'fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis'].includes(config.structureType)) {
      config.bracingEnabled = true;
    }
    if (config.structureType === 'elevated_roof' && config.columnSectionMm < 80) {
      config.columnSectionMm = 80;
    }
  }

  return config;
}

/** IS 875 basic wind speed (m/s) representative of each wind zone. */
const BASIC_WIND_SPEED_BY_ZONE: Record<WindZone, number> = {
  I: 33, II: 39, III: 44, IV: 47, V: 50, VI: 55,
};

export function generateStructure(input: StructureGenerationInput): StructuralAssembly {
  const site = (typeof input.siteLat === 'number' && typeof input.siteLng === 'number')
    ? { lat: input.siteLat, lng: input.siteLng }
    : undefined;
  const config = resolveMountingConfig(input.subArray, site, input.roof);

  // ── IS 875 (Part 3) wind design + IS 800 member capacity checks ────────────
  // Vz = Vb·k1·k2·k3, tilt-dependent Cp, load combinations, and per-member
  // bending/deflection/buckling checks with auto-upsizing. The governing
  // model is one table (tables are structurally independent).
  if (config.basicWindSpeedMs === undefined) {
    config.basicWindSpeedMs = BASIC_WIND_SPEED_BY_ZONE[config.windZone];
  }
  const modH = input.subArray.orientation === 'landscape'
    ? input.moduleSpec.widthMm / 1000
    : input.moduleSpec.lengthMm / 1000;
  const modW = input.subArray.orientation === 'landscape'
    ? input.moduleSpec.lengthMm / 1000
    : input.moduleSpec.widthMm / 1000;
  // Structural dimensions come from the actual placed module footprint. This
  // preserves partial/irregular tables instead of rebuilding a canonical full
  // table from tableRows x tableCols.
  const drawnTables = buildTables(input, modW, modH, config.tilt * DEG, (config.azimuth - 180) * DEG, config.groundClearanceM);
  const tableHeightM = drawnTables.length ? Math.max(...drawnTables.map(t => t.height)) : modH;
  const tableWidthM = drawnTables.length ? Math.max(...drawnTables.map(t => t.width)) : modW;
  config.tableHeightM = tableHeightM;
  config.tableWidthM = tableWidthM;
  const heightAboveGroundM = (input.baseElevationM ?? 0)
    + config.groundClearanceM
    + tableHeightM * Math.sin(config.tilt * DEG);

  const design = runStructuralDesign({
    config,
    moduleSpec: input.moduleSpec,
    tableHeightM,
    tableWidthM,
    tableModuleCount: drawnTables.length ? Math.max(...drawnTables.map(t => t.modules.length)) : input.subArray.modules.length,
    heightAboveGroundM,
    siteLat: input.siteLat,
    siteLng: input.siteLng,
  });

  // Apply auto-upsized sections — explicit user component choices always win.
  config.components = { ...design.components, ...(config.components || {}) };

  // Keep the legacy columnSectionMm in sync with the checked column profile
  // (it drives foundation width and the 3D visuals).
  const columnProfile = design.components['column'];
  if (columnProfile) {
    const { widthMm } = getProfileWidthHeight(columnProfile as ProfileConfig);
    config.columnSectionMm = Math.max(config.columnSectionMm, widthMm);
  }

  // Foundation embedment from the actual uplift demand (type-aware model).
  const foundationWidthM = Math.max(0.25, config.columnSectionMm / 500);
  config.foundationDepthM = requiredFoundationDepthM(
    design.report.upliftPerSupportKN,
    config.foundationType,
    foundationWidthM,
    config.foundationDepthM,
    config.soilProfile,
    design.report.connections?.boltGroups.find(g => g.connection === 'base_plate')?.shearDemandKN ?? 0,
  );
  if (config.foundationType === 'ballast') {
    design.report.notes.push(
      `Ballast required: ~${requiredBallastKgPerSupport(design.report.upliftPerSupportKN)} kg per support point to resist ${design.report.upliftPerSupportKN} kN uplift.`,
    );
  }

  const draft = (() => {
    switch (config.structureType) {
      case 'flush_roof':
        return generateFlushRooftop(input, config);
      case 'elevated_roof':
        return generateElevatedRooftop(input, config);
      case 'fixed_tilt_single':
        return generateFixedTiltSingle(input, config);
      case 'fixed_tilt_double':
        return generateFixedTiltDouble(input, config);
      case 'east_west':
        return generateEastWest(input, config);
      case 'ballasted_roof':
        return generateBallasted(input, config);
      case 'sat_single_axis':
        return generateSingleAxisTracker(input, config);
      default:
        return generateFlushRooftop(input, config);
    }
  })();

  if (config.soilProfile && ['pile', 'screw_pile', 'rcc_footing'].includes(config.foundationType)) {
    const tributaryAreaM2 = Math.max(0.5, config.legSpacingM * tableHeightM / 2);
    const compressionKN = design.report.netPanelPressureDownPa * tributaryAreaM2 / 1000;
    const lateralKN = design.report.connections?.boltGroups.find(g => g.connection === 'base_plate')?.shearDemandKN ?? 0;
    design.report.geotechnical = evaluateFoundation({
      profile: config.soilProfile,
      foundationType: config.foundationType,
      widthM: foundationWidthM,
      depthM: config.foundationDepthM,
      compressionKN,
      upliftKN: design.report.upliftPerSupportKN,
      lateralKN,
    });
    design.report.notes.push(
      `Geotechnical design: ${design.report.geotechnical.method}; ${design.report.geotechnical.governing} governs (${design.report.geotechnical.status}).`,
    );
  }

  // ── Terrain-aware pile schedule (sloped ground mounts) ─────────────────────
  // Only piled ground-mount structures on a real slope get a reveal schedule;
  // roof-mounted and flat-terrain arrays keep uniform piles.
  const GROUND_TYPES = ['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis'];
  const hasPlanarSlope = !!input.terrain && input.terrain.slopePercent > 0;
  const hasDem = !!input.terrainSampler;
  let terrainSchedule: ReturnType<typeof computePileSchedule> | undefined;
  if ((hasPlanarSlope || hasDem)
      && GROUND_TYPES.includes(config.structureType)
      && draft.foundations.length > 0) {
    const positions = draft.foundations.map(f => ({ x: f.positionX, z: f.positionZ }));
    const originX = positions.reduce((s, p) => s + p.x, 0) / positions.length;
    const originZ = positions.reduce((s, p) => s + p.z, 0) / positions.length;
    terrainSchedule = computePileSchedule({
      positions,
      originX,
      originZ,
      terrain: input.terrain ?? { slopePercent: 0, slopeAzimuthDeg: 0 },
      minRevealM: config.groundClearanceM,
      embedmentM: config.foundationDepthM,
      sampleElevation: input.terrainSampler,
    });
    design.report.terrain = {
      slopePercent: input.terrain?.slopePercent ?? 0,
      slopeAzimuthDeg: input.terrain?.slopeAzimuthDeg ?? 0,
      minPileLengthM: terrainSchedule.minLengthM,
      maxPileLengthM: terrainSchedule.maxLengthM,
      avgPileLengthM: terrainSchedule.avgLengthM,
      totalPileLengthM: terrainSchedule.totalLengthM,
      groundReliefM: terrainSchedule.groundReliefM,
      cutFillVolumeM3: terrainSchedule.cutFillVolumeM3,
    };
    const terrainSrc = hasDem ? 'DEM surface' : `sloped site (${input.terrain?.slopePercent}%)`;
    design.report.notes.push(
      `Terrain (${terrainSrc}): piles ${terrainSchedule.minLengthM}–${terrainSchedule.maxLengthM}m (avg ${terrainSchedule.avgLengthM}m), ${terrainSchedule.groundReliefM}m relief across array.`,
    );
  }

  // Engineer bolt holes/slots onto the fabricated members at the *actual*
  // joint locations (member-segment intersections), using the capacity-designed
  // bolt diameters. Drawing generators read these instead of synthesizing.
  assignMemberHoles(draft.members, design.report.connections);

  return {
    ...draft,
    bom: generateBOM(draft, input.subArray, config, input.roof, input, { terrainSchedule, connectionDesign: design.report.connections, thermalExpansion: design.report.thermalExpansion }),
    structuralReport: design.report,
  };
}

export function generateFlushRooftop(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    addRailPair(members, table, ctx, 0.15, 0.85, 'aluminum');
    addFoundationLine(members, foundations, table, ctx, 'l_foot', 0.18);
    addClamps(members, table, ctx);
  }

  return { members, foundations };
}

export function generateElevatedRooftop(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    const frontZ = supportEdgeZ(table, -1);
    const backZ = supportEdgeZ(table, 1);
    for (const x of supportXs(table, ctx.config.legSpacingM)) {
      const frontBase = localToWorld(table, [x, ctx.baseY, frontZ]);
      const backBase = localToWorld(table, [x, ctx.baseY, backZ]);
      const frontTop = localToWorld(table, [x, table.planeYAt(frontZ) - 0.05, frontZ]);
      const backTop = localToWorld(table, [x, table.planeYAt(backZ) - 0.05, backZ]);
      members.push(member('column', frontBase, frontTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('column', backBase, backTop, ctx.profiles.column || ctx.profiles.rail));
      addFoundation(foundations, frontBase, ctx, ctx.foundationW);
      addFoundation(foundations, backBase, ctx, ctx.foundationW);
    }
    // Rails sit directly on the column lines so the posts actually carry them
    // (and the joint-hole engine finds the real column↔rail intersections).
    addRailPair(members, table, ctx, zFraction(table, frontZ), zFraction(table, backZ));
  }

  return { members, foundations };
}

export function generateFixedTiltSingle(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    for (const x of supportXs(table, ctx.config.legSpacingM)) {
      const postBase = localToWorld(table, [x, ctx.baseY, 0]);
      const postTop = localToWorld(table, [x, table.planeYAt(0) - 0.1, 0]);
      const beamA = localToWorld(table, [x, table.planeYAt(-table.height / 2), -table.height / 2]);
      const beamB = localToWorld(table, [x, table.planeYAt(table.height / 2), table.height / 2]);
      members.push(member('column', postBase, postTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('rafter', beamA, beamB, ctx.profiles.rafter || ctx.profiles.rail));
      if (ctx.config.bracingEnabled) {
        members.push(member('brace', postBase, beamB, ctx.profiles.brace || ctx.profiles.rail));
      }
      addFoundation(foundations, postBase, ctx, ctx.foundationW);
    }
    addPurlins(members, table, ctx, 3);
    addRailPair(members, table, ctx, 0.18, 0.82);
  }

  return { members, foundations };
}

export function generateFixedTiltDouble(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    const frontZ = supportEdgeZ(table, -1);
    const backZ = supportEdgeZ(table, 1);
    for (const x of supportXs(table, ctx.config.legSpacingM)) {
      const frontBase = localToWorld(table, [x, ctx.baseY, frontZ]);
      const backBase = localToWorld(table, [x, ctx.baseY, backZ]);
      const frontTop = localToWorld(table, [x, table.planeYAt(frontZ) - 0.08, frontZ]);
      const backTop = localToWorld(table, [x, table.planeYAt(backZ) - 0.08, backZ]);
      members.push(member('column', frontBase, frontTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('column', backBase, backTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('rafter', frontTop, backTop, ctx.profiles.rafter || ctx.profiles.rail));
      if (ctx.config.bracingEnabled) members.push(member('brace', frontBase, backTop, ctx.profiles.brace || ctx.profiles.rail));
      addFoundation(foundations, frontBase, ctx, ctx.foundationW);
      addFoundation(foundations, backBase, ctx, ctx.foundationW);
    }
    addPurlins(members, table, ctx, 3);
    addRailPair(members, table, ctx, 0.18, 0.82);
  }

  return { members, foundations };
}

export function generateEastWest(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, { ...config, tilt: config.ewTiltDeg ?? 10 });
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    const ridgeY = ctx.baseY + ctx.config.groundClearanceM + 0.35;
    const ewPlaneYAt = (z: number) => ridgeY - Math.abs(z) * Math.sin(ctx.tiltRad);

    for (const x of supportXs(table, ctx.config.legSpacingM)) {
      const base = localToWorld(table, [x, ctx.baseY, 0]);
      const top = localToWorld(table, [x, ridgeY, 0]);
      members.push(member('column', base, top, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('rafter', top, localToWorld(table, [x, ewPlaneYAt(-table.height / 2), -table.height / 2]), ctx.profiles.rafter || ctx.profiles.rail));
      members.push(member('rafter', top, localToWorld(table, [x, ewPlaneYAt(table.height / 2), table.height / 2]), ctx.profiles.rafter || ctx.profiles.rail));
      addFoundation(foundations, base, ctx, ctx.foundationW);
    }

    for (const t of [0.18, 0.42, 0.58, 0.82]) {
      const z = -table.height / 2 + table.height * t;
      members.push(member(
        'rail',
        localToWorld(table, [-table.width / 2, ewPlaneYAt(z), z]),
        localToWorld(table, [table.width / 2, ewPlaneYAt(z), z]),
        ctx.profiles.rail,
      ));
    }
  }

  return { members, foundations };
}

export function generateBallasted(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    const frontZ = supportEdgeZ(table, -1) + 0.1;
    const backZ = supportEdgeZ(table, 1) - 0.1;

    for (const x of supportXs(table, ctx.config.legSpacingM || 1.5)) {
      const frontBase = localToWorld(table, [x, ctx.baseY, frontZ]);
      const backBase = localToWorld(table, [x, ctx.baseY, backZ]);
      
      const frontTop = localToWorld(table, [x, table.planeYAt(frontZ) - 0.05, frontZ]);
      const backTop = localToWorld(table, [x, table.planeYAt(backZ) - 0.05, backZ]);

      members.push(member('column', frontBase, frontTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('column', backBase, backTop, ctx.profiles.column || ctx.profiles.rail));
      members.push(member('rafter', frontTop, backTop, ctx.profiles.rafter || ctx.profiles.rail));
      members.push(member('brace', frontBase, backBase, ctx.profiles.brace || ctx.profiles.rail));

      addFoundation(foundations, frontBase, ctx, 0.4, 'ballast');
      addFoundation(foundations, backBase, ctx, 0.6, 'ballast');
    }

    // Rails on the column lines (see generateElevatedRooftop).
    addRailPair(members, table, ctx, zFraction(table, frontZ), zFraction(table, backZ), 'aluminum');
  }

  return { members, foundations };
}

export function generateSingleAxisTracker(input: StructureGenerationInput, config = resolveMountingConfig(input.subArray)): AssemblyDraft {
  const ctx = makeContext(input, config);
  const members: StructuralMember[] = [];
  const foundations: FoundationDescriptor[] = [];

  for (const table of ctx.tables) {
    const axisY = ctx.baseY + ctx.config.groundClearanceM + 0.35;
    const axisA = localToWorld(table, [-table.width / 2, axisY, 0]);
    const axisB = localToWorld(table, [table.width / 2, axisY, 0]);
    members.push(member('torque_tube', axisA, axisB, ctx.profiles.torque_tube || ctx.profiles.rail, { trackerAxis: true }));

    const xs = supportXs(table, ctx.config.legSpacingM);
    for (const [idx, x] of xs.entries()) {
      const base = localToWorld(table, [x, ctx.baseY, 0]);
      const top = localToWorld(table, [x, axisY, 0]);
      members.push(member('column', base, top, ctx.profiles.column || ctx.profiles.rail));
      members.push(discreteMember(idx === 0 ? 'drive_unit' : 'bearing', [top[0] - 0.18, top[1], top[2]], [top[0] + 0.18, top[1], top[2]], 0.22, 0.22, 'steel_galv'));
      addFoundation(foundations, base, ctx, ctx.foundationW);
    }
    addPurlins(members, { ...table, tiltRad: 0, planeYAt: () => axisY + ctx.railH * 0.75 }, ctx, 3);
  }

  return { members, foundations };
}

export function generateBOM(draft: AssemblyDraft, subArray: DesignSubArray, config: MountingConfig, roof?: any, input?: any, opts?: { skipCanopy?: boolean; terrainSchedule?: { totalLengthM: number; minLengthM: number; maxLengthM: number; cutFillVolumeM3: number }; connectionDesign?: ConnectionDesignSummary; thermalExpansion?: import('../store/types').ThermalExpansionSummary }): BOMItem[] {
  const memberGroups = new Map<string, { type: StructuralMemberType; material: StructuralMaterial; length: number; weightKg: number; count: number }>();

  for (const m of draft.members) {
    const length = distance(m.start, m.end);
    let weightKg = 0;
    
    if (m.manufacturerKgPerM !== undefined) {
      weightKg = m.manufacturerKgPerM * length;
    } else if (m.profile && m.thicknessMm) {
      // sectionW for hat_channel already includes both bottom lips (see
      // getProfileWidthHeight: widthMm = topWidth + 2*bottomLip) — recover
      // the flat top width so it isn't counted twice in the area formula.
      const hatTopWidthMm = Math.max(0, m.sectionW * 1000 - 40);
      const area = crossSectionalArea({
        profile: m.profile,
        dimensionsMm: { width: m.sectionW*1000, height: m.sectionH*1000, topWidth: m.profile === 'hat_channel' ? hatTopWidthMm : m.sectionW*1000, bottomLip: 20, diameter: m.sectionW*1000, leg1: m.sectionW*1000, leg2: m.sectionH*1000 },
        thicknessMm: m.thicknessMm,
        material: m.material,
        source: 'preset'
      });
      weightKg = area * (MATERIAL_DENSITIES_KG_M3[m.material] || 7850) * length;
    } else {
      // Discrete items or legacy
      const vol = Math.max(length, 0.05) * m.sectionW * m.sectionH;
      weightKg = vol * (MATERIAL_DENSITIES_KG_M3[m.material] || 7850);
    }
    
    // For discrete parts
    if (['clamp', 'l_foot'].includes(m.type)) weightKg = 0.12;
    if (m.type === 'bearing') weightKg = 3.0;
    if (m.type === 'drive_unit') weightKg = 100.0;

    const key = `${m.type}:${m.material}:${m.profile || 'none'}`;
    const prev = memberGroups.get(key) || { type: m.type, material: m.material, length: 0, weightKg: 0, count: 0 };
    prev.length += length;
    prev.weightKg += weightKg;
    prev.count += 1;
    memberGroups.set(key, prev);
  }

  const items: BOMItem[] = Array.from(memberGroups.values()).filter(g => !['clamp', 'l_foot', 'bearing', 'drive_unit'].includes(g.type)).map(group => {
    const isEach = group.type === 'ballast';
    const category = group.type === 'ballast' ? 'foundation'
      : group.type === 'rail' ? 'rails'
      : 'structural';

    return {
      category,
      description: `${MEMBER_LABELS[group.type]} (${materialLabel(group.material)})`,
      unit: isEach ? 'pcs' : 'm',
      quantity: round(isEach ? group.count : group.length),
      totalWeightKg: round(group.weightKg),
      notes: `${group.count} pieces`,
    };
  });

  // EXACT HARDWARE MATH
  let midClamps = 0;
  let endClamps = 0;

  // Group by the actual table each module falls in, then count the *actual*
  // rows/cols present in that table (a partially-filled table has fewer
  // clamps than a nominally-full one).
  const grouped = new Map<string, typeof subArray.modules>();
  for (const mod of subArray.modules) {
    const tableR = Math.floor(mod.row / Math.max(subArray.tableRows, 1));
    const tableC = Math.floor(mod.col / Math.max(subArray.tableCols, 1));
    const key = `${tableR}:${tableC}`;
    grouped.set(key, [...(grouped.get(key) || []), mod]);
  }

  const isTracker = config.structureType === 'sat_single_axis';

  for (const modules of grouped.values()) {
    const actualCols = new Set(modules.map(m => m.col % Math.max(subArray.tableCols, 1))).size || 1;
    const actualRows = new Set(modules.map(m => m.row % Math.max(subArray.tableRows, 1))).size || 1;
    midClamps += 2 * Math.max(0, actualCols - 1) * actualRows;
    endClamps += 4 * actualRows;
  }

  // Bolt sets: 4 bolts per structural connection point, one connection per
  // generated column/rafter/purlin/brace member end — this tracks the real
  // geometry instead of an approximated (and previously quadratic) table
  // dimension formula.
  // Rail splice kits: only rail-based structure types generate continuous
  // 'rail' members (trackers use torque tubes/purlins instead), and splices
  // are only needed where a single run exceeds standard 4.8m stock length.
  let spliceKits = 0;
  for (const m of draft.members) {
    if (m.type !== 'rail') continue;
    const len = distance(m.start, m.end);
    spliceKits += Math.max(0, Math.ceil(len / 4.8) - 1);
  }

  items.push({
    category: 'fasteners',
    description: 'Mid Clamps',
    unit: 'pcs',
    quantity: midClamps,
    unitWeightKg: 0.09,
    totalWeightKg: round(midClamps * 0.09),
  });
  
  items.push({
    category: 'fasteners',
    description: 'End Clamps',
    unit: 'pcs',
    quantity: endClamps,
    unitWeightKg: 0.07,
    totalWeightKg: round(endClamps * 0.07),
  });

  if (spliceKits > 0) {
    items.push({
      category: 'fasteners',
      description: 'Rail Splice Kits',
      unit: 'pcs',
      quantity: spliceKits,
      unitWeightKg: 0.15,
      totalWeightKg: round(spliceKits * 0.15),
    });
  }

  // Capacity-designed connection schedule: each joint keeps its calculated
  // diameter and bolt count instead of using a geometric four-bolt estimate.
  if (opts?.connectionDesign) {
    const countMembers = (types: StructuralMemberType[]) => Array.from(memberGroups.values())
      .filter(g => types.includes(g.type)).reduce((sum, g) => sum + g.count, 0);
    for (const group of opts.connectionDesign.boltGroups) {
      const connectionPoints = group.connection === 'purlin_to_rafter'
        ? 2 * countMembers(['purlin', 'rail'])
        : group.connection === 'rafter_to_column'
          ? 2 * countMembers(['rafter', 'torque_tube'])
          : draft.foundations.length;
      if (connectionPoints <= 0) continue;
      const quantity = connectionPoints * group.boltsPerConnection;
      const unitWeightKg = round(0.000025 * group.diameterMm ** 2 * (group.diameterMm * 6), 3);
      const label = group.connection === 'purlin_to_rafter' ? 'Purlin-to-Rafter Cleat'
        : group.connection === 'rafter_to_column' ? 'Rafter-to-Column'
          : config.structureType === 'flush_roof' ? 'L-Foot Roof Anchor' : 'Base Plate Anchor';
      items.push({
        category: 'fasteners',
        description: `M${group.diameterMm} Grade ${group.grade} Bolt Sets - ${label}`,
        unit: 'pcs',
        quantity,
        unitWeightKg,
        totalWeightKg: round(quantity * unitWeightKg),
        notes: `${group.boltsPerConnection} per connection; IS 800 interaction ${Math.round(group.interaction * 100)}% (${group.status}).`,
      });
    }

    for (const weld of opts.connectionDesign.welds) {
      items.push({
        category: 'fasteners',
        description: `${weld.filletSizeMm}mm Fillet Weld - ${weld.connection.replaceAll('_', ' ')}`,
        unit: 'm',
        quantity: round(weld.effectiveLengthMm / 1000),
        notes: `Effective weld length per representative connection; utilization ${Math.round(weld.utilization * 100)}% (${weld.status}).`,
      });
    }

    // Flush roofs attach through L-feet — a steel base plate would be a second,
    // contradictory support system on the same drawing set.
    if (opts.connectionDesign.basePlate && draft.foundations.length > 0 && config.structureType !== 'flush_roof') {
      const bp = opts.connectionDesign.basePlate;
      const unitWeightKg = round(bp.widthMm * bp.lengthMm * bp.thicknessMm * 7.85e-6);
      items.push({
        category: 'fasteners',
        description: `Base Plate ${bp.widthMm}x${bp.lengthMm}x${bp.thicknessMm}mm`,
        unit: 'pcs',
        quantity: draft.foundations.length,
        unitWeightKg,
        totalWeightKg: round(draft.foundations.length * unitWeightKg),
        notes: `M${bp.anchorDiameterMm}, ${bp.anchorBolts} anchors/support; concrete bearing ${Math.round(bp.bearingUtilization * 100)}% (${bp.status}).`,
      });
    }
  }

  if (opts?.thermalExpansion && opts.thermalExpansion.expansionJointCount > 0) {
    const thermal = opts.thermalExpansion;
    items.push({
      category: 'fasteners',
      description: 'Thermal Expansion Joint Kits',
      unit: 'pcs',
      quantity: thermal.expansionJointCount * Math.max(1, grouped.size),
      unitWeightKg: 0.18,
      totalWeightKg: round(thermal.expansionJointCount * Math.max(1, grouped.size) * 0.18),
      notes: `${thermal.minimumJointGapMm}mm minimum gap for ${thermal.temperatureRangeC}C swing; max uninterrupted length ${thermal.maxSegmentLengthM}m.`,
    });
  }

  // L-feet: flush roofs only. Elevated roof posts land on anchored base plates
  // (already itemised above) — listing roof hooks as well would specify two
  // incompatible attachment systems in one package.
  if (config.structureType === 'flush_roof') {
      const railLength = Array.from(memberGroups.values()).find(g => g.type === 'rail')?.length || 0;
      // Tighter L-foot spacing in high-wind areas (Vb ≥ 47 m/s, IS 875 Zone IV+).
      const vb = config.basicWindSpeedMs ?? BASIC_WIND_SPEED_BY_ZONE[config.windZone];
      const spacing = vb >= 47 ? 1.2 : 1.5;
      const lFeetCount = Math.ceil(railLength / spacing) + subArray.tableRows * 2;

      items.push({
        category: 'fasteners',
        description: 'L-Feet (Aluminum)',
        unit: 'pcs',
        quantity: lFeetCount,
        unitWeightKg: 0.12,
        totalWeightKg: round(lFeetCount * 0.12),
      });
  }
  
  if (isTracker) {
    // Each table has exactly one drive_unit position; every other support
    // position gets a bearing — count the real discrete members, not the
    // total foundation count (which includes the drive-unit position too).
    const driveUnitCount = draft.members.filter(m => m.type === 'drive_unit').length;
    const bearingCount = draft.members.filter(m => m.type === 'bearing').length;
    items.push({
      category: 'structural',
      description: 'Tracker Drive Unit',
      unit: 'pcs',
      quantity: driveUnitCount,
      totalWeightKg: driveUnitCount * 100,
    });
    items.push({
      category: 'fasteners',
      description: 'Tracker Bearings',
      unit: 'pcs',
      quantity: bearingCount,
      totalWeightKg: bearingCount * 3.0,
    });
  }

  // L-feet / roof hooks are the foundation attachment hardware for
  // flush/elevated roofs — report them only once (as fasteners), not again
  // as a generic foundation line for the same physical points.
  const isRoofHookFoundation = ['flush_roof', 'elevated_roof'].includes(config.structureType);
  const foundationCount = draft.foundations.length;
  if (foundationCount > 0 && !isRoofHookFoundation) {
    const concreteVolume = draft.foundations
      .filter(f => f.type === 'rcc_footing' || f.type === 'pile' || f.type === 'screw_pile' || f.type === 'ballast')
      .reduce((sum, f) => sum + f.widthM * f.widthM * Math.max(f.depthM, f.type === 'ballast' ? 0.16 : 0.25), 0);

    items.push({
      category: 'foundation',
      description: `${foundationLabel(config.foundationType)} points`,
      unit: 'pcs',
      quantity: foundationCount,
      notes: `${round(concreteVolume)} m3 estimated concrete/ballast volume`,
    });
  }

  // Terrain-adjusted pile steel: on a sloped site pile lengths vary, so the
  // steel quantity comes from the reveal schedule rather than a uniform depth.
  if (opts?.terrainSchedule && opts.terrainSchedule.totalLengthM > 0) {
    const ts = opts.terrainSchedule;
    const kgPerM = 18; // typical driven/screw pile section
    items.push({
      category: 'foundation',
      description: `${foundationLabel(config.foundationType)} steel (terrain-adjusted lengths)`,
      unit: 'm',
      quantity: round(ts.totalLengthM),
      totalWeightKg: round(ts.totalLengthM * kgPerM),
      notes: `Pile lengths ${ts.minLengthM}–${ts.maxLengthM}m per sloped-site schedule; ~${ts.cutFillVolumeM3} m3 cut/fill if graded flat.`,
    });
  }

  // EXACT CARPORT & BIKE SHELTER CANOPY STRUCTURAL BOM
  // The canopy (columns/rafters/foundations) belongs to the roof, not the
  // subarray — when multiple subarrays share one carport/bike-shelter roof,
  // callers pass skipCanopy for all but the first to avoid duplicating it.
  const canopyType = roof?.structureType || subArray.structureType;
  if (!opts?.skipCanopy && (canopyType === 'carport' || canopyType === 'bike_shelter')) {
    const isBike = canopyType === 'bike_shelter';
    const maxSpan = isBike ? 3.5 : 5.0; // meters between pillars
    let totalPillars = 0;
    let totalPerimeterSpanM = 0;

    if (roof && roof.vertices && roof.vertices.length > 0) {
      const n = roof.vertices.length;
      const px = input?.pxPerMeter || 25;
      for (let i = 0; i < n; i++) {
        const v1 = roof.vertices[i];
        const v2 = roof.vertices[(i + 1) % n];
        const dist = Math.hypot(v2.x - v1.x, v2.y - v1.y) / px;
        totalPerimeterSpanM += dist;
        const bays = Math.max(1, Math.floor(dist / maxSpan));
        totalPillars += bays;
      }
    } else {
      const cols = Math.max(2, Math.ceil((subArray.tableCols * 1.1) / maxSpan) + 1);
      const rows = Math.max(2, Math.ceil((subArray.tableRows * 1.8) / maxSpan) + 1);
      totalPillars = cols * rows;
      totalPerimeterSpanM = (cols - 1) * maxSpan * 2 + (rows - 1) * maxSpan * 2;
    }

    const h = (roof?.baseHeight || (isBike ? 2.3 : 3.0)) + (roof?.height || 0.2);
    const totalPillarLengthM = totalPillars * h;

    items.push({
      category: 'structural',
      description: isBike ? 'Bike Shelter Support Columns (Galvanized Steel, 160mm)' : 'Carport Support Columns (Heavy Galvanized Steel, 280mm)',
      unit: 'm',
      quantity: round(totalPillarLengthM),
      totalWeightKg: round(totalPillarLengthM * (isBike ? 18 : 30)),
      notes: `${totalPillars} columns (@ ~${round(h)}m height)`,
    });

    items.push({
      category: 'structural',
      description: isBike ? 'Bike Shelter Main Rafters & Beams (100x120mm Steel)' : 'Carport Main Rafters & Under-Beams (200x240mm Steel)',
      unit: 'm',
      quantity: round(totalPerimeterSpanM),
      totalWeightKg: round(totalPerimeterSpanM * (isBike ? 15 : 28)),
      notes: `Canopy perimeter & primary framing`,
    });

    items.push({
      category: 'foundation',
      description: isBike ? 'Bike Shelter Foundation Pedestals (350x300mm Concrete)' : 'Carport Reinforced Concrete Foundations / Pedestals (600x300mm)',
      unit: 'pcs',
      quantity: totalPillars,
      totalWeightKg: round(totalPillars * (isBike ? 65 : 180)),
      notes: `1 reinforced concrete pedestal per column`,
    });

    items.push({
      category: 'fasteners',
      description: isBike ? 'M12x150mm Anchor Bolt Sets (Base Plate)' : 'M16x200mm Heavy Duty Anchor Bolt Sets (Column Base)',
      unit: 'pcs',
      quantity: totalPillars * 4,
      totalWeightKg: round(totalPillars * 4 * 0.4),
      notes: `4 anchor bolts per column base plate`,
    });
  }

  return items.sort((a, b) => a.category.localeCompare(b.category) || a.description.localeCompare(b.description));
}


export function resolveProfile(
  userInput: Partial<ProfileConfig> | undefined,
  structureType: string,
  role: string,
  globalMaterial: StructuralMaterial
): ProfileConfig {
  const fallback = DEFAULT_COMPONENT_CONFIG[structureType]?.[role] || DEFAULT_COMPONENT_CONFIG['fixed_tilt_double']['rafter'];
  return { ...fallback, ...userInput };
}

export function crossSectionalArea(p: ProfileConfig): number {
  if (p.source === 'manufacturer_override') return 0;
  const t = p.thicknessMm / 1000;
  
  if (p.profile === 'c_channel') {
    const w = (p.dimensionsMm.width || 41) / 1000;
    const h = (p.dimensionsMm.height || 41) / 1000;
    return 2 * (w * t) + (h - 2 * t) * t;
  }
  if (p.profile === 'hat_channel') {
    const tw = (p.dimensionsMm.topWidth || 40) / 1000;
    const h = (p.dimensionsMm.height || 30) / 1000;
    const bl = (p.dimensionsMm.bottomLip || 20) / 1000;
    return (tw * t) + 2 * (h * t) + 2 * (bl * t);
  }
  if (p.profile === 'shs') {
    const w = (p.dimensionsMm.width || 100) / 1000;
    const h = (p.dimensionsMm.height || 100) / 1000;
    return 2 * t * (h + w - 2 * t);
  }
  if (p.profile === 'chs') {
    const d = (p.dimensionsMm.diameter || 100) / 1000;
    return Math.PI * (d - t) * t;
  }
  if (p.profile === 'l_angle') {
    const l1 = (p.dimensionsMm.leg1 || 50) / 1000;
    const l2 = (p.dimensionsMm.leg2 || 50) / 1000;
    return (l1 + l2 - t) * t;
  }
  return 0;
}

function makeContext(input: StructureGenerationInput, config: MountingConfig) {
  const moduleW = input.subArray.orientation === 'landscape'
    ? input.moduleSpec.lengthMm / 1000
    : input.moduleSpec.widthMm / 1000;
  const moduleH = input.subArray.orientation === 'landscape'
    ? input.moduleSpec.widthMm / 1000
    : input.moduleSpec.lengthMm / 1000;
  const tiltRad = config.tilt * DEG;
  const azimuthRad = (config.azimuth - 180) * DEG;
  const baseY = input.baseElevationM ?? 0;
  const railW = config.railSectionW / 1000;
  const railH = config.railSectionH / 1000;

  return {
    config,
    profiles: {
      column: resolveProfile(config.components?.column, config.structureType, 'column', config.material),
      rafter: resolveProfile(config.components?.rafter, config.structureType, 'rafter', config.material),
      purlin: resolveProfile(config.components?.purlin, config.structureType, 'purlin', config.material),
      rail: resolveProfile(config.components?.rail, config.structureType, 'rail', config.material),
      base_rail: resolveProfile(config.components?.base_rail, config.structureType, 'base_rail', config.material),
      brace: resolveProfile(config.components?.brace, config.structureType, 'brace', config.material),
      torque_tube: resolveProfile(config.components?.torque_tube, config.structureType, 'torque_tube', config.material),
    },
    moduleW,
    moduleH,
    tiltRad,
    azimuthRad,
    baseY,
    railW,
    railH,
    columnW: config.columnSectionMm / 1000,
    foundationW: Math.max(0.25, config.columnSectionMm / 500),
    pxPerMeter: input.pxPerMeter,
    tables: buildTables(input, moduleW, moduleH, tiltRad, azimuthRad, config.groundClearanceM),
  };
}

export function buildTables(input: StructureGenerationInput, moduleW: number, moduleH: number, tiltRad: number, azimuthRad: number, groundClearanceM: number) {
  const grouped = new Map<string, typeof input.subArray.modules>();
  for (const mod of input.subArray.modules) {
    const tableR = Math.floor(mod.row / Math.max(input.subArray.tableRows, 1));
    const tableC = Math.floor(mod.col / Math.max(input.subArray.tableCols, 1));
    const key = `${tableR}:${tableC}`;
    grouped.set(key, [...(grouped.get(key) || []), mod]);
  }

  const cosA = Math.cos(-azimuthRad);
  const sinA = Math.sin(-azimuthRad);

  return Array.from(grouped.values()).map(modules => {
    const worldXs = modules.map(m => m.x / input.pxPerMeter);
    const worldZs = modules.map(m => m.y / input.pxPerMeter);
    const cx = (Math.min(...worldXs) + Math.max(...worldXs)) / 2;
    const cz = (Math.min(...worldZs) + Math.max(...worldZs)) / 2;

    const localXs = modules.map(m => {
      const dx = m.x / input.pxPerMeter - cx;
      const dz = m.y / input.pxPerMeter - cz;
      return dx * cosA - dz * sinA;
    });

    const localZs = modules.map(m => {
      const dx = m.x / input.pxPerMeter - cx;
      const dz = m.y / input.pxPerMeter - cz;
      return dx * sinA + dz * cosA;
    });

    const width = Math.max(moduleW, Math.max(...localXs) - Math.min(...localXs) + moduleW);
    const height = Math.max(moduleH, Math.max(...localZs) - Math.min(...localZs) + moduleH);
    
    const planeYAt = (z: number) => (input.baseElevationM ?? 0) + groundClearanceM + (z + height / 2) * Math.sin(tiltRad);

    return {
      cx,
      cz,
      width,
      height,
      tiltRad,
      azimuthRad,
      modules,
      planeYAt,
    };
  });
}

function addRailPair(members: StructuralMember[], table: ReturnType<typeof buildTables>[number], ctx: ReturnType<typeof makeContext>, a: number, b: number, _material = ctx.config.material) {
  for (const t of [a, b]) {
    const z = -table.height / 2 + table.height * t;
    members.push(member(
      'rail',
      localToWorld(table, [-table.width / 2, table.planeYAt(z), z]),
      localToWorld(table, [table.width / 2, table.planeYAt(z), z]),
      ctx.profiles.rail
    ));
  }
}

function addPurlins(members: StructuralMember[], table: ReturnType<typeof buildTables>[number], ctx: ReturnType<typeof makeContext>, count: number) {
  for (let i = 0; i < count; i++) {
    const z = -table.height / 2 + (table.height * (i + 1)) / (count + 1);
    members.push(member('purlin', localToWorld(table, [-table.width / 2, table.planeYAt(z), z]), localToWorld(table, [table.width / 2, table.planeYAt(z), z]), ctx.profiles.purlin || ctx.profiles.rail));
  }
}

function addClamps(members: StructuralMember[], table: ReturnType<typeof buildTables>[number], ctx: ReturnType<typeof makeContext>) {
  for (const mod of table.modules) {
    const x = mod.x / ctx.pxPerMeter - table.cx;
    const z = mod.y / ctx.pxPerMeter - table.cz;
    for (const dx of [-0.35, 0.35]) {
      members.push(discreteMember('clamp', localToWorld(table, [x + dx, table.planeYAt(z) + 0.03, z]), localToWorld(table, [x + dx + 0.08, table.planeYAt(z) + 0.03, z]), 0.04, 0.025, 'stainless'));
    }
  }
}

function addFoundationLine(members: StructuralMember[], foundations: FoundationDescriptor[], table: ReturnType<typeof buildTables>[number], ctx: ReturnType<typeof makeContext>, type: StructuralMemberType, width: number) {
  for (const x of supportXs(table, ctx.config.legSpacingM)) {
    for (const z of [-table.height / 2 + 0.2, table.height / 2 - 0.2]) {
      const pos = localToWorld(table, [x, ctx.baseY + 0.03, z]);
      members.push(discreteMember(type, [pos[0] - width / 2, pos[1], pos[2]], [pos[0] + width / 2, pos[1], pos[2]], width, 0.06, 'aluminum'));
      addFoundation(foundations, pos, ctx, 0.22);
    }
  }
}

function supportXs(table: ReturnType<typeof buildTables>[number], spacing: number): number[] {
  const count = Math.max(2, Math.ceil(table.width / Math.max(spacing, 0.5)) + 1);
  const inset = Math.min(0.35, table.width * 0.12);
  const span = Math.max(0.2, table.width - inset * 2);
  return Array.from({ length: count }, (_, i) => -span / 2 + (span * i) / (count - 1));
}

function supportEdgeZ(table: ReturnType<typeof buildTables>[number], direction: -1 | 1): number {
  const inset = Math.min(0.35, table.height * 0.16);
  return direction * (table.height / 2 - inset);
}

/** Convert a local-z position to the 0..1 depth fraction addRailPair expects. */
function zFraction(table: ReturnType<typeof buildTables>[number], z: number): number {
  return (z + table.height / 2) / table.height;
}

function addFoundation(foundations: FoundationDescriptor[], pos: Vec3, ctx: ReturnType<typeof makeContext>, widthM: number, overrideType = ctx.config.foundationType) {
  foundations.push({
    type: overrideType,
    positionX: pos[0],
    positionZ: pos[2],
    elevationM: pos[1],
    depthM: ctx.config.foundationDepthM,
    widthM,
  });
}

function localToWorld(table: { cx: number; cz: number; azimuthRad?: number }, p: Vec3): Vec3 {
  const a = table.azimuthRad || 0;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const x = p[0] * cos - p[2] * sin;
  const z = p[0] * sin + p[2] * cos;
  return [table.cx + x, p[1], table.cz + z];
}

function member(
  type: StructuralMemberType,
  start: Vec3,
  end: Vec3,
  profileConf: ProfileConfig,
  metadata?: Record<string, unknown>
): StructuralMember {
  const { widthMm, heightMm } = getProfileWidthHeight(profileConf);
  return {
    type, start, end,
    sectionW: widthMm / 1000,
    sectionH: heightMm / 1000,
    material: profileConf.material,
    profile: profileConf.profile,
    thicknessMm: profileConf.thicknessMm,
    manufacturerKgPerM: profileConf.manufacturerKgPerM,
    metadata
  };
}

function discreteMember(type: StructuralMemberType, start: Vec3, end: Vec3, sectionW: number, sectionH: number, material: StructuralMaterial, metadata?: Record<string, unknown>): StructuralMember {
  return { type, start, end, sectionW, sectionH, material, metadata };
}


function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

function round(n: number, dp = 2): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

function materialLabel(material: StructuralMaterial | string | undefined): string {
  if (!material) return 'Unknown';
  return material.replace('_', ' ');
}

function foundationLabel(type: string | undefined): string {
  if (!type) return 'Unknown';
  return type.replace('_', ' ');
}

// ─── Engineered member holes ─────────────────────────────────────────────────
//
// Locates every structural joint by geometry (closest approach between member
// segments) and stamps a MemberHole on both members at the true station along
// their axes, using the IS 800 capacity-designed bolt diameters. Drawing
// generators (fabricationParts) read `member.holes` directly, so the part
// sheets show the holes the structure actually needs, where it needs them.

/** Members within this distance (m) of each other are treated as a joint. */
const JOINT_TOLERANCE_M = 0.2;

/** IS 800 practical end distance (mm) for a bolt of nominal diameter d. */
function boltEndDistanceMm(d: number): number {
  return Math.max(25, Math.round(1.5 * (d + 2)));
}

/** Closest approach between two 3D segments → params t1,t2 (0..1) + distance. */
function segmentClosest(a1: Vec3, a2: Vec3, b1: Vec3, b2: Vec3): { t1: number; t2: number; dist: number } {
  const d1: Vec3 = [a2[0] - a1[0], a2[1] - a1[1], a2[2] - a1[2]];
  const d2: Vec3 = [b2[0] - b1[0], b2[1] - b1[1], b2[2] - b1[2]];
  const r: Vec3 = [a1[0] - b1[0], a1[1] - b1[1], a1[2] - b1[2]];
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let t1 = 0, t2 = 0;
  if (a <= 1e-12 && e <= 1e-12) { t1 = 0; t2 = 0; }
  else if (a <= 1e-12) { t2 = clamp01(f / e); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-12) { t1 = clamp01(-c / a); }
    else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      t1 = denom > 1e-12 ? clamp01((b * f - c * e) / denom) : 0;
      t2 = clamp01((b * t1 + f) / e);
      t1 = clamp01((b * t2 - c) / a);
    }
  }
  const p: Vec3 = [a1[0] + d1[0] * t1, a1[1] + d1[1] * t1, a1[2] + d1[2] * t1];
  const q: Vec3 = [b1[0] + d2[0] * t2, b1[1] + d2[1] * t2, b1[2] + d2[2] * t2];
  return { t1, t2, dist: distance(p, q) };
}

function dot(a: Vec3, b: Vec3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function clamp01(v: number): number { return Math.max(0, Math.min(1, v)); }

export function assignMemberHoles(members: StructuralMember[], connections?: ConnectionDesignSummary): void {
  const dia = (conn: string, fallback: number): number =>
    (connections?.boltGroups.find(g => g.connection === conn)?.diameterMm ?? fallback) + 2; // +2mm clearance

  const baseDia = dia('base_plate', 16);
  const rcDia = dia('rafter_to_column', 12);
  const prDia = dia('purlin_to_rafter', 12);

  const addHole = (m: StructuralMember, atMm: number, diameterMm: number, purpose: string, slotLengthMm?: number) => {
    const lenMm = distance(m.start, m.end) * 1000;
    if (lenMm < 10) return;
    // Joints landing at a member end are pulled in to the IS 800 end distance
    // so the hole is actually fabricable.
    const edge = Math.min(boltEndDistanceMm(diameterMm - 2), lenMm / 2 - 3);
    const at = Math.round(Math.min(lenMm - edge, Math.max(edge, atMm)));
    m.holes = m.holes || [];
    // Skip a duplicate landing on the same station from a neighbouring joint.
    if (m.holes.some(h => Math.abs(h.atMm - at) < 6 && h.purpose === purpose)) return;
    m.holes.push({ atMm: at, kind: slotLengthMm ? 'slot' : 'hole', diameterMm, slotLengthMm, purpose });
  };

  const columns = members.filter(m => m.type === 'column');
  const rafters = members.filter(m => m.type === 'rafter' || m.type === 'torque_tube');
  const flexural = members.filter(m => ['purlin', 'rail', 'crossbeam'].includes(m.type));
  const braces = members.filter(m => m.type === 'brace');

  // Column ↔ rafter/torque-tube joints + column base anchors.
  for (const col of columns) {
    const colLenMm = distance(col.start, col.end) * 1000;
    addHole(col, boltEndDistanceMm(baseDia - 2), baseDia, 'base_plate');
    for (const raf of rafters) {
      const j = segmentClosest(col.start, col.end, raf.start, raf.end);
      if (j.dist > JOINT_TOLERANCE_M) continue;
      addHole(col, j.t1 * colLenMm, rcDia, 'rafter_to_column');
      addHole(raf, j.t2 * distance(raf.start, raf.end) * 1000, rcDia, 'rafter_to_column');
    }
  }

  // Purlin/rail ↔ rafter (or ↔ column when no rafters exist, e.g. tracker rails
  // over posts / flush-roof rails over L-feet lines) — slotted for adjustment.
  const supports = rafters.length ? rafters : columns;
  for (const p of flexural) {
    const pLenMm = distance(p.start, p.end) * 1000;
    for (const s of supports) {
      const j = segmentClosest(p.start, p.end, s.start, s.end);
      if (j.dist > JOINT_TOLERANCE_M) continue;
      addHole(p, j.t1 * pLenMm, prDia, 'purlin_to_rafter', 30);
      // Reciprocal fixing on the support: slotted on rafters, a plain hole near
      // the head of a column when the rail sits directly on posts.
      if (s.type === 'rafter') addHole(s, j.t2 * distance(s.start, s.end) * 1000, prDia, 'purlin_to_rafter', 20);
      else addHole(s, j.t2 * distance(s.start, s.end) * 1000, prDia, 'purlin_to_rafter');
    }
  }

  // Braces bolt at both ends (slotted for fit-up, like the reference drawings).
  for (const b of braces) {
    const lenMm = distance(b.start, b.end) * 1000;
    addHole(b, boltEndDistanceMm(rcDia - 2), rcDia, 'brace_end', 30);
    addHole(b, lenMm - boltEndDistanceMm(rcDia - 2), rcDia, 'brace_end', 30);
  }

  // Keep stations ordered for the dimension chains.
  for (const m of members) if (m.holes) m.holes.sort((x, y) => x.atMm - y.atMm);
}

function structureTypeFromTemplate(templateType: DesignSubArray['templateType'], structType?: string): MountingStructureType {
  if (templateType === 'ew_tracking') return 'east_west';
  if (structType === 'carport' || structType === 'bike_shelter') return 'flush_roof';
  if (templateType === 'roof_mount') return 'flush_roof';
  if (templateType === 'ground_mount') return 'fixed_tilt_double';
  if (templateType === 'tilted_mount') return 'elevated_roof';
  return 'fixed_tilt_double';
}
