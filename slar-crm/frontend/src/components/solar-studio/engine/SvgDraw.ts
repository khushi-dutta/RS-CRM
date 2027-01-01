// =============================================================================
// SvgDraw — tiny framework-free SVG drawing kit for fabrication sheets
//
// Works in millimetre user-units with a fixed viewBox so every dimension on the
// page is geometrically exact. It is the drawing-set analogue of `DxfWriter`
// (which emits DXF entities); here we emit SVG markup that prints crisply and
// exports to PDF through the browser print dialog.
//
// All strokes use `vector-effect:non-scaling-stroke` so line weight stays a
// clean ~1px no matter how the viewBox is scaled to fit the sheet. Text sizes
// are expressed in mm (they scale with the view) and default to a legible
// fraction of the view extent.
// =============================================================================

import type { ProfileConfig, StructuralProfileType, StructuralMaterial } from '../store/types';

export interface SectionOutline {
  /** Poly-lines (each an array of [x,y] mm points) forming the section. */
  paths: Array<{ points: Array<[number, number]>; closed: boolean }>;
  /** Circles (concentric tubes) as [cx, cy, r] mm. */
  circles: Array<[number, number, number]>;
  widthMm: number;
  heightMm: number;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

export class SvgDraw {
  private els: string[] = [];
  private x: number;
  private y: number;
  private w: number;
  private h: number;
  private font: number;
  // Running content bounds (mm) so `fit()` can auto-size the viewBox.
  private bx0 = Infinity; private by0 = Infinity; private bx1 = -Infinity; private by1 = -Infinity;

  /** @param x/y/w/h  the mm window (viewBox), y grows downward like SVG. */
  constructor(x: number, y: number, w: number, h: number, fontMm?: number) {
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    this.font = fontMm ?? Math.max(w, h) / 45;
  }

  private stroke(cls: string): string {
    // Line weights are handled by class + non-scaling-stroke in the CSS.
    return `class="${cls}" vector-effect="non-scaling-stroke"`;
  }

  /** Grow the tracked content bounds to include (x, y). */
  private ex(x: number, y: number): void {
    if (x < this.bx0) this.bx0 = x;
    if (y < this.by0) this.by0 = y;
    if (x > this.bx1) this.bx1 = x;
    if (y > this.by1) this.by1 = y;
  }

  /** Reset the viewBox to the tracked content bounds plus a margin (mm). */
  fit(pad = 0): this {
    if (isFinite(this.bx0)) {
      this.x = this.bx0 - pad;
      this.y = this.by0 - pad;
      this.w = (this.bx1 - this.bx0) + pad * 2;
      this.h = (this.by1 - this.by0) + pad * 2;
    }
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number, cls = 'thin'): this {
    this.els.push(`<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" ${this.stroke(cls)}/>`);
    this.ex(x1, y1); this.ex(x2, y2);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, cls = 'thin'): this {
    this.els.push(`<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" fill="none" ${this.stroke(cls)}/>`);
    this.ex(x, y); this.ex(x + w, y + h);
    return this;
  }

  poly(points: Array<[number, number]>, closed: boolean, cls = 'bold'): this {
    if (points.length === 0) return this;
    const d = points.map(p => `${r(p[0])},${r(p[1])}`).join(' ');
    const tag = closed ? 'polygon' : 'polyline';
    this.els.push(`<${tag} points="${d}" fill="none" ${this.stroke(cls)}/>`);
    for (const p of points) this.ex(p[0], p[1]);
    return this;
  }

  circle(cx: number, cy: number, rad: number, cls = 'bold'): this {
    this.els.push(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="none" ${this.stroke(cls)}/>`);
    this.ex(cx - rad, cy - rad); this.ex(cx + rad, cy + rad);
    return this;
  }

  /** Filled hole marker (small dot + ring), used for bolt holes/slots. */
  hole(cx: number, cy: number, diaMm: number, slotLenMm = 0): this {
    const rad = Math.max(diaMm / 2, this.w / 400);
    if (slotLenMm > diaMm) {
      // Draw an obround slot centred at (cx,cy), long axis horizontal.
      const half = slotLenMm / 2 - rad;
      this.els.push(`<line x1="${r(cx - half)}" y1="${r(cy - rad)}" x2="${r(cx + half)}" y2="${r(cy - rad)}" ${this.stroke('thin')}/>`);
      this.els.push(`<line x1="${r(cx - half)}" y1="${r(cy + rad)}" x2="${r(cx + half)}" y2="${r(cy + rad)}" ${this.stroke('thin')}/>`);
      this.els.push(`<path d="M ${r(cx - half)} ${r(cy - rad)} A ${r(rad)} ${r(rad)} 0 0 0 ${r(cx - half)} ${r(cy + rad)}" fill="none" ${this.stroke('thin')}/>`);
      this.els.push(`<path d="M ${r(cx + half)} ${r(cy - rad)} A ${r(rad)} ${r(rad)} 0 0 1 ${r(cx + half)} ${r(cy + rad)}" fill="none" ${this.stroke('thin')}/>`);
    } else {
      this.els.push(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="none" ${this.stroke('thin')}/>`);
      this.els.push(`<line x1="${r(cx - rad * 1.6)}" y1="${r(cy)}" x2="${r(cx + rad * 1.6)}" y2="${r(cy)}" ${this.stroke('center')}/>`);
      this.els.push(`<line x1="${r(cx)}" y1="${r(cy - rad * 1.6)}" x2="${r(cx)}" y2="${r(cy + rad * 1.6)}" ${this.stroke('center')}/>`);
    }
    return this;
  }

  text(x: number, y: number, str: string, anchor: 'start' | 'middle' | 'end' = 'middle', sizeMm?: number, cls = 'lbl'): this {
    const fs = sizeMm ?? this.font;
    this.els.push(`<text x="${r(x)}" y="${r(y)}" font-size="${r(fs)}" text-anchor="${anchor}" class="${cls}">${esc(str)}</text>`);
    // Estimate the drawn text box so fit() keeps labels inside the viewBox.
    const wpx = String(str).length * fs * 0.6;
    const x0 = anchor === 'start' ? x : anchor === 'end' ? x - wpx : x - wpx / 2;
    this.ex(x0, y - fs); this.ex(x0 + wpx, y + fs * 0.35);
    return this;
  }

  /** Filled polygon with an explicit fill colour (shaded iso faces, plates). */
  polyFill(points: Array<[number, number]>, fill: string, cls = 'thin', opacity = 1): this {
    if (points.length === 0) return this;
    const d = points.map(p => `${r(p[0])},${r(p[1])}`).join(' ');
    const op = opacity < 1 ? ` fill-opacity="${opacity}"` : '';
    this.els.push(`<polygon points="${d}" fill="${esc(fill)}"${op} ${this.stroke(cls)}/>`);
    for (const p of points) this.ex(p[0], p[1]);
    return this;
  }

  /** Leader: arrow at (tx,ty), elbow, then horizontal run to the text. */
  leader(tx: number, ty: number, ex: number, ey: number, label: string, sizeMm?: number): this {
    const fs = sizeMm ?? this.font * 0.85;
    const right = ex >= tx;
    const runEnd = ex + (right ? fs * 0.6 : -fs * 0.6);
    this.line(tx, ty, ex, ey, 'dim').line(ex, ey, runEnd, ey, 'dim');
    // Arrow head at target.
    const ang = Math.atan2(ty - ey, tx - ex);
    const ah = fs * 0.9;
    this.polyFill([
      [tx, ty],
      [tx - ah * Math.cos(ang - 0.28), ty - ah * Math.sin(ang - 0.28)],
      [tx - ah * Math.cos(ang + 0.28), ty - ah * Math.sin(ang + 0.28)],
    ], 'currentColor', 'dim');
    this.text(runEnd + (right ? fs * 0.3 : -fs * 0.3), ey + fs * 0.32, label, right ? 'start' : 'end', fs, 'note');
    return this;
  }

  /** Numbered balloon (part callout) with a leader back to the target point. */
  balloon(tx: number, ty: number, cx: number, cy: number, label: string, radMm?: number): this {
    const rad = radMm ?? this.font * 0.95;
    this.line(tx, ty, cx, cy, 'dim');
    this.els.push(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="#fff" ${this.stroke('dim')}/>`);
    this.text(cx, cy + rad * 0.42, label, 'middle', rad * 1.15, 'note');
    return this;
  }

  /** Circular arc (deg, 0° = +x, CCW positive in screen coords). */
  arcDeg(cx: number, cy: number, rad: number, a0: number, a1: number, cls = 'thin'): this {
    const p = (a: number): [number, number] => [cx + rad * Math.cos(a * Math.PI / 180), cy + rad * Math.sin(a * Math.PI / 180)];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweep = a1 > a0 ? 1 : 0;
    this.els.push(`<path d="M ${r(x0)} ${r(y0)} A ${r(rad)} ${r(rad)} 0 ${large} ${sweep} ${r(x1)} ${r(y1)}" fill="none" ${this.stroke(cls)}/>`);
    return this;
  }

  /** Ground / concrete hatch ticks below the line (x1,y)→(x2,y). */
  hatch(x1: number, x2: number, y: number, tickMm?: number): this {
    const t = tickMm ?? Math.abs(x2 - x1) / 26;
    const n = Math.max(4, Math.round(Math.abs(x2 - x1) / (t * 1.7)));
    for (let i = 0; i <= n; i++) {
      const gx = x1 + ((x2 - x1) * i) / n;
      this.line(gx, y, gx - t, y + t, 'thin');
    }
    return this;
  }

  /** Filled dimension arrowhead at (x,y) pointing along `ang` radians. */
  private arrow(x: number, y: number, ang: number): void {
    const s = this.font * 0.85;
    const p1 = [x - s * Math.cos(ang - 0.24), y - s * Math.sin(ang - 0.24)];
    const p2 = [x - s * Math.cos(ang + 0.24), y - s * Math.sin(ang + 0.24)];
    this.els.push(`<polygon points="${r(x)},${r(y)} ${r(p1[0])},${r(p1[1])} ${r(p2[0])},${r(p2[1])}" fill="currentColor" class="dim"/>`);
  }

  /**
   * Horizontal dimension between x1..x2 at height `y`: extension (witness)
   * lines from `extFromY` (when given), filled arrowheads, centred label.
   */
  dimH(x1: number, x2: number, y: number, label: string, extFromY?: number): this {
    const t = this.font * 0.5;
    if (extFromY !== undefined) {
      const over = Math.sign(y - extFromY || 1) * t;
      this.line(x1, extFromY, x1, y + over, 'thin');
      this.line(x2, extFromY, x2, y + over, 'thin');
    } else {
      this.tick(x1, y); this.tick(x2, y);
    }
    this.line(x1, y, x2, y, 'dim');
    const inward = Math.abs(x2 - x1) > this.font * 3.4;
    this.arrow(x1, y, inward ? Math.PI : 0);
    this.arrow(x2, y, inward ? 0 : Math.PI);
    this.text((x1 + x2) / 2, y - t, label, 'middle', this.font * 0.9, 'dimtxt');
    return this;
  }

  /**
   * Vertical dimension between y1..y2 at abscissa `x`: extension lines from
   * `extFromX` (when given), filled arrowheads, rotated centred label.
   */
  dimV(y1: number, y2: number, x: number, label: string, extFromX?: number): this {
    const t = this.font * 0.5;
    if (extFromX !== undefined) {
      const over = Math.sign(x - extFromX || 1) * t;
      this.line(extFromX, y1, x + over, y1, 'thin');
      this.line(extFromX, y2, x + over, y2, 'thin');
    } else {
      this.tick(x, y1, true); this.tick(x, y2, true);
    }
    this.line(x, y1, x, y2, 'dim');
    const inward = Math.abs(y2 - y1) > this.font * 3.4;
    const dirTop = y1 < y2 ? -1 : 1;
    this.arrow(x, y1, (inward ? dirTop : -dirTop) * Math.PI / 2);
    this.arrow(x, y2, (inward ? -dirTop : dirTop) * Math.PI / 2);
    const tx = x - this.font * 0.85;
    this.els.push(`<text x="${r(tx)}" y="${r((y1 + y2) / 2)}" font-size="${r(this.font * 0.9)}" text-anchor="middle" class="dimtxt" transform="rotate(-90 ${r(tx)} ${r((y1 + y2) / 2)})">${esc(label)}</text>`);
    this.ex(tx - this.font, Math.min(y1, y2)); this.ex(x + this.font * 0.5, Math.max(y1, y2));
    return this;
  }

  private tick(x: number, y: number, vertical = false): void {
    const s = this.font * 0.45;
    if (vertical) this.line(x - s, y, x + s, y, 'dim');
    else this.line(x, y - s, x, y + s, 'dim');
  }

  /** Aligned dimension along (x1,y1)→(x2,y2), offset perpendicular by `off`. */
  dimA(x1: number, y1: number, x2: number, y2: number, off: number, label: string, sizeMm?: number): this {
    const dx = x2 - x1, dy = y2 - y1;
    const L = Math.hypot(dx, dy) || 1;
    const nx = (-dy / L) * off, ny = (dx / L) * off;
    const ax = x1 + nx, ay = y1 + ny, bx = x2 + nx, by = y2 + ny;
    const fs = sizeMm ?? this.font * 0.9;
    this.line(x1, y1, ax, ay, 'thin').line(x2, y2, bx, by, 'thin');   // extension lines
    this.line(ax, ay, bx, by, 'dim');
    // End ticks perpendicular to the dimension line.
    const t = fs * 0.45;
    const px = (-dy / L) * t, py = (dx / L) * t;
    this.line(ax - px, ay - py, ax + px, ay + py, 'dim');
    this.line(bx - px, by - py, bx + px, by + py, 'dim');
    let ang = Math.atan2(dy, dx) * 180 / Math.PI;
    if (ang > 90 || ang < -90) ang += 180;
    // Label sits just off the dimension line (on the offset side), rotated to match.
    const so = off >= 0 ? 1 : -1;
    const tx = (ax + bx) / 2 + (-dy / L) * fs * 0.55 * so;
    const ty = (ay + by) / 2 + (dx / L) * fs * 0.55 * so;
    this.els.push(`<text x="${r(tx)}" y="${r(ty)}" font-size="${r(fs)}" text-anchor="middle" class="dimtxt" transform="rotate(${r(ang)} ${r(tx)} ${r(ty)})">${esc(label)}</text>`);
    this.ex(Math.min(ax, bx) - fs, Math.min(ay, by) - fs);
    this.ex(Math.max(ax, bx) + fs, Math.max(ay, by) + fs);
    return this;
  }

  /** Dashed detail-boundary circle with a letter label (CAD detail marker). */
  detailCircle(cx: number, cy: number, rad: number, label: string): this {
    this.els.push(`<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(rad)}" fill="none" class="detailc" vector-effect="non-scaling-stroke"/>`);
    this.text(cx + rad * 0.86, cy - rad * 0.86, label, 'start', rad * 0.55, 'dimtxt');
    this.ex(cx - rad, cy - rad); this.ex(cx + rad * 1.6, cy + rad);
    return this;
  }

  toSvg(preserveAspect = true): string {
    return `<svg viewBox="${r(this.x)} ${r(this.y)} ${r(this.w)} ${r(this.h)}" `
      + `preserveAspectRatio="${preserveAspect ? 'xMidYMid meet' : 'none'}" class="fab-svg">${this.els.join('')}</svg>`;
  }
}

function r(n: number): number {
  return Math.round(n * 100) / 100;
}

// ── Cross-section outlines (single-line fabrication representation) ───────────

/** Build a mm-accurate cross-section outline for a steel profile. */
export function sectionOutline(p: ProfileConfig): SectionOutline {
  const t = p.thicknessMm;
  const d = p.dimensionsMm;
  if (p.profile === 'c_channel') {
    const w = d.width || 41, h = d.height || 41;
    // C opening to the right.
    return outline([[
      [0, 0], [w, 0], [w, t], [t, t], [t, h - t], [w, h - t], [w, h], [0, h],
    ]], [], w, h, true);
  }
  if (p.profile === 'hat_channel') {
    const tw = d.topWidth || 40, h = d.height || 30, bl = d.bottomLip || 20;
    const full = tw + 2 * bl;
    // Top-hat / omega: flat top at y=0, lips out at y=h.
    return outline([[
      [0, h], [bl, h], [bl, 0], [bl + tw, 0], [bl + tw, h], [full, h],
    ]], [], full, h, false);
  }
  if (p.profile === 'shs') {
    const w = d.width || 100, h = d.height || 100;
    return outline([
      rectPts(0, 0, w, h),
      rectPts(t, t, w - 2 * t, h - 2 * t),
    ], [], w, h, true);
  }
  if (p.profile === 'chs') {
    const dia = d.diameter || 100;
    return { paths: [], circles: [[dia / 2, dia / 2, dia / 2], [dia / 2, dia / 2, dia / 2 - t]], widthMm: dia, heightMm: dia };
  }
  // l_angle
  const l1 = d.leg1 || 50, l2 = d.leg2 || 50;
  return outline([[
    [0, 0], [l1, 0], [l1, t], [t, t], [t, l2], [0, l2],
  ]], [], l1, l2, true);
}

/** Reconstruct a drawable ProfileConfig from an as-built structural member. */
export function profileFromMember(m: {
  profile?: StructuralProfileType; sectionW: number; sectionH: number; thicknessMm?: number; material: StructuralMaterial;
}): ProfileConfig {
  const wMm = Math.round(m.sectionW * 1000);
  const hMm = Math.round(m.sectionH * 1000);
  const t = m.thicknessMm ?? 2;
  const base = { thicknessMm: t, material: m.material, source: 'preset' as const };
  switch (m.profile) {
    case 'hat_channel': {
      const bl = 20;
      return { ...base, profile: 'hat_channel', dimensionsMm: { topWidth: Math.max(20, wMm - 2 * bl), height: hMm, bottomLip: bl } };
    }
    case 'c_channel': return { ...base, profile: 'c_channel', dimensionsMm: { width: wMm, height: hMm } };
    case 'chs': return { ...base, profile: 'chs', dimensionsMm: { diameter: wMm } };
    case 'l_angle': return { ...base, profile: 'l_angle', dimensionsMm: { leg1: wMm, leg2: hMm } };
    case 'shs':
    default: return { ...base, profile: 'shs', dimensionsMm: { width: wMm, height: hMm } };
  }
}

function outline(paths: Array<Array<[number, number]>>, circles: Array<[number, number, number]>, w: number, h: number, closed: boolean): SectionOutline {
  return { paths: paths.map(points => ({ points, closed })), circles, widthMm: w, heightMm: h };
}

function rectPts(x: number, y: number, w: number, h: number): Array<[number, number]> {
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}
