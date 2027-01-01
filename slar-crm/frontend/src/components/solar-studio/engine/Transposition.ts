// =============================================================================
// Anisotropic diffuse transposition (Perez 1990) and incidence-angle modifier
// (Martin–Ruiz 2001). Shared by the representative-day engine (EnergyYield)
// and the full 8760 hourly engine (HourlyYield) so both paths use the exact
// same sky and optical models.
//
// References:
//   Perez, Ineichen, Seals, Michalsky, Stewart (1990), "Modeling daylight
//     availability and irradiance components from direct and global
//     irradiance", Solar Energy 44(5). Coefficients: all-sites composite.
//   Martin & Ruiz (2001), "Calculation of the PV modules angular losses under
//     field conditions by means of an analytical model", Sol. Energy Mater.
//     Sol. Cells 70(1). Default air/glass loss coefficient ar = 0.16.
// =============================================================================

const COS_85 = Math.cos(85 * Math.PI / 180);
const KAPPA = 1.041; // Perez sky-clearness zenith coefficient (θz in radians)

// Perez all-sites composite brightness coefficients, 8 sky-clearness (ε) bins.
// Each row: [F11, F12, F13, F21, F22, F23].
const PEREZ_BIN_EDGES = [1.065, 1.23, 1.5, 1.95, 2.8, 4.5, 6.2];
const PEREZ_COEFFS: ReadonlyArray<readonly number[]> = [
  [-0.0083117,  0.5877285, -0.0620636, -0.0596012,  0.0721249, -0.0220216],
  [ 0.1299457,  0.6825954, -0.1513752, -0.0189325,  0.0659650, -0.0288748],
  [ 0.3296958,  0.4868735, -0.2210958,  0.0554140, -0.0639588, -0.0260542],
  [ 0.5682053,  0.1874525, -0.2951290,  0.1088631, -0.1519229, -0.0139754],
  [ 0.8730280, -0.3920403, -0.3616149,  0.2255647, -0.4620442,  0.0012448],
  [ 1.1326077, -1.2367284, -0.4118494,  0.2877813, -0.8230357,  0.0558651],
  [ 1.0601591, -1.5999137, -0.3589221,  0.2642124, -1.1272340,  0.1310694],
  [ 0.6777470, -0.3272588, -0.2504286,  0.1561313, -1.3765031,  0.2506212],
];

/** Kasten–Young (1989) relative air mass from the cosine of the solar zenith. */
export function kastenYoungAirMass(cosZenith: number): number {
  if (!(cosZenith > 0)) return Infinity;
  const zenithDeg = Math.acos(Math.min(1, cosZenith)) * 180 / Math.PI;
  return 1 / (cosZenith + 0.50572 * Math.max(0.1, 96.07995 - zenithDeg) ** -1.6364);
}

export interface PerezInput {
  /** Diffuse horizontal irradiance. Any linear unit — output is in the same unit. */
  dhi: number;
  /** Direct normal irradiance, same unit as `dhi`. */
  dni: number;
  /** Cosine of the solar zenith angle (>0 when the sun is up). */
  cosZenith: number;
  /** Cosine of the angle of incidence on the tilted surface (may be <0). */
  cosIncidence: number;
  /** Surface tilt from horizontal, radians. */
  tiltRad: number;
  /** Relative air mass. Derived from `cosZenith` (Kasten–Young) when omitted. */
  airMass?: number;
  /** Extraterrestrial normal irradiance in W/m² (solar constant × eccentricity). */
  extraNormalWm2: number;
  /**
   * When `dhi`/`dni` are NOT in W/m² (e.g. kW/m² rates in the representative-day
   * engine), the factor that converts them to W/m² for the brightness index Δ.
   * Default 1 (inputs already W/m²).
   */
  toWm2?: number;
}

/**
 * Perez (1990) diffuse irradiance on a tilted plane. Models circumsolar and
 * horizon-brightening anisotropy that the isotropic (Liu–Jordan) model omits —
 * typically +2–4% annual POA on equator-facing fixed tilts.
 * Returns the sky-diffuse POA component in the same unit as `dhi`.
 */
export function perezDiffusePoa(input: PerezInput): number {
  const { dhi, dni, cosZenith, cosIncidence, tiltRad, extraNormalWm2, toWm2 = 1 } = input;
  if (!(dhi > 0)) return 0;
  // Sun effectively down: fall back to isotropic dome (Perez is undefined).
  if (!(cosZenith > 0)) return dhi * (1 + Math.cos(tiltRad)) / 2;

  const zenith = Math.acos(Math.min(1, cosZenith)); // radians
  const z3 = KAPPA * zenith ** 3;

  // Sky clearness ε (bin selector) and sky brightness Δ.
  const eps = ((dhi + Math.max(0, dni)) / dhi + z3) / (1 + z3);
  let bin = PEREZ_BIN_EDGES.length; // overcast → bin 0 … clear → bin 7
  for (let i = 0; i < PEREZ_BIN_EDGES.length; i++) {
    if (eps <= PEREZ_BIN_EDGES[i]) { bin = i; break; }
  }
  const airMass = Number.isFinite(input.airMass ?? NaN)
    ? (input.airMass as number)
    : kastenYoungAirMass(cosZenith);
  const delta = Math.min(1.5, dhi * toWm2 * airMass / Math.max(1, extraNormalWm2));

  const [f11, f12, f13, f21, f22, f23] = PEREZ_COEFFS[bin];
  const f1 = Math.max(0, f11 + f12 * delta + f13 * zenith);
  const f2 = f21 + f22 * delta + f23 * zenith;

  const a = Math.max(0, cosIncidence);
  const b = Math.max(COS_85, cosZenith);

  const poa = dhi * (
    (1 - f1) * (1 + Math.cos(tiltRad)) / 2 + // isotropic background
    f1 * a / b +                              // circumsolar
    f2 * Math.sin(tiltRad)                    // horizon band
  );
  return Math.max(0, poa);
}

/** Default Martin–Ruiz angular-loss coefficient for glass/AR-coated c-Si. */
export const DEFAULT_MARTIN_RUIZ_AR = 0.16;

/**
 * Martin–Ruiz incidence-angle modifier for BEAM irradiance (0–1). Reflection
 * losses grow at grazing incidence: ≈1 near normal, →0 at 90°.
 */
export function iamBeam(cosIncidence: number, ar = DEFAULT_MARTIN_RUIZ_AR): number {
  if (!(cosIncidence > 0)) return 0;
  return Math.max(0, Math.min(1,
    (1 - Math.exp(-cosIncidence / ar)) / (1 - Math.exp(-1 / ar)),
  ));
}

/** Shared Martin–Ruiz analytic form for the two hemispheric (diffuse) IAMs. */
function iamHemispheric(term: number, ar: number): number {
  const c1 = 4 / (3 * Math.PI);
  const c2 = 0.5 * ar - 0.154;
  return Math.max(0, Math.min(1, 1 - Math.exp(-(c1 * term + c2 * term * term) / ar)));
}

/** Martin–Ruiz IAM for SKY-diffuse irradiance on a surface tilted `tiltRad`. */
export function iamSkyDiffuse(tiltRad: number, ar = DEFAULT_MARTIN_RUIZ_AR): number {
  const beta = Math.max(1e-6, Math.min(Math.PI, tiltRad));
  const term = Math.sin(beta) + (Math.PI - beta - Math.sin(beta)) / (1 + Math.cos(beta));
  return iamHemispheric(term, ar);
}

/** Martin–Ruiz IAM for GROUND-reflected irradiance on a surface tilted `tiltRad`. */
export function iamGroundDiffuse(tiltRad: number, ar = DEFAULT_MARTIN_RUIZ_AR): number {
  const beta = Math.max(1e-2, Math.min(Math.PI, tiltRad)); // (β−sinβ)/(1−cosβ) → 0/0 at β=0
  const term = Math.sin(beta) + (beta - Math.sin(beta)) / (1 - Math.cos(beta));
  return iamHemispheric(term, ar);
}
