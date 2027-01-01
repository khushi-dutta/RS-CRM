// =============================================================================
// Digital Elevation Model (DEM) / Triangulated Irregular Network (TIN)
//
// Replaces the single-plane slope model with a real terrain surface built from
// scattered or gridded elevation samples. A Delaunay triangulation (Bowyer–
// Watson) connects the sample points; elevation at any (x, z) is interpolated
// barycentrically within the containing triangle, and points outside the
// convex hull fall back to inverse-distance weighting of the nearest samples.
//
// Coordinates are site metres (x east, z north); elevation is metres up.
// =============================================================================

export interface ElevationSample {
  x: number;
  z: number;
  elevation: number;
}

interface Tri { a: number; b: number; c: number; }

export class TerrainSurface {
  private pts: ElevationSample[];
  private tris: Tri[] = [];

  constructor(samples: ElevationSample[]) {
    // De-duplicate coincident points (they break the triangulation).
    const seen = new Set<string>();
    this.pts = [];
    for (const s of samples) {
      const key = `${s.x.toFixed(3)}:${s.z.toFixed(3)}`;
      if (!seen.has(key)) { seen.add(key); this.pts.push(s); }
    }
    if (this.pts.length >= 3) this.tris = triangulate(this.pts);
  }

  get sampleCount(): number { return this.pts.length; }
  get triangleCount(): number { return this.tris.length; }

  /** Interpolated ground elevation (m) at a site point. */
  elevationAt(x: number, z: number): number {
    if (this.pts.length === 0) return 0;
    if (this.pts.length < 3) return this.idw(x, z);

    for (const t of this.tris) {
      const pa = this.pts[t.a], pb = this.pts[t.b], pc = this.pts[t.c];
      const bary = barycentric(x, z, pa, pb, pc);
      if (bary && bary.u >= -1e-9 && bary.v >= -1e-9 && bary.w >= -1e-9) {
        return bary.u * pa.elevation + bary.v * pb.elevation + bary.w * pc.elevation;
      }
    }
    // Outside the convex hull — inverse-distance weighting of nearest samples.
    return this.idw(x, z);
  }

  /** Min / max / mean elevation and overall relief across the sampled points. */
  stats() {
    const es = this.pts.map(p => p.elevation);
    const min = Math.min(...es), max = Math.max(...es);
    return { minElev: min, maxElev: max, reliefM: max - min, meanElev: es.reduce((s, e) => s + e, 0) / es.length };
  }

  private idw(x: number, z: number): number {
    let num = 0, den = 0;
    // Use the 4 nearest samples for a smooth extrapolation.
    const sorted = this.pts
      .map(p => ({ p, d2: (p.x - x) ** 2 + (p.z - z) ** 2 }))
      .sort((a, b) => a.d2 - b.d2)
      .slice(0, Math.min(4, this.pts.length));
    for (const { p, d2 } of sorted) {
      if (d2 < 1e-9) return p.elevation; // exact hit
      const w = 1 / d2;
      num += w * p.elevation;
      den += w;
    }
    return den > 0 ? num / den : 0;
  }
}

/**
 * Parse an elevation CSV into samples. Accepts headers naming X/Easting,
 * Y or Z / Northing, and Z / Elevation / Height. Falls back to positional
 * columns [x, z, elevation] when no header is present.
 */
export function parseElevationCsv(text: string): ElevationSample[] {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  if (lines.length === 0) return [];

  const delim = lines[0].includes('\t') ? '\t' : lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const first = lines[0].split(delim).map(c => c.trim());
  const isHeader = first.some(c => /[a-z]/i.test(c) && isNaN(parseFloat(c)));

  let xi = 0, zi = 1, ei = 2, start = 0;
  if (isHeader) {
    start = 1;
    const norm = first.map(c => c.toLowerCase().replace(/[\s_()]/g, ''));
    const findCol = (cands: string[], fallback: number) => {
      for (let i = 0; i < norm.length; i++) if (cands.some(c => norm[i].startsWith(c) || norm[i] === c)) return i;
      return fallback;
    };
    xi = findCol(['x', 'easting', 'east', 'lon', 'longitude'], 0);
    zi = findCol(['z', 'northing', 'north', 'y', 'lat', 'latitude'], 1);
    ei = findCol(['elevation', 'elev', 'height', 'alt', 'altitude', 'h'], 2);
    // Guard: if elevation resolved to the same column as x/z, use the last col.
    if (ei === xi || ei === zi) ei = norm.length - 1;
  }

  const out: ElevationSample[] = [];
  for (let i = start; i < lines.length; i++) {
    const cells = lines[i].split(delim);
    const x = parseFloat(cells[xi]);
    const z = parseFloat(cells[zi]);
    const e = parseFloat(cells[ei]);
    if (isFinite(x) && isFinite(z) && isFinite(e)) out.push({ x, z, elevation: e });
  }
  return out;
}

// ─── Bowyer–Watson Delaunay triangulation ────────────────────────────────────

function triangulate(pts: ElevationSample[]): Tri[] {
  const n = pts.length;
  // Super-triangle enclosing all points.
  const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
  const minZ = Math.min(...pts.map(p => p.z)), maxZ = Math.max(...pts.map(p => p.z));
  const dx = maxX - minX || 1, dz = maxZ - minZ || 1;
  const dmax = Math.max(dx, dz) * 20;
  const midX = (minX + maxX) / 2, midZ = (minZ + maxZ) / 2;

  // Vertices: 0..n-1 are the real points; n, n+1, n+2 are the super-triangle.
  const verts = pts.map(p => ({ x: p.x, z: p.z }));
  verts.push({ x: midX - dmax, z: midZ - dmax });
  verts.push({ x: midX, z: midZ + dmax });
  verts.push({ x: midX + dmax, z: midZ - dmax });

  let tris: Tri[] = [{ a: n, b: n + 1, c: n + 2 }];

  for (let i = 0; i < n; i++) {
    const bad: Tri[] = [];
    for (const t of tris) if (inCircumcircle(verts[i], verts[t.a], verts[t.b], verts[t.c])) bad.push(t);

    // Boundary of the polygonal hole = edges not shared between two bad tris.
    const edges: Array<[number, number]> = [];
    for (const t of bad) {
      for (const e of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as Array<[number, number]>) {
        const shared = bad.some(o => o !== t && hasEdge(o, e[0], e[1]));
        if (!shared) edges.push(e);
      }
    }
    tris = tris.filter(t => !bad.includes(t));
    for (const e of edges) tris.push({ a: e[0], b: e[1], c: i });
  }

  // Drop any triangle touching a super-triangle vertex.
  return tris.filter(t => t.a < n && t.b < n && t.c < n);
}

function hasEdge(t: Tri, u: number, v: number): boolean {
  const es: Array<[number, number]> = [[t.a, t.b], [t.b, t.c], [t.c, t.a]];
  return es.some(([p, q]) => (p === u && q === v) || (p === v && q === u));
}

function inCircumcircle(
  p: { x: number; z: number }, a: { x: number; z: number }, b: { x: number; z: number }, c: { x: number; z: number },
): boolean {
  const ax = a.x - p.x, az = a.z - p.z;
  const bx = b.x - p.x, bz = b.z - p.z;
  const cx = c.x - p.x, cz = c.z - p.z;
  const det =
    (ax * ax + az * az) * (bx * cz - cx * bz) -
    (bx * bx + bz * bz) * (ax * cz - cx * az) +
    (cx * cx + cz * cz) * (ax * bz - bx * az);
  // Sign depends on triangle orientation; normalise by the orientation.
  const orient = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
  return orient > 0 ? det > 0 : det < 0;
}

function barycentric(
  x: number, z: number, a: ElevationSample, b: ElevationSample, c: ElevationSample,
): { u: number; v: number; w: number } | null {
  const v0x = b.x - a.x, v0z = b.z - a.z;
  const v1x = c.x - a.x, v1z = c.z - a.z;
  const v2x = x - a.x, v2z = z - a.z;
  const den = v0x * v1z - v1x * v0z;
  if (Math.abs(den) < 1e-12) return null;
  const v = (v2x * v1z - v1x * v2z) / den;
  const w = (v0x * v2z - v2x * v0z) / den;
  const u = 1 - v - w;
  return { u, v, w };
}
