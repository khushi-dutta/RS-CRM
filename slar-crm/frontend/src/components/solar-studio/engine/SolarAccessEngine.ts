// =============================================================================
// Solar Access — colour scale for the solar-access / irradiance heatmap.
//
// NOTE: Per-module solar access is computed entirely client-side by
// `calculateModuleSolarAccess` in ShadingEngine.ts (energy-weighted ray casting
// in a Web Worker). The previous `calculateSolarAccessBackend` here POSTed to
// `/api/solar-engine/shading-report`, an endpoint this app does not serve, so it
// always failed after ret/backoff and was never wired into the UI. It and its
// private sun/shadow helpers have been removed; only the colour scale used by
// the canvas + 3D heatmap remains.
// =============================================================================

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
