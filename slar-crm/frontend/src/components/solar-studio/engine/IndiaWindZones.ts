// =============================================================================
// IS 875 (Part 3) Basic Wind Speed lookup for India
//
// The IS 875 "basic wind speed" Vb is a 50-year return-period 3-second gust
// fixed BY GEOGRAPHY — it is NOT the same as a long-term average wind speed and
// therefore cannot be derived from NASA POWER / meteorological mean winds.
//
// The authoritative values are tabulated city-by-city in IS 875 (Part 3) Annex
// A. This module encodes those tabulated cities (with coordinates) and resolves
// any site to the nearest tabulated city's Vb. Beyond a sensible radius it falls
// back to a coarse regional estimate so the whole country is covered.
//
// Vb → Wind Zone mapping (IS 875 Part 3):
//   33 m/s → Zone I,  39 → II,  44 → III,  47 → IV,  50 → V,  55 → VI
// =============================================================================

export type WindZone = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI';

export interface WindZoneResult {
  /** IS 875 basic wind speed Vb (m/s). */
  basicWindSpeedMs: number;
  /** IS 875 wind zone label. */
  windZone: WindZone;
  /** Name of the reference city/region the value was resolved from. */
  reference: string;
  /** Great-circle distance (km) to the reference city (0 for regional fallback). */
  distanceKm: number;
}

interface CityWind {
  name: string;
  lat: number;
  lng: number;
  vb: number; // IS 875 Annex A basic wind speed (m/s)
}

// IS 875 (Part 3) Annex A tabulated basic wind speeds. Coordinates are the
// city centres. This is the single most accurate publicly-documented source for
// per-location design wind speed in India.
const IS875_CITIES: CityWind[] = [
  { name: 'Agra', lat: 27.18, lng: 78.01, vb: 47 },
  { name: 'Ahmedabad', lat: 23.03, lng: 72.58, vb: 39 },
  { name: 'Ajmer', lat: 26.45, lng: 74.64, vb: 47 },
  { name: 'Almora', lat: 29.60, lng: 79.66, vb: 47 },
  { name: 'Amritsar', lat: 31.63, lng: 74.87, vb: 47 },
  { name: 'Asansol', lat: 23.68, lng: 86.99, vb: 47 },
  { name: 'Aurangabad', lat: 19.88, lng: 75.34, vb: 39 },
  { name: 'Bahraich', lat: 27.57, lng: 81.60, vb: 47 },
  { name: 'Bengaluru', lat: 12.97, lng: 77.59, vb: 33 },
  { name: 'Barauni', lat: 25.47, lng: 85.97, vb: 47 },
  { name: 'Bareilly', lat: 28.37, lng: 79.43, vb: 47 },
  { name: 'Bhatinda', lat: 30.21, lng: 74.95, vb: 47 },
  { name: 'Bhilai', lat: 21.21, lng: 81.38, vb: 39 },
  { name: 'Bhopal', lat: 23.26, lng: 77.41, vb: 39 },
  { name: 'Bhubaneswar', lat: 20.30, lng: 85.82, vb: 50 },
  { name: 'Bhuj', lat: 23.24, lng: 69.67, vb: 50 },
  { name: 'Bikaner', lat: 28.02, lng: 73.31, vb: 47 },
  { name: 'Bokaro', lat: 23.67, lng: 86.15, vb: 47 },
  { name: 'Mumbai', lat: 19.08, lng: 72.88, vb: 44 },
  { name: 'Kolkata', lat: 22.57, lng: 88.36, vb: 50 },
  { name: 'Kozhikode', lat: 11.26, lng: 75.78, vb: 39 },
  { name: 'Chandigarh', lat: 30.73, lng: 76.78, vb: 47 },
  { name: 'Chennai', lat: 13.08, lng: 80.27, vb: 50 },
  { name: 'Coimbatore', lat: 11.02, lng: 76.96, vb: 39 },
  { name: 'Cuttack', lat: 20.46, lng: 85.88, vb: 50 },
  { name: 'Darbhanga', lat: 26.15, lng: 85.90, vb: 55 },
  { name: 'Darjeeling', lat: 27.04, lng: 88.26, vb: 47 },
  { name: 'Dehradun', lat: 30.32, lng: 78.03, vb: 47 },
  { name: 'Delhi', lat: 28.61, lng: 77.21, vb: 47 },
  { name: 'Durgapur', lat: 23.52, lng: 87.31, vb: 47 },
  { name: 'Gangtok', lat: 27.34, lng: 88.61, vb: 47 },
  { name: 'Guwahati', lat: 26.14, lng: 91.74, vb: 50 },
  { name: 'Gaya', lat: 24.80, lng: 85.00, vb: 39 },
  { name: 'Gorakhpur', lat: 26.76, lng: 83.37, vb: 47 },
  { name: 'Hyderabad', lat: 17.39, lng: 78.49, vb: 44 },
  { name: 'Imphal', lat: 24.82, lng: 93.94, vb: 47 },
  { name: 'Jabalpur', lat: 23.18, lng: 79.99, vb: 47 },
  { name: 'Jaipur', lat: 26.91, lng: 75.79, vb: 47 },
  { name: 'Jamshedpur', lat: 22.80, lng: 86.20, vb: 47 },
  { name: 'Jhansi', lat: 25.45, lng: 78.57, vb: 47 },
  { name: 'Jodhpur', lat: 26.24, lng: 73.02, vb: 47 },
  { name: 'Kanpur', lat: 26.45, lng: 80.33, vb: 47 },
  { name: 'Kohima', lat: 25.67, lng: 94.11, vb: 44 },
  { name: 'Kurnool', lat: 15.83, lng: 78.04, vb: 39 },
  { name: 'Lakshadweep', lat: 10.57, lng: 72.64, vb: 39 },
  { name: 'Lucknow', lat: 26.85, lng: 80.95, vb: 47 },
  { name: 'Ludhiana', lat: 30.90, lng: 75.86, vb: 47 },
  { name: 'Madurai', lat: 9.93, lng: 78.12, vb: 39 },
  { name: 'Mandi', lat: 31.71, lng: 76.93, vb: 39 },
  { name: 'Mangaluru', lat: 12.91, lng: 74.86, vb: 39 },
  { name: 'Moradabad', lat: 28.84, lng: 78.77, vb: 47 },
  { name: 'Mysuru', lat: 12.30, lng: 76.64, vb: 33 },
  { name: 'Nagpur', lat: 21.15, lng: 79.09, vb: 44 },
  { name: 'Nainital', lat: 29.39, lng: 79.45, vb: 47 },
  { name: 'Nashik', lat: 19.99, lng: 73.79, vb: 39 },
  { name: 'Nellore', lat: 14.44, lng: 79.99, vb: 50 },
  { name: 'Panaji', lat: 15.49, lng: 73.83, vb: 39 },
  { name: 'Patiala', lat: 30.34, lng: 76.39, vb: 47 },
  { name: 'Patna', lat: 25.59, lng: 85.14, vb: 47 },
  { name: 'Puducherry', lat: 11.94, lng: 79.81, vb: 50 },
  { name: 'Port Blair', lat: 11.62, lng: 92.73, vb: 44 },
  { name: 'Pune', lat: 18.52, lng: 73.86, vb: 39 },
  { name: 'Raipur', lat: 21.25, lng: 81.63, vb: 39 },
  { name: 'Rajkot', lat: 22.30, lng: 70.80, vb: 39 },
  { name: 'Ranchi', lat: 23.34, lng: 85.31, vb: 39 },
  { name: 'Roorkee', lat: 29.87, lng: 77.89, vb: 39 },
  { name: 'Rourkela', lat: 22.26, lng: 84.85, vb: 39 },
  { name: 'Shimla', lat: 31.10, lng: 77.17, vb: 39 },
  { name: 'Srinagar', lat: 34.08, lng: 74.80, vb: 39 },
  { name: 'Surat', lat: 21.17, lng: 72.83, vb: 44 },
  { name: 'Tiruchirappalli', lat: 10.79, lng: 78.70, vb: 47 },
  { name: 'Thiruvananthapuram', lat: 8.52, lng: 76.94, vb: 39 },
  { name: 'Udaipur', lat: 24.58, lng: 73.71, vb: 47 },
  { name: 'Vadodara', lat: 22.31, lng: 73.18, vb: 44 },
  { name: 'Varanasi', lat: 25.32, lng: 82.97, vb: 47 },
  { name: 'Vijayawada', lat: 16.51, lng: 80.65, vb: 50 },
  { name: 'Visakhapatnam', lat: 17.69, lng: 83.22, vb: 50 },
];

const DEG = Math.PI / 180;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * DEG;
  const dLng = (lng2 - lng1) * DEG;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Map an IS 875 basic wind speed (m/s) to its wind-zone label. */
export function windZoneFromSpeed(vb: number): WindZone {
  if (vb >= 55) return 'VI';
  if (vb >= 50) return 'V';
  if (vb >= 47) return 'IV';
  if (vb >= 44) return 'III';
  if (vb >= 39) return 'II';
  return 'I';
}

/**
 * Coarse regional fallback for sites far from any tabulated city (rare in
 * India). Based on the IS 875 wind-zone map regional pattern. Returns a
 * conservative Vb so structures are never under-designed.
 */
function regionalFallback(lat: number, lng: number): { vb: number; reference: string } {
  // North-east India and the Bengal/Odisha coast — highest zones.
  if (lng >= 91 && lat >= 22) return { vb: 50, reference: 'NE India region' };
  // Kutch / NW Gujarat coast.
  if (lng <= 71 && lat >= 22 && lat <= 24.5) return { vb: 50, reference: 'Kutch region' };
  // Eastern coastal belt (cyclone-prone).
  if (lng >= 80 && lat >= 13 && lat <= 22) return { vb: 50, reference: 'East coast region' };
  // Southern peninsula interior — generally lower.
  if (lat <= 15) return { vb: 39, reference: 'South India region' };
  // Default conservative inland value (matches the Indo-Gangetic plain).
  return { vb: 47, reference: 'North/Central India region' };
}

/**
 * Resolve the IS 875 (Part 3) basic wind speed and wind zone for any location
 * in India from its latitude/longitude, using the Annex A tabulated city
 * values (nearest city within ~200 km) with a regional fallback otherwise.
 */
export function resolveWindZone(lat: number, lng: number): WindZoneResult {
  let best: CityWind | null = null;
  let bestKm = Infinity;
  for (const c of IS875_CITIES) {
    const km = haversineKm(lat, lng, c.lat, c.lng);
    if (km < bestKm) {
      bestKm = km;
      best = c;
    }
  }

  // Within ~200 km of a tabulated city: use its authoritative Vb.
  if (best && bestKm <= 200) {
    return {
      basicWindSpeedMs: best.vb,
      windZone: windZoneFromSpeed(best.vb),
      reference: best.name,
      distanceKm: Math.round(bestKm),
    };
  }

  const fb = regionalFallback(lat, lng);
  return {
    basicWindSpeedMs: fb.vb,
    windZone: windZoneFromSpeed(fb.vb),
    reference: fb.reference,
    distanceKm: 0,
  };
}
