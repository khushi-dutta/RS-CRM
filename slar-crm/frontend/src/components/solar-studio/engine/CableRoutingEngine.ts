// =============================================================================
// Cable Auto-Routing & Trenching Analysis Engine
//
// 1. Auto-Routing:
//    Calculates Manhattan and Euclidean path routes between solar array strings,
//    inverters, and switchboards while respecting exclusion zones (buildings,
//    foundations, access roads). Includes sag, vertical riser, and termination
//    length allowances.
//
// 2. Trenching & Conduit Sizing (NEC Chapter 9):
//    Sizes underground PVC/HDPE conduits based on conductor cross-sectional area
//    and allowable conduit fill percentages (max 40% for 3+ cables, 53% for 1).
//    Calculates excavation volumes, sand bedding requirements, and generates
//    trenching Bill of Materials.
// =============================================================================

export interface Point2D {
  x: number;
  y: number;
}

export interface ExclusionZone {
  id: string;
  name: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CableRouteInput {
  startPoint: Point2D;
  endPoint: Point2D;
  /** Vertical drop/rise at start and end points (m, default 1.5m at string, 2.0m at inverter) */
  verticalRiserM?: number;
  /** Extra termination allowance per end (m, default 1.5m per end = 3.0m total) */
  terminationAllowanceM?: number;
  /** Routing method: 'manhattan' (orthogonal along roads/tables) or 'direct' */
  routingMethod?: 'manhattan' | 'direct';
  /** Optional exclusion bounding boxes to navigate around */
  exclusionZones?: ExclusionZone[];
}

export interface CableRouteResult {
  /** Total calculated conductor length (m) */
  totalLengthM: number;
  /** Horizontal planar path length (m) */
  horizontalLengthM: number;
  /** Vertical and termination extra length (m) */
  allowanceLengthM: number;
  /** Ordered waypoints for rendering path on site plan */
  waypoints: Point2D[];
  /** Flag indicating if path had to divert around an exclusion zone */
  didDivertAroundExclusion: boolean;
}

/**
 * Calculates optimal cable routing path and total conductor run length.
 */
export function calculateCableRoute(input: CableRouteInput): CableRouteResult {
  const method = input.routingMethod ?? 'manhattan';
  const riser = input.verticalRiserM ?? 3.5; // 1.5m start + 2.0m end
  const term = input.terminationAllowanceM ?? 3.0; // 1.5m each end
  const allowance = riser + term;

  let waypoints: Point2D[] = [input.startPoint];
  let didDivert = false;
  let horizLen = 0;

  if (method === 'manhattan') {
    // Orthogonal routing: move in X first, then Y
    const midPoint: Point2D = { x: input.endPoint.x, y: input.startPoint.y };

    // Check if horizontal segment (start to mid) or vertical segment (mid to end) crosses an exclusion zone
    if (input.exclusionZones && input.exclusionZones.length > 0) {
      for (const zone of input.exclusionZones) {
        const minXSegment = Math.min(input.startPoint.x, midPoint.x);
        const maxXSegment = Math.max(input.startPoint.x, midPoint.x);
        const horizCrosses = midPoint.y >= zone.minY && midPoint.y <= zone.maxY &&
                             Math.max(minXSegment, zone.minX) <= Math.min(maxXSegment, zone.maxX);

        const minYSegment = Math.min(midPoint.y, input.endPoint.y);
        const maxYSegment = Math.max(midPoint.y, input.endPoint.y);
        const vertCrosses = midPoint.x >= zone.minX && midPoint.x <= zone.maxX &&
                            Math.max(minYSegment, zone.minY) <= Math.min(maxYSegment, zone.maxY);

        if (horizCrosses || vertCrosses) {
          didDivert = true;
          // Divert by moving Y first, then X
          midPoint.x = input.startPoint.x;
          midPoint.y = input.endPoint.y;
          break;
        }
      }
    }

    waypoints.push(midPoint);
    waypoints.push(input.endPoint);

    horizLen = Math.abs(input.endPoint.x - input.startPoint.x) + Math.abs(input.endPoint.y - input.startPoint.y);
  } else {
    waypoints.push(input.endPoint);
    const dx = input.endPoint.x - input.startPoint.x;
    const dy = input.endPoint.y - input.startPoint.y;
    horizLen = Math.sqrt(dx * dx + dy * dy);
  }

  const totalLen = horizLen + allowance;

  return {
    totalLengthM: Math.round(totalLen * 10) / 10,
    horizontalLengthM: Math.round(horizLen * 10) / 10,
    allowanceLengthM: Math.round(allowance * 10) / 10,
    waypoints,
    didDivertAroundExclusion: didDivert,
  };
}

export interface ConductorSpec {
  name: string;
  quantity: number;
  /** Outer diameter of individual conductor including insulation (mm) */
  outerDiameterMm: number;
}

export interface TrenchingInput {
  /** Total trench length (m) */
  trenchLengthM: number;
  /** Trench depth D (mm, default 600mm for LV, 900mm for MV per NEC Table 300.5) */
  trenchDepthMm?: number;
  /** Trench width W (mm, default 300mm or 450mm for multiple conduits) */
  trenchWidthMm?: number;
  /** Conductors to install inside conduit */
  conductors: ConductorSpec[];
  /** Allowable conduit fill percentage (%, default 40% per NEC Ch.9 Table 1 for 3+ wires) */
  maxConduitFillPct?: number;
  /** Sand bedding thickness above and below conduit (mm, default 100mm each = 200mm total) */
  sandBeddingThicknessMm?: number;
}

export interface TrenchingBOMItem {
  category: string;
  description: string;
  quantity: number;
  unit: string;
}

export interface TrenchingResult {
  /** Required conduit internal diameter (mm) */
  minimumConduitDiameterMm: number;
  /** Selected standard PVC/HDPE conduit trade size (mm / inches) */
  selectedConduitTradeSize: string;
  /** Total conductor cross-sectional area (mm²) */
  totalConductorAreaMm2: number;
  /** Actual conduit fill percentage (%) */
  actualConduitFillPct: number;
  /** Total excavation earth volume (m³) */
  excavationVolumeM3: number;
  /** Required thermal sand bedding volume (m³) */
  sandBeddingVolumeM3: number;
  /** Warning tape length (m) */
  warningTapeLengthM: number;
  /** Compliance status with NEC fill limits */
  isConduitFillCompliant: boolean;
  /** Trenching Bill of Materials */
  bom: TrenchingBOMItem[];
}

/**
 * Sizes underground conduits and calculates trenching excavation volumes and BOM.
 */
export function calculateTrenchingAndConduit(input: TrenchingInput): TrenchingResult {
  const len = Math.max(0.1, input.trenchLengthM);
  const depth = input.trenchDepthMm ?? 600;
  const width = input.trenchWidthMm ?? 300;
  const maxFill = input.maxConduitFillPct ?? (input.conductors.reduce((s, c) => s + c.quantity, 0) >= 3 ? 40.0 : 53.0);
  const sandDepth = input.sandBeddingThicknessMm ?? 200;

  // Calculate total cross-sectional area of all conductors
  let totalArea = 0;
  let totalCount = 0;
  for (const c of input.conductors) {
    const r = c.outerDiameterMm / 2;
    const area = Math.PI * r * r;
    totalArea += area * c.quantity;
    totalCount += c.quantity;
  }

  // Required conduit internal area A_conduit >= TotalArea / (MaxFill / 100)
  const reqConduitArea = totalCount > 0 ? totalArea / (maxFill / 100) : 100;
  const reqDiameter = Math.sqrt((4 * reqConduitArea) / Math.PI);

  // Standard trade sizes in internal diameter (approximate mm) and label
  const tradeSizes = [
    { name: '25mm (1 inch)', idMm: 26.6 },
    { name: '32mm (1-1/4 inch)', idMm: 35.1 },
    { name: '40mm (1-1/2 inch)', idMm: 40.9 },
    { name: '50mm (2 inch)', idMm: 52.5 },
    { name: '65mm (2-1/2 inch)', idMm: 62.7 },
    { name: '80mm (3 inch)', idMm: 77.9 },
    { name: '100mm (4 inch)', idMm: 102.3 },
    { name: '125mm (5 inch)', idMm: 128.2 },
    { name: '150mm (6 inch)', idMm: 154.1 },
  ];

  let selected = tradeSizes[tradeSizes.length - 1];
  for (const ts of tradeSizes) {
    if (ts.idMm >= reqDiameter) {
      selected = ts;
      break;
    }
  }

  const actualConduitArea = Math.PI * (selected.idMm / 2) * (selected.idMm / 2);
  const actualFill = totalCount > 0 ? (totalArea / actualConduitArea) * 100 : 0;
  const isCompliant = actualFill <= maxFill;

  // Excavation volume in m^3 = (Width * Depth * Length) / 1e9
  const excavVol = (width * depth * len) / 1e6;
  // Sand bedding volume = (Width * SandDepth * Length) / 1e6
  const sandVol = (width * sandDepth * len) / 1e6;

  const bom: TrenchingBOMItem[] = [
    {
      category: 'Underground Conduit',
      description: `Schedule 40 / Schedule 80 Heavy Duty PVC Conduit (${selected.name})`,
      quantity: Math.ceil(len * 1.05), // 5% waste allowance
      unit: 'Meters',
    },
    {
      category: 'Trench Excavation & Backfill',
      description: `Machine/Manual Trench Excavation (${width}mm W x ${depth}mm D)`,
      quantity: Math.round(excavVol * 10) / 10,
      unit: 'Cubic Meters (m³)',
    },
    {
      category: 'Thermal Sand Bedding',
      description: `Clean River Sand Bedding Surrounding Conduits (${sandDepth}mm total depth)`,
      quantity: Math.round(sandVol * 10) / 10,
      unit: 'Cubic Meters (m³)',
    },
    {
      category: 'Safety & Warning',
      description: 'Underground Buried Electrical Warning Tape (High Visibility Red/Yellow)',
      quantity: Math.ceil(len),
      unit: 'Meters',
    },
  ];

  return {
    minimumConduitDiameterMm: Math.round(reqDiameter * 10) / 10,
    selectedConduitTradeSize: selected.name,
    totalConductorAreaMm2: Math.round(totalArea * 10) / 10,
    actualConduitFillPct: Math.round(actualFill * 10) / 10,
    excavationVolumeM3: Math.round(excavVol * 10) / 10,
    sandBeddingVolumeM3: Math.round(sandVol * 10) / 10,
    warningTapeLengthM: Math.ceil(len),
    isConduitFillCompliant: isCompliant,
    bom,
  };
}
