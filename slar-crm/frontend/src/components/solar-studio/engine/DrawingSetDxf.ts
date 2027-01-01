// =============================================================================
// Multi-Sheet Engineering Drawing Set (DXF)
//
// Composes a complete 6-sheet EPC-grade engineering drawing package:
//   Sheet 1: DRAWING REGISTER, GENERAL NOTES & LEGEND
//   Sheet 2: CIVIL SITE PLAN & DRAINAGE LAYOUT
//   Sheet 3: SOLAR ARRAY GENERAL ARRANGEMENT (GA)
//   Sheet 4: EARTHING SYSTEM LAYOUT & TRENCH DETAIL
//   Sheet 5: LIGHTNING PROTECTION SYSTEM (LPS) LAYOUT
//   Sheet 6: MOUNTING BENT ELEVATION & DETAILS
// =============================================================================

import { DxfWriter } from './DxfWriter';
import { registerPlanLayers, drawPlanInto, type LayoutDxfOptions } from './LayoutDxfExport';
import { calculateEarthingDesign } from './EarthingDesignEngine';
import { calculateLightningProtection } from './LightningProtectionEngine';
import { calculateCivilSite } from './CivilSiteEngine';
import { getEffectiveInverters, getInverterUnitCount } from '../store/designStore';

const EXTRA_LAYERS = [
  { name: 'VIEW_FRAME', color: 7 },         // White/Black
  { name: 'VIEW_TITLE', color: 7 },         // White/Black
  { name: 'CIVIL_FENCE', color: 7 },        // White
  { name: 'CIVIL_ROAD', color: 8 },         // Grey
  { name: 'CIVIL_CONTROL_ROOM', color: 1 }, // Red
  { name: 'EARTH_GRID', color: 3 },         // Green
  { name: 'LIGHTNING_MAST', color: 6 },     // Magenta
  { name: 'TRENCH_DETAIL', color: 2 },      // Yellow
  { name: 'ELEVATION', color: 7 },
  { name: 'GROUND_LINE', color: 8 },
  { name: 'SECTION_DETAIL', color: 4 },     // Cyan
  { name: 'SCADA_BOX', color: 4 },
  { name: 'SCADA_FIBER', color: 1 },
  { name: 'SCADA_MODBUS', color: 2 },
  { name: 'SCADA_TEXT', color: 7 },
];

interface Pt { x: number; y: number; }

export interface DrawingSetInput extends LayoutDxfOptions {
  tiltDeg: number;
  groundClearanceM: number;
  moduleLengthM: number;
  tableDepthM: number;
  structureType: string;
  embedmentM?: number;
}

export function exportDrawingSetDxf(store: any, opts: DrawingSetInput): string {
  const dxf = new DxfWriter();
  registerPlanLayers(dxf);
  for (const l of EXTRA_LAYERS) dxf.addLayer(l.name, l.color);

  const px = opts.pxPerMeter || 25;
  const bbox = getDesignBbox(store, px);
  const planWidthM = bbox.maxX - bbox.minX;
  const planHeightM = bbox.maxY - bbox.minY;

  // Define uniform sheet dimensions based on plan size
  const w_sheet = Math.max(45, planWidthM + 12);
  const h_sheet = Math.max(32, planHeightM + 12);
  const gap = 12;

  // Retrieve configurations or fallbacks
  const docControl = store.docControl || {
    designedBy: 'Engineer',
    checkedBy: 'Senior Eng',
    approvedBy: 'Head Eng',
    projectNumber: 'PRJ-001',
    drawingPrefix: 'SLD-GA',
    startDrawingNo: 1,
  };

  const civilConfig = store.civilConfig || {
    rainfallIntensityMmHr: 50,
    roadWidthM: 4.0,
    fenceHeightM: 2.0,
    controlRoomX: 0,
    controlRoomY: 0,
    controlRoomWidth: 6,
    controlRoomLength: 8,
  };

  const earthingConfig = store.earthingConfig || {
    soilResistivityOm: 100,
    faultCurrentKa: 10,
    faultDurationS: 1.0,
    electrodeType: 'gi',
    electrodeLengthM: 3.0,
    electrodeDiameterMm: 17.2,
    surfaceLayerType: 'gravel',
    surfaceLayerResistivityOm: 2500,
    surfaceLayerThicknessM: 0.1,
  };

  const lightningConfig = store.lightningConfig || {
    thunderstormDaysPerYear: 40,
    lpsClass: 'III',
    mastHeightM: 5.0,
    protectionAngleMode: false,
  };

  // Run intermediate calculations to display in drawing notes
  const siteAreaM2 = Math.max(1200, planWidthM * planHeightM * 1.1);
  const sitePerimeterM = (planWidthM + planHeightM) * 2;
  const effectiveInverters = getEffectiveInverters(store.inverters || [], store.subArrays || [], store.projectConfig);
  const inverterCountForSizing = Math.max(1, getInverterUnitCount(effectiveInverters));
  const rodCount = 4 + inverterCountForSizing * 2;

  const earthCalc = calculateEarthingDesign(earthingConfig, siteAreaM2, sitePerimeterM, sitePerimeterM * 1.2, rodCount, store.mvConfig ? 1.0 : 5.0);
  const lightningCalc = calculateLightningProtection(lightningConfig, Math.sqrt(siteAreaM2), Math.sqrt(siteAreaM2), 8.0);
  const civilCalc = calculateCivilSite(civilConfig, siteAreaM2, sitePerimeterM, inverterCountForSizing);

  // Layout plan offsets to center them in the sheets
  const getCenterOffset = (ox_sheet: number, oy_sheet: number) => {
    const ox = ox_sheet - bbox.minX + 6;
    const oy = oy_sheet + bbox.maxY + 6;
    return { ox, oy };
  };

  // =========================================================================
  // SHEET 1: DRAWING REGISTER, NOTES & LEGEND
  // =========================================================================
  const s1x = 0, s1y = 0;
  drawSheetBorder(dxf, s1x, s1y, w_sheet, h_sheet, 'Drawing Register, Notes & Legend', '01', store, docControl);
  drawSheet1Content(dxf, s1x + 3, s1y + h_sheet - 3, w_sheet - 6, docControl);

  // =========================================================================
  // SHEET 2: CIVIL SITE PLAN & DRAINAGE LAYOUT
  // =========================================================================
  const s2x = w_sheet + gap, s2y = 0;
  drawSheetBorder(dxf, s2x, s2y, w_sheet, h_sheet, 'Civil Site Plan & Drainage Layout', '02', store, docControl);
  const offS2 = getCenterOffset(s2x, s2y);
  drawCivilLayout(dxf, store, opts, offS2.ox, offS2.oy, bbox, civilConfig, civilCalc);

  // =========================================================================
  // SHEET 3: SOLAR ARRAY GENERAL ARRANGEMENT (GA)
  // =========================================================================
  const s3x = 2 * (w_sheet + gap), s3y = 0;
  drawSheetBorder(dxf, s3x, s3y, w_sheet, h_sheet, 'Solar Array General Arrangement', '03', store, docControl);
  const offS3 = getCenterOffset(s3x, s3y);
  drawPlanInto(dxf, store, opts, offS3.ox, offS3.oy);
  // Add a North arrow on Sheet 3
  dxf.line('NORTH_ARROW', { x: s3x + w_sheet - 4, y: s3y + h_sheet - 5 }, { x: s3x + w_sheet - 4, y: s3y + h_sheet - 2 });
  dxf.line('NORTH_ARROW', { x: s3x + w_sheet - 4.5, y: s3y + h_sheet - 3 }, { x: s3x + w_sheet - 4, y: s3y + h_sheet - 2 });
  dxf.line('NORTH_ARROW', { x: s3x + w_sheet - 3.5, y: s3y + h_sheet - 3 }, { x: s3x + w_sheet - 4, y: s3y + h_sheet - 2 });
  dxf.text('NORTH_ARROW', { x: s3x + w_sheet - 4, y: s3y + h_sheet - 1.8 }, 0.45, 'N', 'center');

  // =========================================================================
  // SHEET 4: EARTHING SYSTEM LAYOUT & TRENCH DETAIL
  // =========================================================================
  const s4x = 0, s4y = -(h_sheet + gap);
  drawSheetBorder(dxf, s4x, s4y, w_sheet, h_sheet, 'Earthing System Layout & Trench Detail', '04', store, docControl);
  const offS4 = getCenterOffset(s4x, s4y);
  drawEarthingLayout(dxf, store, opts, offS4.ox, offS4.oy, bbox, s4x + 3, s4y + h_sheet - 20, earthCalc);
  drawTrenchDetail(dxf, s4x + w_sheet - 13, s4y + 5);

  // =========================================================================
  // SHEET 5: LIGHTNING PROTECTION SYSTEM (LPS) LAYOUT
  // =========================================================================
  const s5x = w_sheet + gap, s5y = -(h_sheet + gap);
  drawSheetBorder(dxf, s5x, s5y, w_sheet, h_sheet, 'Lightning Protection Layout', '05', store, docControl);
  const offS5 = getCenterOffset(s5x, s5y);
  drawLightningLayout(dxf, store, opts, offS5.ox, offS5.oy, bbox, s5x + 3, s5y + h_sheet - 20, lightningCalc);

  // =========================================================================
  // SHEET 6: MOUNTING BENT ELEVATION & DETAILS
  // =========================================================================
  const s6x = 2 * (w_sheet + gap), s6y = -(h_sheet + gap);
  drawSheetBorder(dxf, s6x, s6y, w_sheet, h_sheet, 'Mounting Structure bent & Details', '06', store, docControl);
  drawStructuralSheet(dxf, opts, s6x + 5, s6y + 5, w_sheet - 10, h_sheet - 10);

  // =========================================================================
  // SHEET 7: SCADA & COMMUNICATION TOPOLOGY
  // =========================================================================
  const s7x = 0, s7y = -2 * (h_sheet + gap);
  drawSheetBorder(dxf, s7x, s7y, w_sheet, h_sheet, 'SCADA & Communication Topology', '07', store, docControl);
  drawScadaTopology(dxf, store, s7x + 5, s7y + 5, w_sheet - 10, h_sheet - 10);

  return dxf.toDxf();
}

function getDesignBbox(store: any, px: number) {
  const roofs = store.roofs || [];
  const all = roofs.flatMap((r: any) => r.vertices || []);
  if (all.length === 0) return { minX: 0, maxX: 40, minY: 0, maxY: 30 };
  const xs = all.map((p: any) => p.x);
  const ys = all.map((p: any) => p.y);
  return {
    minX: Math.min(...xs) / px,
    maxX: Math.max(...xs) / px,
    minY: Math.min(...ys) / px,
    maxY: Math.max(...ys) / px,
  };
}

// Title block border composer
function drawSheetBorder(
  dxf: DxfWriter,
  ox: number,
  oy: number,
  w: number,
  h: number,
  title: string,
  sheetNo: string,
  store: any,
  docControl: any
) {
  // Outer border
  dxf.polyline('VIEW_FRAME', [
    { x: ox, y: oy },
    { x: ox + w, y: oy },
    { x: ox + w, y: oy + h },
    { x: ox, y: oy + h },
  ], true);

  // Inner margin border
  const margin = 0.5;
  dxf.polyline('VIEW_FRAME', [
    { x: ox + margin, y: oy + margin },
    { x: ox + w - margin, y: oy + margin },
    { x: ox + w - margin, y: oy + h - margin },
    { x: ox + margin, y: oy + h - margin },
  ], true);

  // Title Block horizontal divider
  const tbHeight = 2.0;
  dxf.line('VIEW_FRAME', 
    { x: ox + margin, y: oy + margin + tbHeight },
    { x: ox + w - margin, y: oy + margin + tbHeight }
  );

  // Vertical dividers
  const x1 = ox + margin + (w - 2 * margin) * 0.35;
  const x2 = ox + margin + (w - 2 * margin) * 0.65;
  const x3 = ox + margin + (w - 2 * margin) * 0.82;
  const y0 = oy + margin;
  const y1 = oy + margin + tbHeight;

  dxf.line('VIEW_FRAME', { x: x1, y: y0 }, { x: x1, y: y1 });
  dxf.line('VIEW_FRAME', { x: x2, y: y0 }, { x: x2, y: y1 });
  dxf.line('VIEW_FRAME', { x: x3, y: y0 }, { x: x3, y: y1 });

  // Text contents
  const prjName = store.projectName || (store.projectConfig as any)?.name || 'SOLAR PV INSTALLATION';
  const designedBy = docControl.designedBy || 'ENGINEER';
  const checkedBy = docControl.checkedBy || 'SENIOR ENG';
  const approvedBy = docControl.approvedBy || 'HEAD ENG';
  const prjNo = docControl.projectNumber || 'PRJ-001';
  const dwgPrefix = docControl.drawingPrefix || 'SLD-GA';
  
  dxf.text('VIEW_TITLE', { x: ox + margin + 0.3, y: y0 + 1.2 }, 0.35, `PROJECT: ${prjName.toUpperCase()}`, 'left');
  dxf.text('VIEW_TITLE', { x: ox + margin + 0.3, y: y0 + 0.5 }, 0.28, `LOCATION: ${store.locationData?.address?.toUpperCase() || 'INDIA'}`, 'left');

  dxf.text('VIEW_TITLE', { x: x1 + 0.3, y: y0 + 1.2 }, 0.35, `TITLE: ${title.toUpperCase()}`, 'left');
  dxf.text('VIEW_TITLE', { x: x1 + 0.3, y: y0 + 0.5 }, 0.25, `SCALE: 1:1 (MODEL SPACE)   UNITS: METRES`, 'left');

  dxf.text('VIEW_TITLE', { x: x2 + 0.2, y: y0 + 1.35 }, 0.22, `DSGN BY: ${designedBy.toUpperCase()}`, 'left');
  dxf.text('VIEW_TITLE', { x: x2 + 0.2, y: y0 + 0.85 }, 0.22, `CHKD BY: ${checkedBy.toUpperCase()}`, 'left');
  dxf.text('VIEW_TITLE', { x: x2 + 0.2, y: y0 + 0.35 }, 0.22, `APPD BY: ${approvedBy.toUpperCase()}`, 'left');

  const startNo = Number(docControl.startDrawingNo) || 1;
  const currentSheetNum = String(startNo + Number(sheetNo) - 1).padStart(2, '0');

  dxf.text('VIEW_TITLE', { x: x3 + 0.2, y: y0 + 1.2 }, 0.32, `DWG NO: ${dwgPrefix}-${currentSheetNum}`, 'left');
  dxf.text('VIEW_TITLE', { x: x3 + 0.2, y: y0 + 0.7 }, 0.25, `REV: R0`, 'left');
  dxf.text('VIEW_TITLE', { x: x3 + 0.2, y: y0 + 0.25 }, 0.25, `DATE: ${new Date().toISOString().slice(0, 10)}`, 'left');
}

function drawSheet1Content(dxf: DxfWriter, startX: number, startY: number, width: number, docControl: any) {
  const dwgPrefix = docControl.drawingPrefix || 'SLD-GA';
  const startNo = Number(docControl.startDrawingNo) || 1;
  const num = (n: number) => String(startNo + n - 1).padStart(2, '0');

  // Drawing Register Table
  dxf.text('VIEW_TITLE', { x: startX, y: startY }, 0.45, 'DRAWING REGISTER / INDEX', 'left');
  
  const colX = [startX, startX + 5, startX + 22, startX + 26];
  const rowH = 0.8;
  const rows = [
    ['DWG NO.', 'DRAWING TITLE', 'REV', 'DATE'],
    [`${dwgPrefix}-${num(1)}`, 'DRAWING INDEX, GENERAL NOTES & LEGEND', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(2)}`, 'CIVIL SITE PLAN & DRAINAGE LAYOUT', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(3)}`, 'SOLAR ARRAY GENERAL ARRANGEMENT (GA)', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(4)}`, 'EARTHING SYSTEM LAYOUT & TRENCH DETAIL', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(5)}`, 'LIGHTNING PROTECTION SYSTEM (LPS) LAYOUT', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(6)}`, 'MOUNTING STRUCTURE BENT & DETAILS', 'R0', '2026-07-09'],
    [`${dwgPrefix}-${num(7)}`, 'SCADA & COMMUNICATION TOPOLOGY DIAGRAM', 'R0', '2026-07-09'],
  ];

  rows.forEach((row, rIdx) => {
    const y = startY - 1.5 - rIdx * rowH;
    // Draw row lines
    dxf.line('VIEW_FRAME', { x: startX, y }, { x: startX + 29, y });
    row.forEach((val, cIdx) => {
      dxf.text('VIEW_TITLE', { x: colX[cIdx] + 0.2, y: y + 0.2 }, 0.28, val, 'left');
    });
  });
  dxf.line('VIEW_FRAME', { x: startX, y: startY - 1.5 - rows.length * rowH }, { x: startX + 29, y: startY - 1.5 - rows.length * rowH });
  dxf.line('VIEW_FRAME', { x: startX, y: startY - 1.5 }, { x: startX, y: startY - 1.5 - rows.length * rowH });
  dxf.line('VIEW_FRAME', { x: startX + 29, y: startY - 1.5 }, { x: startX + 29, y: startY - 1.5 - rows.length * rowH });

  // General Notes
  const noteY = startY - 8.5;
  dxf.text('VIEW_TITLE', { x: startX, y: noteY }, 0.45, 'GENERAL ENGINEERING NOTES', 'left');
  
  const notes = [
    '1. ALL DIMENSIONS ARE IN METERS AND LEVELS ARE IN METERS UNLESS OTHERWISE NOTED.',
    '2. CONTRACTOR TO VERIFY ALL SITE CONDITIONS PRIOR TO STARTING CIVIL OR ELECTRICAL WORKS.',
    '3. EARTHING SYSTEM COMPLIES WITH IS 3043-2018 AND IEEE 80-2013 SUBSTATION GROUNDING.',
    '4. ALL GROUNDING MESH CONDUCTORS SHALL BE BURIED AT A DEPTH OF 500MM BELOW FINISHED GRADE.',
    '5. MAIN CABLE TRENCH CORRIDORS SHALL HAVE MINIMUM 900MM BURIAL DEPTH WITH BRICK COVER PROTECTION.',
    '6. STRUCTURAL STEEL SHALL BE GALVANIZED ACCORDING TO IS 4759 WITH MINIMUM 80 MICRON THICKNESS.',
    '7. STORMWATER DRAINAGE CHANNELS DESIGNED FOR PEAK RAINFALL INTENSITY VIA RATIONAL METHOD.',
    '8. LIGHTNING PROTECTION DESIGN USES THE ROLLING SPHERE SHIELDING METHOD (IEC 62305-2).',
  ];

  notes.forEach((note, idx) => {
    dxf.text('VIEW_TITLE', { x: startX, y: noteY - 1.0 - idx * 0.7 }, 0.25, note, 'left');
  });

  // Legend and Abbreviations
  const legX = startX + 22;
  const legY = startY - 8.5;
  dxf.text('VIEW_TITLE', { x: legX, y: legY }, 0.45, 'LEGEND & SYMBOLS', 'left');
  
  const legends = [
    ['--- G ---', 'GI EARTH STRIP GRID'],
    ['( O )', 'CHEMICAL EARTH PIT'],
    ['*---*', 'DOWN CONDUCTOR'],
    ['[+] / [*]', 'LIGHTNING MAST / ARRESTER'],
    ['======', 'CONCRETE DRAIN CORRIDOR'],
    ['......', 'INTERNAL ROADWAY ACCESS'],
  ];

  legends.forEach((leg, idx) => {
    dxf.text('VIEW_TITLE', { x: legX, y: legY - 1.0 - idx * 0.8 }, 0.24, `${leg[0]}  :  ${leg[1]}`, 'left');
  });
}

// Sheet 2: Civil site plan
function drawCivilLayout(dxf: DxfWriter, store: any, opts: any, ox: number, oy: number, bbox: any, config: any, calc: any) {
  // Draw roofs outlines as background
  drawPlanInto(dxf, store, opts, ox, oy);

  // Outer fencing (wrap around array boundary + 4m margin)
  const offset = 4.0;
  const minX = bbox.minX + ox - offset;
  const maxX = bbox.maxX + ox + offset;
  const minY = bbox.minY + oy - offset;
  const maxY = bbox.maxY + oy + offset;

  dxf.polyline('CIVIL_FENCE', [
    { x: minX, y: minY }, { x: maxX, y: minY },
    { x: maxX, y: maxY }, { x: minX, y: maxY },
  ], true);
  
  // Fencing ticks
  dxf.text('CIVIL_FENCE', { x: minX + 2, y: minY + 0.2 }, 0.24, 'X==== SECURITY FENCE ====X', 'left');

  // Internal road running inside boundary
  const rd = config.roadWidthM || 4.0;
  dxf.polyline('CIVIL_ROAD', [
    { x: minX + rd / 2 + 0.2, y: minY + rd / 2 + 0.2 },
    { x: maxX - rd / 2 - 0.2, y: minY + rd / 2 + 0.2 },
    { x: maxX - rd / 2 - 0.2, y: maxY - rd / 2 - 0.2 },
    { x: minX + rd / 2 + 0.2, y: maxY - rd / 2 - 0.2 },
  ], true);

  // Control Room
  const crX = minX + 5;
  const crY = minY + 5;
  dxf.polyline('CIVIL_CONTROL_ROOM', [
    { x: crX, y: crY }, { x: crX + config.controlRoomLength, y: crY },
    { x: crX + config.controlRoomLength, y: crY + config.controlRoomWidth }, { x: crX, y: crY + config.controlRoomWidth },
  ], true);
  dxf.text('CIVIL_CONTROL_ROOM', { x: crX + config.controlRoomLength / 2, y: crY + config.controlRoomWidth / 2 - 0.15 }, 0.28, 'CONTROL ROOM', 'center');

  // Civil drainage channel (parallel to road, discharging outside)
  dxf.polyline('VIEW_FRAME', [
    { x: minX + 0.3, y: minY + 0.3 }, { x: maxX - 0.3, y: minY + 0.3 },
    { x: maxX - 0.3, y: maxY - 0.3 }, { x: minX + 0.3, y: maxY - 0.3 },
  ], true);
  dxf.text('VIEW_FRAME', { x: maxX - 5, y: minY + 0.5 }, 0.24, `FLOW ---> OPEN CONCRETE DRAIN`, 'right');

  // Add notes block on civil design
  const nX = ox + bbox.minX;
  const nY = oy + bbox.minY - 1.5;
  dxf.text('VIEW_TITLE', { x: nX, y: nY }, 0.35, 'CIVIL SITE CALCULATIONS', 'left');
  calc.complianceNotes.forEach((note: string, idx: number) => {
    dxf.text('VIEW_TITLE', { x: nX, y: nY - 0.5 - idx * 0.4 }, 0.22, note, 'left');
  });
}

// Sheet 4: Earthing Layout & Trench
function drawEarthingLayout(dxf: DxfWriter, store: any, opts: any, ox: number, oy: number, bbox: any, noteX: number, noteY: number, calc: any) {
  // Draw plan background
  drawPlanInto(dxf, store, opts, ox, oy);

  // Earth grid around perimeter
  const offset = 2.0;
  const minX = bbox.minX + ox - offset;
  const maxX = bbox.maxX + ox + offset;
  const minY = bbox.minY + oy - offset;
  const maxY = bbox.maxY + oy + offset;

  dxf.polyline('EARTH_GRID', [
    { x: minX, y: minY }, { x: maxX, y: minY },
    { x: maxX, y: maxY }, { x: minX, y: maxY },
  ], true);

  // Earth pits at corners (DC pits)
  const pitR = 0.4;
  const pits = [
    { x: minX, y: minY }, { x: maxX, y: minY },
    { x: maxX, y: maxY }, { x: minX, y: maxY },
  ];
  pits.forEach((p, i) => {
    dxf.circle('EARTH_GRID', p, pitR);
    dxf.text('EARTH_GRID', { x: p.x + 0.6, y: p.y - 0.1 }, 0.24, `EARTH PIT EP-DC${i + 1}`, 'left');
    // Connect to grid
    dxf.line('EARTH_GRID', p, { x: p.x + 1.2, y: p.y + 1.2 });
  });

  // AC neutral and LA pits near center/bottom
  const acPit = { x: minX + 6, y: minY };
  const laPit = { x: minX + 8, y: minY };
  dxf.circle('EARTH_GRID', acPit, pitR);
  dxf.circle('EARTH_GRID', laPit, pitR);
  dxf.text('EARTH_GRID', { x: acPit.x + 0.5, y: acPit.y - 0.5 }, 0.24, 'EP-AC NEUTRAL', 'left');
  dxf.text('EARTH_GRID', { x: laPit.x + 0.5, y: laPit.y - 1.0 }, 0.24, 'EP-LA ARRESTER', 'left');

  // Print Earthing design notes
  dxf.text('VIEW_TITLE', { x: noteX, y: noteY }, 0.35, 'EARTHING DESIGN CALCULATION REPORT (IS 3043)', 'left');
  calc.complianceNotes.forEach((note: string, idx: number) => {
    dxf.text('VIEW_TITLE', { x: noteX, y: noteY - 0.6 - idx * 0.45 }, 0.22, note, 'left');
  });
}

function drawTrenchDetail(dxf: DxfWriter, ox: number, oy: number) {
  // Typical excavation trench (600w x 900d)
  const w = 4.0; // scaled width for detailing
  const h = 6.0; // scaled depth for detailing
  
  dxf.text('VIEW_TITLE', { x: ox + w / 2, y: oy + h + 0.5 }, 0.32, 'TYPICAL CABLE TRENCH SECTION', 'center');
  
  // Trench wall
  dxf.polyline('TRENCH_DETAIL', [
    { x: ox, y: oy + h }, { x: ox, y: oy },
    { x: ox + w, y: oy }, { x: ox + w, y: oy + h },
  ]);

  // Sand cushioning bed
  dxf.line('TRENCH_DETAIL', { x: ox, y: oy + 0.8 }, { x: ox + w, y: oy + 0.8 });
  dxf.text('TRENCH_DETAIL', { x: ox + 0.2, y: oy + 0.3 }, 0.22, 'SAND CUSHIONING (75mm)', 'left');

  // Cables inside sand bed
  dxf.circle('TRENCH_DETAIL', { x: ox + 1.2, y: oy + 0.4 }, 0.15);
  dxf.circle('TRENCH_DETAIL', { x: ox + 2.0, y: oy + 0.4 }, 0.15);
  dxf.circle('TRENCH_DETAIL', { x: ox + 2.8, y: oy + 0.4 }, 0.15);
  dxf.text('TRENCH_DETAIL', { x: ox + 2.0, y: oy + 1.1 }, 0.22, 'ARMOURED POWER & CONTROL CABLES', 'center');

  // Protection tile layer
  dxf.line('TRENCH_DETAIL', { x: ox, y: oy + 1.6 }, { x: ox + w, y: oy + 1.6 });
  dxf.text('TRENCH_DETAIL', { x: ox + w - 0.2, y: oy + 1.8 }, 0.22, 'BRICK / CONCRETE PROTECTION TILES', 'right');

  // Warning tape
  dxf.line('TRENCH_DETAIL', { x: ox, y: oy + 3.5 }, { x: ox + w, y: oy + 3.5 });
  dxf.text('TRENCH_DETAIL', { x: ox + 0.2, y: oy + 3.7 }, 0.22, 'WARNING TAPE (300mm BELOW GRADE)', 'left');

  // Ground level line
  dxf.line('GROUND_LINE', { x: ox - 0.5, y: oy + h }, { x: ox + w + 0.5, y: oy + h });
  dxf.text('VIEW_TITLE', { x: ox - 0.6, y: oy + h + 0.1 }, 0.25, 'FINISHED GRADE LEVEL', 'right');
}

// Sheet 5: Lightning layout
function drawLightningLayout(dxf: DxfWriter, store: any, opts: any, ox: number, oy: number, bbox: any, noteX: number, noteY: number, calc: any) {
  // Draw plan background
  drawPlanInto(dxf, store, opts, ox, oy);

  // Place lightning masts at boundary corners
  const offset = 1.0;
  const minX = bbox.minX + ox - offset;
  const maxX = bbox.maxX + ox + offset;
  const minY = bbox.minY + oy - offset;
  const maxY = bbox.maxY + oy + offset;

  const masts = [
    { x: minX, y: minY }, { x: maxX, y: minY },
    { x: maxX, y: maxY }, { x: minX, y: maxY },
  ];

  masts.forEach((p, idx) => {
    // Draw mast symbol (circle + cross)
    dxf.circle('LIGHTNING_MAST', p, 0.5);
    dxf.line('LIGHTNING_MAST', { x: p.x - 0.7, y: p.y }, { x: p.x + 0.7, y: p.y });
    dxf.line('LIGHTNING_MAST', { x: p.x, y: p.y - 0.7 }, { x: p.x, y: p.y + 0.7 });
    dxf.text('LIGHTNING_MAST', { x: p.x + 0.6, y: p.y + 0.2 }, 0.24, `LPS MAST LM-${idx + 1} (${store.lightningConfig?.mastHeightM || 5.0}m)`, 'left');

    // Draw protection radius circle (dashed equivalent)
    dxf.circle('LIGHTNING_MAST', p, calc.protectionRadiusAtHeightM || 8.0);
    
    // Connect mast down-conductor to a dedicated LA earth pit
    const pitP = { x: p.x - 1.5, y: p.y - 1.5 };
    dxf.line('EARTH_GRID', p, pitP);
    dxf.circle('EARTH_GRID', pitP, 0.4);
    dxf.text('EARTH_GRID', { x: pitP.x - 0.5, y: pitP.y - 0.5 }, 0.20, `LA PIT`, 'right');
  });

  // Print Lightning protection design notes
  dxf.text('VIEW_TITLE', { x: noteX, y: noteY }, 0.35, 'LIGHTNING PROTECTION RISK REPORT (IS/IEC 62305)', 'left');
  calc.complianceNotes.forEach((note: string, idx: number) => {
    dxf.text('VIEW_TITLE', { x: noteX, y: noteY - 0.6 - idx * 0.45 }, 0.22, note, 'left');
  });
}

// Sheet 6: Structural Sheet containing original elevation + section details
function drawStructuralSheet(dxf: DxfWriter, opts: DrawingSetInput, ox: number, oy: number, w: number, h: number) {
  const elevOx = ox + 2;
  const elevOy = oy + 4;
  const tilt = opts.tiltDeg * Math.PI / 180;
  const run = opts.tableDepthM * Math.cos(tilt);
  const rise = opts.tableDepthM * Math.sin(tilt);
  const clear = opts.groundClearanceM;
  const embed = opts.embedmentM ?? 1.2;
  const isRoof = opts.structureType === 'flush_roof' || opts.structureType === 'elevated_roof' || opts.structureType === 'ballasted_roof';

  // --- DRAW ELEVATION VIEW ---
  // Ground line
  dxf.line('GROUND_LINE', { x: elevOx - 1, y: elevOy }, { x: elevOx + run + 2, y: elevOy });
  for (let i = 0; i <= Math.ceil(run + 2); i++) {
    dxf.line('GROUND_LINE', { x: elevOx - 1 + i, y: elevOy }, { x: elevOx - 1.3 + i, y: elevOy - 0.3 });
  }

  const frontBaseY = elevOy + clear;
  const backBaseY = elevOy + clear + rise;
  const front = { x: elevOx, y: frontBaseY };
  const back = { x: elevOx + run, y: backBaseY };

  // Posts (piles)
  dxf.line('ELEVATION', { x: elevOx, y: isRoof ? elevOy : elevOy - embed }, front);
  dxf.line('ELEVATION', { x: elevOx + run, y: isRoof ? elevOy : elevOy - embed }, back);

  // Tilted module plane
  dxf.line('ELEVATION', front, back);
  dxf.line('ELEVATION', { x: front.x, y: front.y + 0.12 }, { x: back.x, y: back.y + 0.12 });

  // Dimensioning
  dxf.text('VIEW_TITLE', { x: front.x + 1.3, y: front.y + 0.15 }, 0.28, `TILT ${opts.tiltDeg.toFixed(0)}°`, 'left');
  dxf.dimension('ELEVATION', { x: elevOx - 0.8, y: elevOy }, { x: elevOx - 0.8, y: frontBaseY }, 0, 0.3);
  
  frameView(dxf, elevOx - 2, elevOy - embed - 1, run + 5, (backBaseY - elevOy) + embed + 2.5, 'ELEVATION A-A  (bent cross-section)');

  // --- DRAW SECTION VIEW ---
  const secOx = ox + run + 10;
  const secOy = oy + 4;
  const S = 3;
  const railW = 0.08 * S, railH = 0.05 * S;
  const modT = 0.04 * S;
  const baseY = secOy + 2;

  // Post top / rafter
  dxf.line('SECTION_DETAIL', { x: secOx + 0.5, y: secOy }, { x: secOx + 0.5, y: baseY });
  dxf.line('SECTION_DETAIL', { x: secOx + 0.5 + railW, y: secOy }, { x: secOx + 0.5 + railW, y: baseY });

  // Rail
  const rx = secOx + 0.5 - railW * 0.3;
  dxf.polyline('SECTION_DETAIL', [
    { x: rx, y: baseY }, { x: rx + railW * 1.6, y: baseY },
    { x: rx + railW * 1.6, y: baseY + railH }, { x: rx, y: baseY + railH },
  ], true);

  // Module laminate
  const my = baseY + railH;
  dxf.polyline('SECTION_DETAIL', [
    { x: secOx - 0.5, y: my }, { x: secOx + 2.2, y: my },
    { x: secOx + 2.2, y: my + modT }, { x: secOx - 0.5, y: my + modT },
  ], true);

  // Mid clamp
  const cx = secOx + 0.5 + railW * 0.3;
  dxf.polyline('SECTION_DETAIL', [
    { x: cx, y: my }, { x: cx + 0.15 * S, y: my },
    { x: cx + 0.15 * S, y: my + modT + 0.06 * S }, { x: cx, y: my + modT + 0.06 * S },
  ], true);

  // Callouts
  dxf.text('VIEW_TITLE', { x: secOx + 2.35, y: my + modT }, 0.28, 'PV MODULE', 'left');
  dxf.text('VIEW_TITLE', { x: rx + railW * 1.7, y: baseY }, 0.28, 'RAIL', 'left');
  dxf.text('VIEW_TITLE', { x: cx + 0.16 * S, y: my + modT + 0.06 * S }, 0.28, 'MID CLAMP', 'left');
  dxf.text('VIEW_TITLE', { x: secOx + 0.5, y: secOy - 0.3 }, 0.28, 'POST / RAFTER', 'left');

  frameView(dxf, secOx - 1, secOy - 1, 5.5, (my + modT + 0.06 * S) - secOy + 2, 'SECTION DETAIL  (module fixing)');
}

function frameView(dxf: DxfWriter, x: number, y: number, w: number, h: number, title: string) {
  dxf.polyline('VIEW_FRAME', [
    { x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h },
  ], true);
  dxf.line('VIEW_FRAME', { x, y: y + h - 0.7 }, { x: x + w, y: y + h - 0.7 });
  dxf.text('VIEW_TITLE', { x: x + 0.2, y: y + h - 0.55 }, 0.32, title, 'left');
}

function drawScadaTopology(dxf: DxfWriter, store: any, sx: number, sy: number, width: number, height: number) {
  const layerBox = 'SCADA_BOX';
  const layerFiber = 'SCADA_FIBER';
  const layerModbus = 'SCADA_MODBUS';
  const layerText = 'SCADA_TEXT';

  const rect = (l: string, x1: number, y1: number, x2: number, y2: number) => {
    dxf.polyline(l, [
      { x: x1, y: y1 },
      { x: x2, y: y1 },
      { x: x2, y: y2 },
      { x: x1, y: y2 },
    ], true);
  };

  // 1. Draw Control Room Box (top center)
  const crW = 18;
  const crH = 7;
  const crX = sx + width / 2 - crW / 2;
  const crY = sy + height - 8;
  rect(layerBox, crX, crY, crX + crW, crY + crH);
  dxf.text(layerText, { x: crX + crW / 2, y: crY + crH - 1.2 }, 0.35, 'MAIN CONTROL ROOM SCADA STATION', 'center');
  dxf.text(layerText, { x: crX + crW / 2, y: crY + crH - 2.5 }, 0.28, 'CENTRAL SCADA SERVER / MASTER RTU', 'center');
  
  // UPS capacity
  const upsAh = store.auxSizing?.upsBatteryAh || 230;
  const upsLoad = store.auxSizing?.upsContinuousLoadW || 980;
  rect(layerBox, crX + 1, crY + 1, crX + crW - 1, crY + 3);
  dxf.text(layerText, { x: crX + crW / 2, y: crY + 1.8 }, 0.24, `UPS SYSTEM: ${upsLoad}W | BATT: ${upsAh}Ah (48V)`, 'center');

  // 2. Draw Weather Station (left side)
  const wsX = sx + 2;
  const wsY = sy + height / 2 - 2;
  const wsW = 10;
  const wsH = 4.5;
  rect(layerBox, wsX, wsY, wsX + wsW, wsY + wsH);
  dxf.text(layerText, { x: wsX + wsW / 2, y: wsY + wsH - 1.0 }, 0.28, 'MET STATION', 'center');
  dxf.text(layerText, { x: wsX + wsW / 2, y: wsY + 1.8 }, 0.20, 'PYRANOMETERS / ANEMOMETER', 'center');
  dxf.text(layerText, { x: wsX + wsW / 2, y: wsY + 0.8 }, 0.20, 'MODBUS RTU INTERFACE', 'center');

  // Connect Weather Station to SCADA Server
  dxf.line(layerModbus, { x: wsX + wsW, y: wsY + wsH / 2 }, { x: crX, y: crY + 1.5 });
  dxf.text(layerText, { x: (wsX + wsW + crX) / 2, y: (wsY + wsH / 2 + crY + 1.5) / 2 + 0.5 }, 0.18, 'RS485 MODBUS SHIELDED CABLE', 'center');

  // 3. Draw Utility Billing Metering Box (right side)
  const mbX = sx + width - 12;
  const mbY = sy + height / 2 - 2;
  const mbW = 10;
  const mbH = 4.5;
  rect(layerBox, mbX, mbY, mbX + mbW, mbY + mbH);
  dxf.text(layerText, { x: mbX + mbW / 2, y: mbY + mbH - 1.0 }, 0.28, 'METERING YARD', 'center');
  dxf.text(layerText, { x: mbX + mbW / 2, y: mbY + 1.8 }, 0.20, 'GRID ENERGY METERS', 'center');
  dxf.text(layerText, { x: mbX + mbW / 2, y: mbY + 0.8 }, 0.20, 'TELEMETRY MODEM', 'center');

  // Connect Grid Telemetry to SCADA Server
  dxf.line(layerFiber, { x: mbX, y: mbY + mbH / 2 }, { x: crX + crW, y: crY + 1.5 });
  dxf.text(layerText, { x: (mbX + crX + crW) / 2, y: (mbY + mbH / 2 + crY + 1.5) / 2 + 0.5 }, 0.18, 'FIBER OPTIC BACKBONE', 'center');

  // 4. Draw Inverter Stations (centered horizontal row)
  const invs = store.inverters || [];
  const drawCount = Math.max(2, Math.min(5, invs.length || 3));
  const spacing = (width - 24) / (drawCount - 1 || 1);
  const invW = 10;
  const invH = 5;
  const invY = sy + 6;

  const invCoords: { x: number; y: number }[] = [];

  for (let i = 0; i < drawCount; i++) {
    const invX = sx + 12 + i * spacing - invW / 2;
    rect(layerBox, invX, invY, invX + invW, invY + invH);
    dxf.text(layerText, { x: invX + invW / 2, y: invY + invH - 1.0 }, 0.28, `INVERTER ICU-${String(i+1).padStart(2, '0')}`, 'center');
    dxf.text(layerText, { x: invX + invW / 2, y: invY + 2.2 }, 0.20, 'MODBUS SLAVE CARD', 'center');
    dxf.text(layerText, { x: invX + invW / 2, y: invY + 1.0 }, 0.20, 'FO MEDIA CONVERTER', 'center');
    invCoords.push({ x: invX + invW / 2, y: invY + invH });

    // Draw String monitoring boxes below this inverter
    const smuY = invY - 4;
    const smuW = 4;
    const smuH = 2.2;
    // Left SMU
    rect(layerBox, invX + 0.5, smuY, invX + 0.5 + smuW, smuY + smuH);
    dxf.text(layerText, { x: invX + 0.5 + smuW / 2, y: smuY + smuH / 2 }, 0.18, 'SMU-01', 'center');
    dxf.line(layerModbus, { x: invX + 0.5 + smuW / 2, y: smuY + smuH }, { x: invX + 2, y: invY });

    // Right SMU
    rect(layerBox, invX + invW - 4.5, smuY, invX + invW - 4.5 + smuW, smuY + smuH);
    dxf.text(layerText, { x: invX + invW - 4.5 + smuW / 2, y: smuY + smuH / 2 }, 0.18, 'SMU-02', 'center');
    dxf.line(layerModbus, { x: invX + invW - 4.5 + smuW / 2, y: smuY + smuH }, { x: invX + invW - 2, y: invY });
  }

  // Draw fiber optic loops (ring) connecting all inverters and control room
  dxf.line(layerFiber, { x: crX + crW / 2 - 2, y: crY }, { x: invCoords[0].x, y: invCoords[0].y });
  for (let i = 0; i < drawCount - 1; i++) {
    dxf.line(layerFiber, { x: invCoords[i].x, y: invCoords[i].y }, { x: invCoords[i + 1].x, y: invCoords[i + 1].y });
  }
  dxf.line(layerFiber, { x: invCoords[drawCount - 1].x, y: invCoords[drawCount - 1].y }, { x: crX + crW / 2 + 2, y: crY });

  // Add network topology notes
  const notesX = sx + 2;
  const notesY = sy + 1.5;
  dxf.text(layerText, { x: notesX, y: notesY + 1.2 }, 0.22, 'NOTES: 1. SCADA NETWORKING CONFORMS TO IEC 60870-5-104 PROTOCOL.', 'left');
  dxf.text(layerText, { x: notesX, y: notesY + 0.6 }, 0.22, '2. FIBER RINGS ARE DOUBLE-SHEATHED SINGLE-MODE ARMORED 24-CORE CABLES.', 'left');
  dxf.text(layerText, { x: notesX, y: notesY }, 0.22, '3. UPS AUTONOMY RATING PROVIDES 4.0 HOURS STANDBY BACKUP OPERATION.', 'left');
}
