
// =============================================================================
// Panel Layout Engine — Pure TypeScript, Zero UI Dependencies
// All geometry is in METERS relative to roof center
// =============================================================================

import { shadowFreeRowSpacing } from '../solar-studio/utils/geometry';

export interface Point { x: number; y: number; }

export interface PanelPosition {
  id: number;
  x: number;       // center x in meters
  y: number;       // center y in meters
  row: number;
  col: number;
  isShaded: boolean;
  shadingPercent: number;
  stringId: number;
  sectionId?: string;
  tiltDeg?: number;
  azimuthDeg?: number;
  elevation?: number;
}

export interface PanelLayoutResult {
  panels: PanelPosition[];
  count: number;
  coveredAreaSqM: number;
  coveredAreaSqFt: number;
  layoutEfficiency: number;   // panels_area / usable_roof_area
  roofAreaSqM: number;
}

export interface LayoutInput {
  roofPolygon: Point[];
  obstructions: Point[][];
  panelWidthM: number;          // e.g. 1.134 for 580W portrait
  panelHeightM: number;         // e.g. 2.278
  tiltDeg: number;
  azimuthDeg: number;
  rowSpacingMultiplier?: number; // default 1.5
  edgeSetbackM?: number;         // default 0.5
  orientation?: 'PORTRAIT' | 'LANDSCAPE';
  maxPanelsPerString?: number;   // default 14
}

const DEG = Math.PI / 180;
const SQ_FT_PER_SQ_M = 10.7639;
const DELHI_LAT = 28.6;
const WINTER_SOLSTICE_DECLINATION = -23.45;

// ─── Geometry Helpers ────────────────────────────────────────────────────────

/** Shoelace formula for polygon area in m² */
export function shoelaceAreaM2(polygon: Point[]): number {
  let area = 0;
  const n = polygon.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += polygon[i].x * polygon[j].y;
    area -= polygon[j].x * polygon[i].y;
  }
  return Math.abs(area) / 2;
}

/** Convert lat/lng polygon to meters using equirectangular projection relative to a given center */
export function latlngToMeters(
  polygon: { lat: number; lng: number }[],
  center?: { lat: number; lng: number }
): Point[] {
  if (polygon.length === 0) return [];
  const centerLat = center ? center.lat : polygon.reduce((s, p) => s + p.lat, 0) / polygon.length;
  const centerLng = center ? center.lng : polygon.reduce((s, p) => s + p.lng, 0) / polygon.length;
  const latM = 111320;
  const lngM = 111320 * Math.cos(centerLat * DEG);
  return polygon.map(p => ({
    x: (p.lng - centerLng) * lngM,
    y: (p.lat - centerLat) * latM,
  }));
}

/** Ray-casting point-in-polygon test */
export function pointInPolygon(pt: Point, polygon: Point[]): boolean {
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;
    const intersects = ((yi > pt.y) !== (yj > pt.y)) &&
      (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function doLineSegmentsIntersect(p1: Point, q1: Point, p2: Point, q2: Point): boolean {
  const orientation = (p: Point, q: Point, r: Point) => {
    const val = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
    if (Math.abs(val) < 1e-6) return 0;
    return (val > 0) ? 1 : 2;
  };
  const onSegment = (p: Point, q: Point, r: Point) => {
    return q.x <= Math.max(p.x, r.x) && q.x >= Math.min(p.x, r.x) &&
           q.y <= Math.max(p.y, r.y) && q.y >= Math.min(p.y, r.y);
  };
  const o1 = orientation(p1, q1, p2);
  const o2 = orientation(p1, q1, q2);
  const o3 = orientation(p2, q2, p1);
  const o4 = orientation(p2, q2, q1);

  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

function rectIntersectsPolygonEdges(cx: number, cy: number, hw: number, hh: number, polygon: Point[]): boolean {
  const corners: Point[] = [
    { x: cx - hw, y: cy - hh }, { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh }, { x: cx - hw, y: cy + hh },
  ];
  for (let i = 0; i < 4; i++) {
    const p1 = corners[i], q1 = corners[(i + 1) % 4];
    for (let j = 0; j < polygon.length; j++) {
      const p2 = polygon[j], q2 = polygon[(j + 1) % polygon.length];
      if (doLineSegmentsIntersect(p1, q1, p2, q2)) return true;
    }
  }
  return false;
}

/** Check if a rectangle (defined by center + half-extents) is fully inside polygon and not in obstructions */
function rectFullyInPolygon(cx: number, cy: number, hw: number, hh: number, polygon: Point[]): boolean {
  const corners: Point[] = [
    { x: cx - hw, y: cy - hh }, { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh }, { x: cx - hw, y: cy + hh },
  ];
  if (!corners.every(c => pointInPolygon(c, polygon))) return false;
  if (rectIntersectsPolygonEdges(cx, cy, hw, hh, polygon)) return false;
  return true;
}

function rectOverlapsPolygon(cx: number, cy: number, hw: number, hh: number, polygon: Point[]): boolean {
  const corners: Point[] = [
    { x: cx - hw, y: cy - hh }, { x: cx + hw, y: cy - hh },
    { x: cx + hw, y: cy + hh }, { x: cx - hw, y: cy + hh },
  ];
  if (corners.some(c => pointInPolygon(c, polygon))) return true;
  if (polygon.some(p => p.x >= cx - hw && p.x <= cx + hw && p.y >= cy - hh && p.y <= cy + hh)) return true;
  if (rectIntersectsPolygonEdges(cx, cy, hw, hh, polygon)) return true;
  return false;
}

/**
 * Instead of polygon inset (which fails for irregular shapes), we check that a
 * panel with EXPANDED half-extents (hw + setback, hh + setback) fully lies inside
 * the roof polygon. This is equivalent to requiring setback clearance on all sides.
 */
function rectFullyInPolygonWithSetback(
  cx: number, cy: number, hw: number, hh: number,
  polygon: Point[], setbackM: number
): boolean {
  const ehw = hw + setbackM;
  const ehh = hh + setbackM;
  return rectFullyInPolygon(cx, cy, ehw, ehh, polygon);
}

/** Rotate a point by angle (radians) */
function rotatePoint(p: Point, angle: number): Point {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
}

// ─── Solar Geometry ──────────────────────────────────────────────────────────

/** Calculate sun elevation angle in degrees for Delhi winter solstice noon */
export function winterSolsticeElevation(latDeg: number = DELHI_LAT): number {
  const dec = WINTER_SOLSTICE_DECLINATION;
  const lat = latDeg * DEG;
  const decRad = dec * DEG;
  // At solar noon, hour angle = 0
  const sinElev = Math.sin(lat) * Math.sin(decRad) + Math.cos(lat) * Math.cos(decRad);
  return Math.asin(sinElev) / DEG;
}

/**
 * Shadow-free row spacing between panel rows. Delegates to the SINGLE canonical
 * `geometry.shadowFreeRowSpacing`, which uses the industry-standard 9 am–3 pm
 * winter-solstice window. This previously used solar NOON, which gives the
 * highest sun angle and therefore the SMALLEST spacing — under-spacing rows and
 * allowing winter morning/evening inter-row shading. Both modules now share one
 * standard. `latDeg` defaults to Delhi to preserve the existing call signature.
 */
export function shadowFreeRowSpacingM(panelHeightM: number, tiltDeg: number, latDeg: number = DELHI_LAT): number {
  return shadowFreeRowSpacing(panelHeightM, tiltDeg, latDeg);
}

// ─── Sun Position ────────────────────────────────────────────────────────────

export interface SunPosition {
  elevationDeg: number;
  azimuthDeg: number;
}

export function calculateSunPosition(
  date: Date,
  hourDecimal: number,
  latDeg: number = DELHI_LAT,
  lngDeg?: number,
  utcOffsetHours: number = 5.5,
): SunPosition {
  const startOfYear = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date.getTime() - startOfYear.getTime()) / 86400000);

  const declination = 23.45 * Math.sin(((360 / 365) * (dayOfYear - 81)) * DEG);

  // Convert clock-hour input to solar (apparent) time. Without this, the sun's
  // computed position at "8 AM" is anchored to the timezone's standard meridian
  // regardless of the actual site longitude, causing systematic azimuth /
  // elevation errors (~21 min for Delhi on IST).
  //
  // The standard meridian comes from the timezone's UTC offset (LSTM =
  // 15° × offset), NOT from rounding the longitude — half-hour zones like IST
  // (UTC+5:30 → 82.5°E) would otherwise get the wrong meridian and even the
  // wrong correction sign. Default offset is IST; pass the site's own offset
  // for non-Indian projects.
  // Equation of time (minutes): 9.87·sin(2B) − 7.53·cos(B) − 1.5·sin(B),
  // B = 360/365·(dayOfYear − 81)°. Then:
  //   solarHour = clockHour + (lng − stdMeridian)/15 + EoT/60
  let solarHour = hourDecimal;
  if (lngDeg !== undefined) {
    const stdMeridian = utcOffsetHours * 15;
    const B = (360 / 365) * (dayOfYear - 81) * DEG;
    const eotMin = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);
    solarHour = hourDecimal + (lngDeg - stdMeridian) / 15 + eotMin / 60;
  }

  const hourAngle = 15 * (solarHour - 12);

  const lat = latDeg * DEG;
  const dec = declination * DEG;
  const ha = hourAngle * DEG;

  const sinElev = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const elevRad = Math.asin(sinElev);

  const cosAz = (Math.sin(dec) - Math.sin(lat) * sinElev) / (Math.cos(lat) * Math.cos(elevRad));
  const azRad = Math.acos(Math.max(-1, Math.min(1, cosAz)));

  return {
    elevationDeg: elevRad / DEG,
    azimuthDeg: hourAngle < 0 ? azRad / DEG : 360 - azRad / DEG,
  };
}

// ─── Main Layout Generator ───────────────────────────────────────────────────

export function generatePanelLayout(input: LayoutInput): PanelLayoutResult {
  const {
    roofPolygon,
    obstructions,
    tiltDeg,
    azimuthDeg,
    rowSpacingMultiplier = 1.5,
    edgeSetbackM = 0.5,
    orientation = 'PORTRAIT',
    maxPanelsPerString = 14,
  } = input;

  let { panelWidthM, panelHeightM } = input;

  // Swap dimensions for landscape orientation
  if (orientation === 'LANDSCAPE') {
    [panelWidthM, panelHeightM] = [panelHeightM, panelWidthM];
  }

  const roofAreaSqM = shoelaceAreaM2(roofPolygon);

  if (roofPolygon.length < 3) {
    return { panels: [], count: 0, coveredAreaSqM: 0, coveredAreaSqFt: 0, layoutEfficiency: 0, roofAreaSqM };
  }

  // Step 1: Rotate coordinate system to align with azimuth (north = 0, south = 180)
  // Panels face azimuth, so we rotate grid to that direction
  const rotAngle = -(azimuthDeg - 180) * DEG;
  const rotatedPoly = roofPolygon.map(p => rotatePoint(p, rotAngle));
  // Expand obstruction polygons by 0.3 m clearance margin in rotated frame
  const OBS_CLEARANCE = 0.3;
  const rotatedObstructions = obstructions.map(obs => {
    const rObs = obs.map(p => rotatePoint(p, rotAngle));
    // Compute centroid
    const cx = rObs.reduce((s, p) => s + p.x, 0) / rObs.length;
    const cy = rObs.reduce((s, p) => s + p.y, 0) / rObs.length;
    // Expand each vertex away from centroid by clearance
    return rObs.map(p => {
      const dx = p.x - cx, dy = p.y - cy;
      const len = Math.hypot(dx, dy);
      if (len < 1e-9) return p;
      return { x: p.x + (dx / len) * OBS_CLEARANCE, y: p.y + (dy / len) * OBS_CLEARANCE };
    });
  });

  // Step 2: Find bounding box of rotated polygon (shrunk by setback for grid start)
  const xs = rotatedPoly.map(p => p.x);
  const ys = rotatedPoly.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);

  // Step 3: Calculate row spacing (with shadow clearance)
  const rowSpacing = Math.max(shadowFreeRowSpacingM(panelHeightM, tiltDeg), panelHeightM * rowSpacingMultiplier);
  const colSpacing = panelWidthM + 0.02; // ~2cm gap between columns

  // Step 4: Grid fill
  const panels: PanelPosition[] = [];
  let panelId = 0;
  let stringId = 0;
  let panelsInCurrentString = 0;

  const hw = panelWidthM / 2;
  const hh = panelHeightM / 2;

  let row = 0;
  for (let cy = minY + hh; cy + hh <= maxY; cy += rowSpacing) {
    let col = 0;
    for (let cx = minX + hw; cx + hw <= maxX; cx += colSpacing) {
      const rotatedCenter: Point = { x: cx, y: cy };

      // Check panel (+ setback margin) fully fits inside roof polygon
      if (!rectFullyInPolygonWithSetback(cx, cy, hw, hh, rotatedPoly, edgeSetbackM)) {
        col++;
        continue;
      }

      // Check it doesn't overlap any obstruction (already expanded by clearance)
      const blocked = rotatedObstructions.some(obs =>
        rectOverlapsPolygon(cx, cy, hw, hh, obs)
      );
      if (blocked) {
        col++;
        continue;
      }

      // Assign to string
      if (panelsInCurrentString >= maxPanelsPerString) {
        stringId++;
        panelsInCurrentString = 0;
      }

      // Rotate center back to original frame
      const origCenter = rotatePoint(rotatedCenter, -rotAngle);

      panels.push({
        id: panelId++,
        x: origCenter.x,
        y: origCenter.y,
        row,
        col,
        isShaded: false,
        shadingPercent: 0,
        stringId,
      });

      panelsInCurrentString++;
      col++;
    }
    row++;
  }

  const panelAreaM2 = panelWidthM * panelHeightM;
  const coveredAreaSqM = panels.length * panelAreaM2;

  return {
    panels,
    count: panels.length,
    coveredAreaSqM,
    coveredAreaSqFt: coveredAreaSqM * SQ_FT_PER_SQ_M,
    layoutEfficiency: roofAreaSqM > 0 ? coveredAreaSqM / roofAreaSqM : 0,
    roofAreaSqM,
  };
}

/** Compute per-panel hourly shading percentage for a given site and date */
export function computeShadingAnalysis(
  panels: PanelPosition[],
  obstructions: Point[][],
  _tiltDeg: number,
  date: Date = new Date(),
  latDeg: number = DELHI_LAT,
  lngDeg?: number,
  utcOffsetHours: number = 5.5,
): PanelPosition[] {
  const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16]; // 8am–4pm
  const result = panels.map(p => ({ ...p }));

  for (const panel of result) {
    let shadedCount = 0;

    for (const hour of hours) {
      const sun = calculateSunPosition(date, hour, latDeg, lngDeg, utcOffsetHours);
      if (sun.elevationDeg <= 0) continue;

      // Project shadow from each obstruction
      const shadowLength = Math.tan((90 - sun.elevationDeg) * DEG);
      const shadowDir = { x: Math.sin(sun.azimuthDeg * DEG), y: Math.cos(sun.azimuthDeg * DEG) };

      for (const obs of obstructions) {
        // Simple shadow check: if panel is in the projected shadow cone of obstruction
        // Assume default obstruction height of 1.5 meters for realistic shadow casting (e.g. water tanks, AC units)
        const DEFAULT_OBS_HEIGHT = 1.5;
        const obsCenter = { x: obs.reduce((s, p) => s + p.x, 0) / obs.length, y: obs.reduce((s, p) => s + p.y, 0) / obs.length };
        const shadowTip = { x: obsCenter.x - shadowDir.x * shadowLength * DEFAULT_OBS_HEIGHT, y: obsCenter.y - shadowDir.y * shadowLength * DEFAULT_OBS_HEIGHT };
        const dx = panel.x - obsCenter.x, dy = panel.y - obsCenter.y;
        const shadowDx = shadowTip.x - obsCenter.x, shadowDy = shadowTip.y - obsCenter.y;
        const shadowLen = Math.hypot(shadowDx, shadowDy);
        if (shadowLen < 0.01) continue;
        const proj = (dx * shadowDx + dy * shadowDy) / (shadowLen * shadowLen);
        if (proj > 0 && proj < 1) {
          const perpDist = Math.abs(dx * shadowDy / shadowLen - dy * shadowDx / shadowLen);
          if (perpDist < 2.0) { shadedCount++; break; }
        }
      }
    }

    panel.shadingPercent = Math.round((shadedCount / hours.length) * 100);
    panel.isShaded = panel.shadingPercent > 10;
  }

  return result;
}
