// =============================================================================
// Minimal AutoCAD DXF (R12 / AC1009) writer
//
// R12 ASCII is the most widely-readable DXF flavour — every CAD package and
// viewer (AutoCAD, BricsCAD, LibreCAD, DraftSight, online viewers) imports it.
// This writer emits the four sections a drawing needs: HEADER (extents),
// TABLES (layers with colours), ENTITIES (geometry) and EOF.
//
// DXF is a group-code / value text format: each value is preceded by an
// integer "group code" line. Coordinates: code 10/20/30 = X/Y/Z of first
// point, 11/21 = second point, 40 = radius/height, 8 = layer, 1 = text, etc.
//
// NOTE: CAD Y is up; screen/canvas Y is down. Callers must flip Y before
// passing coordinates here (see LayoutDxfExport).
// =============================================================================

export interface DxfLayer {
  name: string;
  /** AutoCAD Color Index (1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 magenta,
   *  7 white/black, 8 dark-grey). */
  color: number;
}

interface Pt { x: number; y: number; }
export interface Pt3 { x: number; y: number; z: number; }

export class DxfWriter {
  private layers: DxfLayer[] = [];
  private entities: string[] = [];
  private min: Pt = { x: Infinity, y: Infinity };
  private max: Pt = { x: -Infinity, y: -Infinity };
  /** $INSUNITS code — 6 = metres (default, layout exports), 4 = millimetres
   *  (fabrication drawings). Only affects scale interpretation in external CAD. */
  private unitsCode: number;

  constructor(unitsCode = 6) { this.unitsCode = unitsCode; }

  addLayer(name: string, color: number): this {
    if (!this.layers.some(l => l.name === name)) this.layers.push({ name, color });
    return this;
  }

  private track(x: number, y: number) {
    if (x < this.min.x) this.min.x = x;
    if (y < this.min.y) this.min.y = y;
    if (x > this.max.x) this.max.x = x;
    if (y > this.max.y) this.max.y = y;
  }

  private push(...codeValuePairs: Array<[number, string | number]>) {
    for (const [code, value] of codeValuePairs) {
      this.entities.push(String(code));
      this.entities.push(typeof value === 'number' ? fmt(value) : value);
    }
  }

  line(layer: string, a: Pt, b: Pt): this {
    this.track(a.x, a.y); this.track(b.x, b.y);
    this.push([0, 'LINE'], [8, layer], [10, a.x], [20, a.y], [30, 0], [11, b.x], [21, b.y], [31, 0]);
    return this;
  }

  /** Closed or open polyline (R12 POLYLINE + VERTEX + SEQEND). */
  polyline(layer: string, pts: Pt[], closed = true): this {
    if (pts.length < 2) return this;
    this.push([0, 'POLYLINE'], [8, layer], [66, 1], [10, 0], [20, 0], [30, 0], [70, closed ? 1 : 0]);
    for (const p of pts) {
      this.track(p.x, p.y);
      this.push([0, 'VERTEX'], [8, layer], [10, p.x], [20, p.y], [30, 0]);
    }
    this.push([0, 'SEQEND'], [8, layer]);
    return this;
  }

  circle(layer: string, center: Pt, radius: number): this {
    this.track(center.x - radius, center.y - radius);
    this.track(center.x + radius, center.y + radius);
    this.push([0, 'CIRCLE'], [8, layer], [10, center.x], [20, center.y], [30, 0], [40, radius]);
    return this;
  }

  /** Circular arc. Angles are in degrees, measured CCW from +X (DXF convention). */
  arc(layer: string, center: Pt, radius: number, startAngle: number, endAngle: number): this {
    this.track(center.x - radius, center.y - radius);
    this.track(center.x + radius, center.y + radius);
    this.push([0, 'ARC'], [8, layer], [10, center.x], [20, center.y], [30, 0], [40, radius], [50, startAngle], [51, endAngle]);
    return this;
  }

  /** Single point marker. */
  point(layer: string, pos: Pt): this {
    this.track(pos.x, pos.y);
    this.push([0, 'POINT'], [8, layer], [10, pos.x], [20, pos.y], [30, 0]);
    return this;
  }

  /** Ellipse. Angles are in degrees, measured CCW from +X. */
  ellipse(layer: string, center: Pt, majorAxis: Pt, ratio: number, startAngle: number, endAngle: number): this {
    const r = Math.hypot(majorAxis.x, majorAxis.y);
    this.track(center.x - r, center.y - r);
    this.track(center.x + r, center.y + r);
    this.push([0, 'ELLIPSE'], [8, layer], [10, center.x], [20, center.y], [30, 0], [11, majorAxis.x], [21, majorAxis.y], [31, 0], [40, ratio], [41, startAngle * Math.PI / 180], [42, endAngle * Math.PI / 180]);
    return this;
  }

  /** 3D line (retains real Z). */
  line3d(layer: string, a: Pt3, b: Pt3): this {
    this.track(a.x, a.y); this.track(b.x, b.y);
    this.push([0, 'LINE'], [8, layer], [10, a.x], [20, a.y], [30, a.z], [11, b.x], [21, b.y], [31, b.z]);
    return this;
  }

  /**
   * 3D planar face (triangle or quad). A degenerate 4th vertex is auto-filled
   * from the 3rd so triangles render correctly (DXF 3DFACE convention).
   */
  face3d(layer: string, a: Pt3, b: Pt3, c: Pt3, d?: Pt3): this {
    const d4 = d ?? c;
    for (const p of [a, b, c, d4]) this.track(p.x, p.y);
    this.push(
      [0, '3DFACE'], [8, layer],
      [10, a.x], [20, a.y], [30, a.z],
      [11, b.x], [21, b.y], [31, b.z],
      [12, c.x], [22, c.y], [32, c.z],
      [13, d4.x], [23, d4.y], [33, d4.z],
    );
    return this;
  }

  /** Single-line text. `align` sets the horizontal justification (72 group). */
  text(layer: string, pos: Pt, height: number, value: string, align: 'left' | 'center' | 'right' = 'left'): this {
    this.track(pos.x, pos.y);
    const justify = align === 'center' ? 1 : align === 'right' ? 2 : 0;
    this.push([0, 'TEXT'], [8, layer], [10, pos.x], [20, pos.y], [30, 0], [40, height], [1, sanitizeText(value)], [72, justify]);
    if (justify !== 0) this.push([11, pos.x], [21, pos.y], [31, 0]);
    return this;
  }

  /** Aligned linear dimension drawn as an exploded set of lines + text
   *  (portable across all readers, no DIMSTYLE dependency). */
  dimension(layer: string, a: Pt, b: Pt, offset: number, textHeight: number): this {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len; // unit normal
    const a2 = { x: a.x + nx * offset, y: a.y + ny * offset };
    const b2 = { x: b.x + nx * offset, y: b.y + ny * offset };
    this.line(layer, a, a2);            // extension line 1
    this.line(layer, b, b2);            // extension line 2
    this.line(layer, a2, b2);           // dimension line
    const mid = { x: (a2.x + b2.x) / 2 + nx * textHeight * 0.6, y: (a2.y + b2.y) / 2 + ny * textHeight * 0.6 };
    this.text(layer, mid, textHeight, `${len.toFixed(2)}`, 'center');
    return this;
  }

  toDxf(): string {
    // Guard against empty drawings.
    const minX = isFinite(this.min.x) ? this.min.x : 0;
    const minY = isFinite(this.min.y) ? this.min.y : 0;
    const maxX = isFinite(this.max.x) ? this.max.x : 100;
    const maxY = isFinite(this.max.y) ? this.max.y : 100;

    const out: string[] = [];
    const w = (code: number, value: string | number) => { out.push(String(code)); out.push(typeof value === 'number' ? fmt(value) : value); };

    // HEADER — drawing extents so the viewer zooms to fit.
    w(0, 'SECTION'); w(2, 'HEADER');
    w(9, '$ACADVER'); w(1, 'AC1009');
    w(9, '$INSUNITS'); w(70, this.unitsCode); // 6 = metres, 4 = millimetres
    w(9, '$EXTMIN'); w(10, minX); w(20, minY); w(30, 0);
    w(9, '$EXTMAX'); w(10, maxX); w(20, maxY); w(30, 0);
    w(0, 'ENDSEC');

    // TABLES — layer definitions.
    w(0, 'SECTION'); w(2, 'TABLES');
    w(0, 'TABLE'); w(2, 'LAYER'); w(70, this.layers.length);
    for (const layer of this.layers) {
      w(0, 'LAYER'); w(2, layer.name); w(70, 0); w(62, layer.color); w(6, 'CONTINUOUS');
    }
    w(0, 'ENDTAB'); w(0, 'ENDSEC');

    // ENTITIES.
    w(0, 'SECTION'); w(2, 'ENTITIES');
    for (const line of this.entities) out.push(line);
    w(0, 'ENDSEC');

    w(0, 'EOF');
    return out.join('\n') + '\n';
  }
}

function fmt(n: number): string {
  if (!isFinite(n)) return '0';
  // DXF wants a plain decimal; trim to 4 dp without exponent notation.
  return (Math.round(n * 10000) / 10000).toString();
}

/** DXF R12 text can't contain raw newlines; strip control chars. */
function sanitizeText(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').replace(/[\x00-\x1f]/g, '');
}
