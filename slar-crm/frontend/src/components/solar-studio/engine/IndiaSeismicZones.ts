// =============================================================================
// IS 1893 (Part 1) Seismic Zone lookup for India
//
// India is divided into four seismic zones (II–V) with a zone factor Z that
// represents the peak ground acceleration for the design basis earthquake:
//   Zone II  Z = 0.10  (low)
//   Zone III Z = 0.16  (moderate)
//   Zone IV  Z = 0.24  (severe)
//   Zone V   Z = 0.36  (very severe — Himalaya, NE, Kutch)
//
// The zone is fixed BY GEOGRAPHY (IS 1893 Annex E district list). This module
// encodes representative cities/districts with their zone and resolves any site
// to the nearest, with a coarse regional fallback covering the whole country.
// =============================================================================

export type SeismicZone = 'II' | 'III' | 'IV' | 'V';

export interface SeismicZoneResult {
  /** IS 1893 seismic zone label. */
  zone: SeismicZone;
  /** Zone factor Z (0.10 / 0.16 / 0.24 / 0.36). */
  Z: number;
  /** Reference city/region the value was resolved from. */
  reference: string;
  /** Great-circle distance (km) to the reference (0 for regional fallback). */
  distanceKm: number;
}

interface CitySeismic { name: string; lat: number; lng: number; zone: SeismicZone; }

/** Zone factor Z per IS 1893 Table 3. */
export const ZONE_FACTOR: Record<SeismicZone, number> = {
  II: 0.10, III: 0.16, IV: 0.24, V: 0.36,
};

// Representative cities with their IS 1893 seismic zone (Annex E).
const IS1893_CITIES: CitySeismic[] = [
  { name: 'Delhi', lat: 28.61, lng: 77.21, zone: 'IV' },
  { name: 'Mumbai', lat: 19.08, lng: 72.88, zone: 'III' },
  { name: 'Kolkata', lat: 22.57, lng: 88.36, zone: 'III' },
  { name: 'Chennai', lat: 13.08, lng: 80.27, zone: 'III' },
  { name: 'Bengaluru', lat: 12.97, lng: 77.59, zone: 'II' },
  { name: 'Hyderabad', lat: 17.39, lng: 78.49, zone: 'II' },
  { name: 'Ahmedabad', lat: 23.03, lng: 72.58, zone: 'III' },
  { name: 'Pune', lat: 18.52, lng: 73.86, zone: 'III' },
  { name: 'Jaipur', lat: 26.91, lng: 75.79, zone: 'II' },
  { name: 'Lucknow', lat: 26.85, lng: 80.95, zone: 'III' },
  { name: 'Kanpur', lat: 26.45, lng: 80.33, zone: 'III' },
  { name: 'Nagpur', lat: 21.15, lng: 79.09, zone: 'II' },
  { name: 'Bhopal', lat: 23.26, lng: 77.41, zone: 'II' },
  { name: 'Patna', lat: 25.59, lng: 85.14, zone: 'IV' },
  { name: 'Guwahati', lat: 26.14, lng: 91.74, zone: 'V' },
  { name: 'Srinagar', lat: 34.08, lng: 74.80, zone: 'V' },
  { name: 'Shimla', lat: 31.10, lng: 77.17, zone: 'IV' },
  { name: 'Dehradun', lat: 30.32, lng: 78.03, zone: 'IV' },
  { name: 'Chandigarh', lat: 30.73, lng: 76.78, zone: 'IV' },
  { name: 'Amritsar', lat: 31.63, lng: 74.87, zone: 'IV' },
  { name: 'Ludhiana', lat: 30.90, lng: 75.86, zone: 'IV' },
  { name: 'Bhuj', lat: 23.24, lng: 69.67, zone: 'V' },
  { name: 'Rajkot', lat: 22.30, lng: 70.80, zone: 'III' },
  { name: 'Surat', lat: 21.17, lng: 72.83, zone: 'III' },
  { name: 'Kochi', lat: 9.93, lng: 76.27, zone: 'III' },
  { name: 'Thiruvananthapuram', lat: 8.52, lng: 76.94, zone: 'III' },
  { name: 'Coimbatore', lat: 11.02, lng: 76.96, zone: 'III' },
  { name: 'Visakhapatnam', lat: 17.69, lng: 83.22, zone: 'II' },
  { name: 'Bhubaneswar', lat: 20.30, lng: 85.82, zone: 'III' },
  { name: 'Raipur', lat: 21.25, lng: 81.63, zone: 'II' },
  { name: 'Indore', lat: 22.72, lng: 75.86, zone: 'III' },
  { name: 'Jodhpur', lat: 26.24, lng: 73.02, zone: 'II' },
  { name: 'Gangtok', lat: 27.34, lng: 88.61, zone: 'IV' },
  { name: 'Imphal', lat: 24.82, lng: 93.94, zone: 'V' },
  { name: 'Shillong', lat: 25.58, lng: 91.89, zone: 'V' },
  { name: 'Port Blair', lat: 11.62, lng: 92.73, zone: 'V' },
  { name: 'Darbhanga', lat: 26.15, lng: 85.90, zone: 'V' },
  { name: 'Jammu', lat: 32.73, lng: 74.87, zone: 'IV' },
  { name: 'Jorhat', lat: 26.75, lng: 94.22, zone: 'V' },
];

const DEG = Math.PI / 180;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG;
  const dLng = (lng2 - lng1) * DEG;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Coarse regional fallback for sites far from any tabulated city. */
function regionalFallback(lat: number, lng: number): { zone: SeismicZone; reference: string } {
  // Himalayan belt + NE India — Zone V.
  if (lat >= 30 || (lng >= 90 && lat >= 22)) return { zone: 'V', reference: 'Himalayan / NE region' };
  // Kutch, Gujarat.
  if (lng <= 71 && lat >= 22 && lat <= 24.5) return { zone: 'V', reference: 'Kutch region' };
  // Indo-Gangetic plain — Zone IV.
  if (lat >= 26 && lat < 30) return { zone: 'IV', reference: 'Indo-Gangetic region' };
  // Peninsular India interior — mostly Zone II.
  if (lat < 18) return { zone: 'II', reference: 'South peninsular region' };
  // Central India default — Zone III.
  return { zone: 'III', reference: 'Central India region' };
}

/**
 * Resolve the IS 1893 seismic zone and zone factor Z for any Indian site from
 * its latitude/longitude, using tabulated cities (nearest within ~200 km) with
 * a regional fallback otherwise.
 */
export function resolveSeismicZone(lat: number, lng: number): SeismicZoneResult {
  let best: CitySeismic | null = null;
  let bestKm = Infinity;
  for (const c of IS1893_CITIES) {
    const km = haversineKm(lat, lng, c.lat, c.lng);
    if (km < bestKm) { bestKm = km; best = c; }
  }
  if (best && bestKm <= 200) {
    return { zone: best.zone, Z: ZONE_FACTOR[best.zone], reference: best.name, distanceKm: Math.round(bestKm) };
  }
  const fb = regionalFallback(lat, lng);
  return { zone: fb.zone, Z: ZONE_FACTOR[fb.zone], reference: fb.reference, distanceKm: 0 };
}
