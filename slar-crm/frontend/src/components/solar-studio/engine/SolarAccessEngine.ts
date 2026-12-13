// =============================================================================
// Solar Access Engine — Per-module solar access calculation
// =============================================================================

import type { SolarAccessResult, DesignObstruction, Point2D } from '../store/types';
import { pointInPolygon } from '../utils/geometry';

const DEG = Math.PI / 180;

interface SunPos { elevation: number; azimuth: number; }

function calcSunPosition(dayOfYear: number, hour: number, latDeg: number): SunPos {
  const declination = 23.45 * Math.sin(((360 / 365) * (284 + dayOfYear)) * DEG);
  const hourAngle = 15 * (hour - 12);
  const lat = latDeg * DEG;
  const dec = declination * DEG;
  const ha = hourAngle * DEG;

  const sinElev = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const elev = Math.asin(Math.max(-1, Math.min(1, sinElev)));

  const cosAz = (Math.sin(dec) - Math.sin(lat) * sinElev) / (Math.cos(lat) * Math.cos(elev));
  const az = Math.acos(Math.max(-1, Math.min(1, cosAz)));

  return {
    elevation: elev / DEG,
    azimuth: hourAngle < 0 ? az / DEG : 360 - az / DEG,
  };
}

function shadowDirection(azimuthDeg: number): Point2D {
  const azimuthRad = azimuthDeg * DEG;
  return {
    x: -Math.sin(azimuthRad),
    y: Math.cos(azimuthRad),
  };
}

function obstructionRadiusPx(obs: DesignObstruction, pxPerMeter: number): number {
  if (obs.type === 'cylinder') return obs.radius ?? 15;
  if (obs.type === 'tree') return (obs.crownRadius || 2.5) * pxPerMeter;
  return 0.75 * pxPerMeter;
}

function obstructionHeightM(obs: DesignObstruction): number {
  if (obs.type === 'tree') return (obs.trunkHeight || 3) + (obs.crownHeight || 4);
  return obs.height || 1.5;
}

function obstructionCenter(obs: DesignObstruction): Point2D {
  if (obs.center) return obs.center;
  const vertices = obs.vertices || [];
  return {
    x: vertices.reduce((sum, v) => sum + v.x, 0) / Math.max(vertices.length, 1),
    y: vertices.reduce((sum, v) => sum + v.y, 0) / Math.max(vertices.length, 1),
  };
}

function projectedShadowPolygon(obs: DesignObstruction, dir: Point2D, lengthPx: number, pxPerMeter: number): Point2D[] {
  if (lengthPx <= 0) return [];

  if ((obs.type === 'cylinder' || obs.type === 'tree') && obs.center) {
    const radius = obstructionRadiusPx(obs, pxPerMeter);
    const perp = { x: -dir.y, y: dir.x };
    const left = { x: obs.center.x + perp.x * radius, y: obs.center.y + perp.y * radius };
    const right = { x: obs.center.x - perp.x * radius, y: obs.center.y - perp.y * radius };
    return [
      left,
      { x: left.x + dir.x * lengthPx, y: left.y + dir.y * lengthPx },
      { x: right.x + dir.x * lengthPx, y: right.y + dir.y * lengthPx },
      right,
    ];
  }

  if (obs.vertices.length >= 2) {
    return [
      ...obs.vertices,
      ...[...obs.vertices].reverse().map(v => ({
        x: v.x + dir.x * lengthPx,
        y: v.y + dir.y * lengthPx,
      })),
    ];
  }

  const center = obstructionCenter(obs);
  return [
    center,
    { x: center.x + dir.x * lengthPx, y: center.y + dir.y * lengthPx },
  ];
}

function pointNearShadowAxis(point: Point2D, obs: DesignObstruction, dir: Point2D, lengthPx: number, pxPerMeter: number): boolean {
  const center = obstructionCenter(obs);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const along = dx * dir.x + dy * dir.y;
  if (along < 0 || along > lengthPx) return false;

  const perpDist = Math.abs(dx * dir.y - dy * dir.x);
  return perpDist <= obstructionRadiusPx(obs, pxPerMeter);
}

function isPointShaded(point: Point2D, obs: DesignObstruction, sun: SunPos, pxPerMeter: number): boolean {
  const elevationRad = sun.elevation * DEG;
  const lengthPx = (obstructionHeightM(obs) * pxPerMeter) / Math.tan(elevationRad);
  if (!Number.isFinite(lengthPx) || lengthPx <= 0) return false;

  const dir = shadowDirection(sun.azimuth);
  if (obs.type === 'cylinder' || obs.type === 'tree' || obs.vertices.length < 3) {
    return pointNearShadowAxis(point, obs, dir, lengthPx, pxPerMeter);
  }

  const polygon = projectedShadowPolygon(obs, dir, lengthPx, pxPerMeter);
  return polygon.length >= 3 && pointInPolygon(point, polygon);
}

function rgbStopGradient(value: number, stops: number[][]): string {
  const t = Math.max(0, Math.min(1, value));
  const seg = t * (stops.length - 1);
  const i = Math.min(Math.floor(seg), stops.length - 2);
  const f = seg - i;
  const [r1, g1, b1] = stops[i];
  const [r2, g2, b2] = stops[i + 1];
  const r = Math.round(r1 + (r2 - r1) * f);
  const g = Math.round(g1 + (g2 - g1) * f);
  const b = Math.round(b1 + (b2 - b1) * f);
  return `rgb(${r},${g},${b})`;
}

// Monthly GHI weights for Delhi (kWh/m²/day)
const MONTHLY_GHI = [3.5, 4.2, 5.1, 5.8, 6.2, 6.0, 4.8, 4.5, 5.2, 5.5, 4.5, 3.8];

/**
 * Calculate solar access for each module via the Python pvlib backend.
 * Uses NREL SPA for highly accurate authoritative calculations.
 */
export async function calculateSolarAccessBackend(
  modules: { id: string; x: number; y: number }[],
  obstructions: DesignObstruction[],
  latDeg: number,
  lngDeg: number,
  pxPerMeter: number,
): Promise<SolarAccessResult> {
  try {
    const token = localStorage.getItem('token');
    const response = await fetch('/api/solar-engine/shading-report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { 'Authorization': `Bearer ${token}` } : {})
      },
      body: JSON.stringify({
        panels: modules.map((m, i) => ({
          id: i,
          cx: m.x / pxPerMeter,
          cy: 0,
          cz: m.y / pxPerMeter,
          widthM: 1.1,
          heightM: 2.2,
          tiltDeg: 15,
          azimuthDeg: 180,
          stringId: 0
        })),
        roofTiltDeg: 0,
        roofAzimuthDeg: 180,
        obstructions: obstructions.map(o => {
          let basePolygon: Point2D[] = [];
          if (o.type === 'cylinder' || o.type === 'tree') {
            const r = (o.radius || o.crownRadius || 2) * pxPerMeter;
            const cx = o.center?.x || 0;
            const cy = o.center?.y || 0;
            basePolygon = [
              { x: (cx - r)/pxPerMeter, y: (cy - r)/pxPerMeter },
              { x: (cx + r)/pxPerMeter, y: (cy - r)/pxPerMeter },
              { x: (cx + r)/pxPerMeter, y: (cy + r)/pxPerMeter },
              { x: (cx - r)/pxPerMeter, y: (cy + r)/pxPerMeter }
            ];
          } else if (o.vertices && o.vertices.length >= 3) {
            basePolygon = o.vertices.map(v => ({ x: v.x/pxPerMeter, y: v.y/pxPerMeter }));
          } else {
             const cx = o.center?.x || 0;
             const cy = o.center?.y || 0;
             basePolygon = [ { x: cx/pxPerMeter, y: cy/pxPerMeter } ];
          }
          return {
            basePolygon,
            heightM: obstructionHeightM(o)
          };
        }),
        lat: latDeg,
        lng: lngDeg
      })
    });

    if (!response.ok) {
      console.warn('Shading API failed, returning 100% access. Status:', response.status);
      const res: SolarAccessResult = {};
      modules.forEach(m => res[m.id] = 100);
      return res;
    }

    const data = await response.json();
    if (!data.success || !data.data) {
      const res: SolarAccessResult = {};
      modules.forEach(m => res[m.id] = 100);
      return res;
    }

    // Map backend array back to module IDs
    const result: SolarAccessResult = {};
    const report = data.data.report; // Assuming standard backend wrapper
    if (report && report.panelShading) {
      report.panelShading.forEach((ps: any, i: number) => {
        // We preserved index order in the mapping above
        if (modules[ps.panelId]) {
          // Annual loss 0% means 100% access
          result[modules[ps.panelId].id] = 100 - (ps.annualLossPercent || 0);
        }
      });
    } else {
       modules.forEach(m => result[m.id] = 100);
    }
    return result;
  } catch (err) {
    console.error('Failed to run backend shading report', err);
    const result: SolarAccessResult = {};
    modules.forEach(m => result[m.id] = 100);
    return result;
  }
}

/** Get solar access color for a given percentage (0 to 100) using 0.7-1.0 gradient scale */
export function solarAccessColor(percent: number): string {
  let t = (percent - 70) / (100 - 70);
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  
  // Legend: 0.70(Red), 0.76(Orange), 0.82(Yellow), 0.88(Light Green), 0.94(Dark Green), 1.0(Green)
  return rgbStopGradient(t, [
    [239, 68, 68],   // 0.70 Red (#ef4444)
    [249, 115, 22],  // 0.76 Orange (#f97316)
    [250, 204, 21],  // 0.82 Yellow (#facc15)
    [132, 204, 22],  // 0.88 Light Green (#84cc16)
    [34, 197, 94],   // 0.94 Dark Green (#22c55e)
    [21, 128, 61],   // 1.00 Green (#15803d)
  ]);
}

/** Get irradiance-map color for a 0-100 solar access percentage. */
export function irradianceAccessColor(percent: number): string {
  return solarAccessColor(percent);
}

/** Get irradiance-map color for a normalized 0-1 flux/access value. */
export function irradianceFluxColor(value: number): string {
  return irradianceAccessColor(value * 100);
}
