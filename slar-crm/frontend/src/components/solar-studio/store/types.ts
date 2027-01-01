// =============================================================================
// Solar Design Studio — Type Definitions
// =============================================================================

// ─── Geometry ────────────────────────────────────────────────────────────────

export interface Point2D { x: number; y: number; }

// ─── Tool Types ──────────────────────────────────────────────────────────────

export type ToolType =
  | 'select'
  | 'model_flat' | 'model_pitch' | 'model_draw' | 'model_ground' | 'model_carport' | 'model_bike_shelter'
  | 'obstruction_cylinder' | 'obstruction_polygon' | 'obstruction_rectangle'
  | 'obstruction_safety_line' | 'obstruction_property_line'
  | 'obstruction_handrail' | 'obstruction_walkway' | 'obstruction_tree'
  | 'obstruction_tank' | 'obstruction_dish' | 'obstruction_chimney'
  | 'obstruction_elevated' | 'obstruction_building' | 'obstruction_solar_wh'
  | 'obstruction_ladder' | 'obstruction_windmill' | 'obstruction_other'
  | 'obstruction_car' | 'obstruction_motorcycle'
  | 'obstruction_road' | 'obstruction_gate' | 'obstruction_window' | 'obstruction_door' | 'obstruction_light'
  | 'module_add' | 'module_delete' | 'module_toggle'
  | 'component_inverter'
  | 'dimension'
  | 'elevation_marker'
  | 'lasso'
  | 'text_block'
  | 'irradiance_map' | 'solar_access'
  | 'add_table'
  | 'wire_size';

export type ViewMode = '2d' | '3d' | 'sld' | 'cad';
export type TemplateType = 'tilted_mount' | 'roof_mount' | 'ew_tracking' | 'ground_mount';
export type StructureType = 'default' | 'pergola' | 'tata_power' | 'relay_rack' | 'textile_2500' | 'carport' | 'bike_shelter';
export type Orientation = 'portrait' | 'landscape';
export type TreeModelType = 'ficus' | 'pine' | 'acacia' | 'oak' | 'cherry';

// ─── Elevation Markers ───────────────────────────────────────────────────────

export interface DesignElevationMarker {
  id: string;
  x: number;
  y: number;
  elevationM: number;
}

// ─── Mounting Structure System ────────────────────────────────────────────────

export type MountingStructureType =
  | 'flush_roof'
  | 'elevated_roof'
  | 'ballasted_roof'
  | 'fixed_tilt_single'
  | 'fixed_tilt_double'
  | 'east_west'
  | 'sat_single_axis';

export type FoundationType =
  | 'rcc_footing' | 'pile' | 'screw_pile' | 'ballast'
  | 'rock_anchor' | 'l_foot' | 'roof_hook';

export type StructuralMaterial = 'steel_galv' | 'aluminum' | 'stainless' | 'concrete';

export type StructuralProfileType = 'c_channel' | 'hat_channel' | 'shs' | 'chs' | 'l_angle';
export type ConfigSource = 'preset' | 'custom' | 'manufacturer_override';

export interface ProfileConfig {
  profile: StructuralProfileType;
  dimensionsMm: Record<string, number>;
  thicknessMm: number;
  material: StructuralMaterial;
  source: ConfigSource;
  manufacturerKgPerM?: number;
}

export interface MountingConfig {
  structureType: MountingStructureType;
  tilt: number;
  azimuth: number;
  groundClearanceM: number;
  legSpacingM: number;
  tableWidthM: number;
  tableHeightM: number;
  foundationType: FoundationType;
  foundationDepthM: number;
  columnSectionMm: number;
  railSectionW: number;
  railSectionH: number;
  bracingEnabled: boolean;
  material: StructuralMaterial;
  components?: Record<string, Partial<ProfileConfig>>;
  /** IS 875 (Part 3) wind zone. Zones V/VI cover cyclone-prone coastal India. */
  windZone: 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';
  /** IS 875 basic wind speed Vb (m/s). Drives wind-load sizing when present. */
  basicWindSpeedMs?: number;
  snowLoadKPa: number;
  /** Local snow-drift multiplier applied to the base ground/roof snow load. */
  snowDriftFactor?: number;
  /** Fractional high/low-side imbalance (0.5 gives 150% / 50%). */
  unbalancedSnowFactor?: number;
  /** Design metal temperature swing used for expansion movement. */
  temperatureRangeC?: number;
  /** Maximum uninterrupted rail/table length before an expansion joint. */
  maxExpansionLengthM?: number;
  ewTiltDeg?: number;
  trackerRotationDeg?: number;
  /** Wind-safe tracker angle; zero is panel-horizontal. */
  trackerStowAngleDeg?: number;
  /** Structural damping ratio used by aeroelastic screening. */
  trackerDampingRatio?: number;
  /** Full tracking reversals per day for fatigue accumulation. */
  trackerFatigueCyclesPerDay?: number;
  bearingRatedTorqueKNm?: number;
  driveRatedTorqueKNm?: number;
  driveAisleWidthM?: number;
  /** IS 875-3 Table 2 terrain category (1 open sea-front … 4 dense city). Default 2. */
  terrainCategory?: 1 | 2 | 3 | 4;
  /** IS 875-3 topography factor k3 (1.0 flat, up to ~1.36 on hill crests). */
  topographyK3?: number;
  /** Design life for the k1 risk coefficient (IS 875-3 Table 1). Default 50. */
  designLifeYears?: 25 | 50;
  /** Site-specific ground model used for pile/pad capacity and settlement. */
  soilProfile?: SoilProfile;
}

export type SoilType = 'sand' | 'clay' | 'silt' | 'gravel' | 'fill' | 'rock';

export interface SoilLayer {
  id: string;
  type: SoilType;
  thicknessM: number;
  unitWeightKNm3: number;
  sptN?: number;
  cohesionKPa?: number;
  frictionAngleDeg?: number;
}

export interface SoilProfile {
  layers: SoilLayer[];
  waterTableDepthM?: number;
  factorOfSafety?: number;
}

// ─── Structural design report (IS 875 / IS 800 checks) ──────────────────────

export interface MemberCheckResult {
  role: string;
  profileLabel: string;
  check: 'bending' | 'deflection' | 'buckling' | 'tension' | 'uplift';
  demand: number;
  capacity: number;
  unit: string;
  utilization: number;
  status: 'PASS' | 'FAIL';
  /** True when the engine had to auto-upsize the section to pass. */
  upsized: boolean;
}

export interface StructuralReport {
  basicWindSpeedMs: number;
  k1: number;
  k2: number;
  k3: number;
  designWindSpeedMs: number;
  /** pz = 0.6·Vz² (Pa), before pressure coefficients. */
  designWindPressurePa: number;
  cpNet: number;
  netPanelPressureDownPa: number;
  netPanelPressureUpPa: number;
  deadLoadPa: number;
  liveLoadPa: number;
  combos: string[];
  upliftPerSupportKN: number;
  checks: MemberCheckResult[];
  notes: string[];
  /** Terrain-adjusted pile schedule (ground mounts on sloped sites only). */
  terrain?: TerrainScheduleSummary;
  /** IS 1893 seismic design summary. */
  seismic?: SeismicSummary;
  /** Capacity-designed steel connections and module clamps. */
  connections?: ConnectionDesignSummary;
  /** Site-specific pile/pad capacities and settlement. */
  geotechnical?: GeotechnicalSummary;
  /** Tracker-only modal, aeroelastic, stow and fatigue checks. */
  trackerDynamics?: TrackerDynamicsSummary;
  snowCases?: SnowLoadCaseSummary[];
  thermalExpansion?: ThermalExpansionSummary;
  /** Bounding footprint reconstructed from the actual placed module centers. */
  tableFootprint?: { widthM: number; heightM: number; moduleCount: number; source: 'as_drawn' };
}

export interface SnowLoadCaseSummary {
  name: 'balanced' | 'unbalanced_high' | 'unbalanced_low' | 'local_drift';
  pressurePa: number;
  coverageFraction: number;
  equivalentPressurePa: number;
  governing: boolean;
}

export interface ThermalExpansionSummary {
  material: StructuralMaterial;
  coefficientPerC: number;
  temperatureRangeC: number;
  uninterruptedLengthM: number;
  movementMm: number;
  maxSegmentLengthM: number;
  expansionJointCount: number;
  minimumJointGapMm: number;
}

export interface TrackerWindCaseSummary {
  angleDeg: number;
  pressureKPa: number;
  torquePerDriveKNm: number;
  label: 'operating' | 'stow';
}

export interface TrackerDynamicsSummary {
  bendingFrequencyHz: number;
  torsionalFrequencyHz: number;
  criticalVortexWindMs: number;
  gallopingOnsetWindMs: number;
  flutterScreenWindMs: number;
  designWindMs: number;
  stowAngleDeg: number;
  windCases: TrackerWindCaseSummary[];
  bearingFatigueUtilization: number;
  driveFatigueUtilization: number;
  fatigueLifeYears: number;
  governing: 'vortex' | 'galloping' | 'flutter' | 'bearing_fatigue' | 'drive_fatigue';
  status: 'PASS' | 'FAIL';
  notes: string[];
}

export interface GeotechnicalSummary {
  foundationType: FoundationType;
  designDepthM: number;
  allowableCompressionKN: number;
  allowableUpliftKN: number;
  allowableLateralKN: number;
  bearingPressureKPa?: number;
  allowableBearingKPa?: number;
  settlementMm?: number;
  governing: 'compression' | 'uplift' | 'lateral' | 'bearing' | 'settlement';
  status: 'PASS' | 'FAIL';
  method: string;
  notes: string[];
}

export interface BoltGroupDesign {
  connection: 'purlin_to_rafter' | 'rafter_to_column' | 'base_plate';
  boltsPerConnection: number;
  diameterMm: number;
  grade: string;
  shearDemandKN: number;
  tensionDemandKN: number;
  shearCapacityKN: number;
  tensionCapacityKN: number;
  interaction: number;
  status: 'PASS' | 'FAIL';
}

export interface WeldDesignSummary {
  connection: 'rafter_to_column' | 'base_plate';
  filletSizeMm: number;
  effectiveLengthMm: number;
  demandKN: number;
  capacityKN: number;
  utilization: number;
  status: 'PASS' | 'FAIL';
}

export interface BasePlateDesignSummary {
  widthMm: number;
  lengthMm: number;
  thicknessMm: number;
  anchorBolts: number;
  anchorDiameterMm: number;
  concreteGradeMpa: number;
  bearingUtilization: number;
  plateUtilization: number;
  anchorUtilization: number;
  status: 'PASS' | 'FAIL';
}

export interface ClampDesignSummary {
  kind: 'mid' | 'end';
  pullOutDemandKN: number;
  pullOutCapacityKN: number;
  utilization: number;
  status: 'PASS' | 'FAIL';
}

export interface ConnectionDesignSummary {
  boltGroups: BoltGroupDesign[];
  welds: WeldDesignSummary[];
  basePlate?: BasePlateDesignSummary;
  clamps: ClampDesignSummary[];
  governingUtilization: number;
  status: 'PASS' | 'FAIL';
  assumptions: string[];
}

export interface SeismicSummary {
  zone: string;
  Z: number;
  importanceFactor: number;
  responseReduction: number;
  soilType: string;
  saOverG: number;
  /** Design horizontal seismic coefficient Ah. */
  Ah: number;
  /** Seismic base shear per support point (kN). */
  baseShearPerSupportKN: number;
  /** Which lateral action governs the design: 'wind' or 'seismic'. */
  governs: 'wind' | 'seismic';
  reference: string;
}

export interface TerrainScheduleSummary {
  slopePercent: number;
  slopeAzimuthDeg: number;
  minPileLengthM: number;
  maxPileLengthM: number;
  avgPileLengthM: number;
  totalPileLengthM: number;
  groundReliefM: number;
  cutFillVolumeM3: number;
}

export const DEFAULT_MOUNTING_CONFIGS: Record<MountingStructureType, Partial<MountingConfig>> = {
  flush_roof:        { groundClearanceM: 0.05, columnSectionMm: 40,  railSectionW: 40, railSectionH: 25, foundationType: 'l_foot',    foundationDepthM: 0,   legSpacingM: 1.2, bracingEnabled: false },
  elevated_roof:     { groundClearanceM: 0.20, columnSectionMm: 50,  railSectionW: 40, railSectionH: 25, foundationType: 'roof_hook', foundationDepthM: 0,   legSpacingM: 1.2, bracingEnabled: false },
  ballasted_roof:    { groundClearanceM: 0.10, columnSectionMm: 50,  railSectionW: 40, railSectionH: 30, foundationType: 'ballast',   foundationDepthM: 0,   legSpacingM: 1.5, bracingEnabled: false },
  fixed_tilt_single: { groundClearanceM: 0.80, columnSectionMm: 100, railSectionW: 60, railSectionH: 40, foundationType: 'pile',      foundationDepthM: 1.5, legSpacingM: 4.0, bracingEnabled: true  },
  fixed_tilt_double: { groundClearanceM: 0.60, columnSectionMm: 100, railSectionW: 60, railSectionH: 40, foundationType: 'pile',      foundationDepthM: 1.5, legSpacingM: 4.0, bracingEnabled: true  },
  east_west:         { groundClearanceM: 0.50, columnSectionMm: 80,  railSectionW: 50, railSectionH: 35, foundationType: 'pile',      foundationDepthM: 1.2, legSpacingM: 3.0, bracingEnabled: false },
  sat_single_axis:   { groundClearanceM: 1.20, columnSectionMm: 150, railSectionW: 80, railSectionH: 60, foundationType: 'screw_pile',foundationDepthM: 2.0, legSpacingM: 5.0, bracingEnabled: false, trackerRotationDeg: 0 },
};

// ─── BOM ─────────────────────────────────────────────────────────────────────

export interface BOMItem {
  category: 'structural' | 'rails' | 'fasteners' | 'foundation' | 'electrical' | string;
  description: string;
  unit: 'kg' | 'm' | 'pcs' | 'm²' | 'm³' | string;
  quantity: number;
  unitWeightKg?: number;
  totalWeightKg?: number;
  notes?: string;
  make?: string;
}

// ─── Structural Member Descriptor (output of MountingStructureEngine) ────────

export type StructuralMemberType =
  | 'column' | 'rail' | 'rafter' | 'purlin' | 'brace'
  | 'torque_tube' | 'clamp' | 'foundation' | 'ballast'
  | 'l_foot' | 'bearing' | 'drive_unit' | 'crossbeam';

/** An engineered hole/slot on a fabricated member, located along its length. */
export interface MemberHole {
  /** Distance from the member's `start` end, in mm along its axis. */
  atMm: number;
  kind: 'hole' | 'slot';
  /** Nominal hole/slot diameter (bolt Ø + clearance), mm. */
  diameterMm: number;
  /** Slot elongation along the member axis (mm); omitted for plain holes. */
  slotLengthMm?: number;
  /** Which connection produced it (base_plate, rafter_to_column, …). */
  purpose: string;
}

export interface StructuralMember {
  type: StructuralMemberType;
  start: [number, number, number]; // [East m, Up m, North m]
  end:   [number, number, number];
  sectionW: number; // meters
  sectionH: number; // meters
  material: StructuralMaterial;
  profile?: StructuralProfileType;
  thicknessMm?: number;
  manufacturerKgPerM?: number;
  /** Engineered bolt holes/slots at real joint locations (see assignMemberHoles). */
  holes?: MemberHole[];
  metadata?: Record<string, any>;
}

export interface FoundationDescriptor {
  type: FoundationType;
  positionX: number; // East m
  positionZ: number; // North m
  elevationM?: number; // Up m
  depthM: number;
  widthM: number;
}

export interface StructuralAssembly {
  members: StructuralMember[];
  foundations: FoundationDescriptor[];
  bom: BOMItem[];
  /** IS 875 / IS 800 wind design and member capacity check report. */
  structuralReport?: StructuralReport;
}

// ─── Roof ────────────────────────────────────────────────────────────────────

export interface DesignRoof {
  id: string;
  name: string;
  vertices: Point2D[];
  height: number;
  topHeight?: number;
  parapetHeight: number;
  parapetThickness?: number;
  tilt: number;
  azimuth: number;
  setbacks: { n: number; e: number; s: number; w: number };
  setbackInside?: number;
  setbackOutside?: number;
  flashType: boolean;
  baseHeight: number;
  templateType: TemplateType;
  structureType: StructureType;
  color: string;
  irradianceMap?: boolean;
  ignored?: boolean;
  // Pitched/gable roof
  roofShape?: 'flat' | 'gable';  // 'gable' = automatically computed ridge
  ridgePoints?: Point2D[];        // [ridgeWest, ridgeEast] in canvas px
}

// ─── Obstructions ────────────────────────────────────────────────────────────

export type ObstructionType =
  | 'cylinder' | 'polygon' | 'rectangle'
  | 'safety_line' | 'property_line'
  | 'handrail' | 'walkway' | 'tree'
  | 'tank' | 'dish' | 'chimney'
  | 'elevated' | 'building' | 'solar_wh'
  | 'ladder' | 'windmill' | 'other'
  | 'car' | 'motorcycle'
  | 'road' | 'gate' | 'window' | 'door' | 'light';

export interface DesignObstruction {
  id: string;
  type: ObstructionType;
  roofId: string;
  vertices: Point2D[];
  center?: Point2D;
  radius?: number;
  height: number;
  width?: number;
  length?: number;
  azimuth?: number;
  elevation?: number;
  gateType?: string;
  lightType?: string;
  lightOn?: boolean;
  roadLanes?: number;
  trunkHeight?: number;
  crownHeight?: number;
  crownRadius?: number;
  treeModel?: TreeModelType;
}

// ─── Modules / Sub-Arrays ────────────────────────────────────────────────────

export interface DesignModule {
  id: string;
  subArrayId: string;
  x: number;
  y: number;
  row: number;
  col: number;
  solarAccess?: number;
  /** Whether the module is electrically active. Undefined is treated as active. */
  active?: boolean;
}

export interface ModuleSpec {
  id: string;
  brand: string;
  model: string;
  wattage: number;
  lengthMm: number;
  widthMm: number;
  voc: number;
  isc: number;
  vmpp: number;
  impp: number;
  efficiency: number;
  tempCoeffVoc: number;        // fraction per °C (e.g. -0.0025 = -0.25%/°C)
  /**
   * Power (Pmax) temperature coefficient — fraction per °C (e.g. -0.0035 =
   * -0.35%/°C). This is the single most important datasheet parameter for
   * annual energy yield in hot climates. Defaults applied per cell technology
   * if a module omits it.
   */
  tempCoeffPmax?: number;
  /**
   * Nominal Operating Cell Temperature (°C) from the datasheet (typ. 41–45 °C).
   * Used with ambient temperature to estimate operating cell temperature.
   */
  noct?: number;
  /**
   * Bifaciality factor (0–1): rear-side efficiency relative to the front, from
   * the datasheet (e.g. ~0.70 for a TOPCon bifacial module). Omit / 0 for
   * monofacial modules — no rear-side gain is then modelled.
   */
  bifacialityFactor?: number;
  /**
   * Maximum series (string) fuse rating (A) from the module datasheet. The DC
   * string fuse must never exceed this or it cannot protect the module against
   * reverse/fault current. Optional — no cap is applied when absent.
   */
  maxSeriesFuse?: number;
  weightKg: number;
  category?: 'residential' | 'commercial' | 'utility';
  /** Project types this module is suited to. Takes precedence over `category`. */
  categories?: ('residential' | 'commercial' | 'utility')[];
  cellType?: string;           // e.g. 'Mono PERC', 'TOPCon Bifacial', 'Poly'
  datasheetUrl?: string;       // link to manufacturer datasheet
}

export interface DesignSubArray {
  id: string;
  roofId: string;
  moduleSpecId: string;
  modules: DesignModule[];
  tilt: number;
  azimuth: number;
  mountHeight: number;
  rowSpacing: number;
  rowSpacingMode: 'auto' | 'manual';
  orientation: Orientation;
  tableRows: number;
  tableCols: number;
  vSpacing: number;
  hSpacing: number;
  tableSpacing: number;
  templateType: TemplateType;
  structureType: StructureType;
  mountingConfig?: MountingConfig; // NEW — optional for backward compat
  /** True when the layout came from Fill Face auto-placement. Such subarrays
   *  are re-packed automatically when orientation/spacing settings change;
   *  hand-placed subarrays keep their module positions. */
  autoFilled?: boolean;
}

// ─── Inverters & Strings ─────────────────────────────────────────────────────

export interface InverterSpec {
  id: string;
  brand: string;
  model: string;
  capacityKw: number;
  maxInputVoltage: number;
  /**
   * MPPT operating window (V) from the datasheet. Drives the min/max string
   * length: hot-weather string Vmpp must stay ≥ minMpptVoltage for the
   * inverter to track, and STC Vmpp should stay ≤ maxMpptVoltage. Optional —
   * sizing falls back to count-based minString/maxString when absent.
   */
  minMpptVoltage?: number;
  maxMpptVoltage?: number;
  /** Max usable DC input current per MPPT (A) from the datasheet. */
  maxCurrentPerMppt?: number;
  mpptCount: number;
  minString: number;
  maxString: number;
  efficiency: number;
  phase: string;
  category?: 'residential' | 'commercial' | 'utility';
  categories?: ('residential' | 'commercial' | 'utility')[];
  datasheetUrl?: string;
}

export interface DesignString {
  id: string;
  inverterPlacementId: string;
  mpptIndex: number;
  moduleIds: string[];
  wireSize?: number;
}

export interface DesignInverter {
  id: string;
  inverterSpecId: string;
  x: number;
  y: number;
  quantity: number;
  strings: DesignString[];
  elevation?: number;
  rotation?: number;
  /** How the inverter is mounted in 3D. Defaults to surface (ground/roof). */
  mountType?: 'surface' | 'wall';
  /** When wall mounted: the roof/building whose wall it is attached to. */
  roofId?: string;
  /** When wall mounted: index of the wall edge (vertex i -> i+1) of the roof polygon. */
  wallIndex?: number;
}

// ─── Dimension Lines ─────────────────────────────────────────────────────────

export interface DesignDimension {
  id: string;
  p1: Point2D;
  p2: Point2D;
}

// ─── Text Blocks ─────────────────────────────────────────────────────────────

export interface DesignTextBlock {
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  text: string;
  fontSize: number;
  color: string;
  font?: string;
  isBold?: boolean;
  isItalic?: boolean;
  shapeWidth?: number;
  shapeColor?: string;
}

// ─── Layer Settings ──────────────────────────────────────────────────────────

export interface LayerVisibility {
  arc: boolean;
  stringing: boolean;
  hCenter: boolean;
  setbackLines: boolean;
  obstructionLabels: boolean;
}

// ─── Design Defaults ─────────────────────────────────────────────────────────

export interface DesignDefaults {
  id: string;
  name: string;
  isActive: boolean;
  moduleSpecId: string;
  templateType: TemplateType;
  structureType: StructureType;
  tilt: number;
  azimuth: number;
  mountHeight: number;
  rowSpacingMode: 'auto' | 'manual';
  rowSpacing: number;
  vSpacing: number;
  hSpacing: number;
  tableRows: number;
  tableCols: number;
  orientation: Orientation;
  cylinderDefaultHeight: number;
  handrailDefaultHeight: number;
  setbackDefault: number;
  degradationRate: number;
  systemLosses: number;
  monofacialMode: boolean;
}

// ─── Solar Access ────────────────────────────────────────────────────────────

export type SolarAccessErrorType = 'timeout' | 'authentication_failure' | 'backend_unavailable' | 'invalid_response';

export interface SolarAccessError {
  type: SolarAccessErrorType;
  message: string;
  statusCode?: number;
}

export type SolarAccessData = Record<string, number>;

export type SolarAccessResult = 
  | { success: true; data: SolarAccessData }
  | { success: false; error: SolarAccessError };

export interface EarthingConfig {
  soilResistivityOm: number;
  faultCurrentKa: number;
  faultDurationS: number;
  electrodeType: 'gi' | 'copper';
  electrodeLengthM: number;
  electrodeDiameterMm: number;
  surfaceLayerType: 'none' | 'concrete' | 'gravel';
  surfaceLayerResistivityOm: number;
  surfaceLayerThicknessM: number;
}

export interface LightningConfig {
  thunderstormDaysPerYear: number;
  lpsClass: 'I' | 'II' | 'III' | 'IV';
  mastHeightM: number;
  protectionAngleMode: boolean;
}

export interface MvConfig {
  voltageGradeKv: 11 | 33;
  gridFaultLevelMva: number;
  transformerOverloadMarginPct: number;
  transformerZPct: number;
  relayTmsOc: number;
  relayTmsEf: number;
  relayPlugSettingOcPct: number;
  relayPlugSettingEfPct: number;
}

export interface CivilConfig {
  rainfallIntensityMmHr: number;
  roadWidthM: number;
  fenceHeightM: number;
  controlRoomX: number;
  controlRoomY: number;
  controlRoomWidth: number;
  controlRoomLength: number;
  upsAutonomyHours?: number;
  upsBatteryVoltage?: number;
  waterLitersPerModule?: number;
  cleaningCyclesPerYear?: number;
}

export interface DocControl {
  designedBy: string;
  checkedBy: string;
  approvedBy: string;
  projectNumber: string;
  drawingPrefix: string;
  startDrawingNo: number;
}

// ─── Full Design State ──────────────────────────────────────────────────────

export interface DesignData {
  roofs: DesignRoof[];
  obstructions: DesignObstruction[];
  subArrays: DesignSubArray[];
  inverters: DesignInverter[];
  dimensions: DesignDimension[];
  textBlocks: DesignTextBlock[];
  solarAccess: SolarAccessData;
  elevationMarkers: DesignElevationMarker[];
  earthingConfig?: EarthingConfig;
  lightningConfig?: LightningConfig;
  mvConfig?: MvConfig;
  civilConfig?: CivilConfig;
  docControl?: DocControl;
}

// ─── Clipboard ───────────────────────────────────────────────────────────────

export interface ClipboardItem {
  type: 'module' | 'obstruction' | 'textBlock' | 'subArray';
  data: any;
  originalPosition: Point2D;
}
