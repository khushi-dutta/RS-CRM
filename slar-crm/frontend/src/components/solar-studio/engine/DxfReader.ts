// =============================================================================
// AutoCAD DXF reader (ASCII, R12 / AC1009 and most later ASCII flavours)
//
// Parses the ENTITIES section of a DXF file into a flat list of primitive
// entities the CAD editor can render and manipulate. DXF is a group-code /
// value text format: pairs of lines (integer code, then value). This reader
// walks those pairs, groups them by entity, and maps the common entity types
// to a small, editable model.
//
// Coordinates are kept in DXF/world space (CAD Y-up). The editor is responsible
// for flipping Y for screen display. Supported entities: LINE, CIRCLE, ARC,
// LWPOLYLINE, POLYLINE (+VERTEX), TEXT, MTEXT, POINT, ELLIPSE, INSERT (BLOCK).
// Unknown entities are skipped so partial imports still succeed.
// =============================================================================

export type CadEntity =
  | { type: 'line'; id: string; layer: string; color?: number; a: Pt; b: Pt }
  | { type: 'circle'; id: string; layer: string; color?: number; center: Pt; radius: number }
  | { type: 'arc'; id: string; layer: string; color?: number; center: Pt; radius: number; startAngle: number; endAngle: number }
  | { type: 'polyline'; id: string; layer: string; color?: number; points: Pt[]; closed: boolean }
  | { type: 'text'; id: string; layer: string; color?: number; pos: Pt; height: number; value: string; align?: 'left' | 'center' | 'right' }
  | { type: 'point'; id: string; layer: string; color?: number; pos: Pt }
  | { type: 'ellipse'; id: string; layer: string; color?: number; center: Pt; majorAxis: Pt; ratio: number; startAngle: number; endAngle: number };

export interface Pt { x: number; y: number; }

export interface CadLayer { name: string; color: number; }

export interface DxfDocument {
  entities: CadEntity[];
  layers: CadLayer[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number } | null;
}

interface Pair { code: number; value: string; }

let idCounter = 0;
function nextId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

/** Tokenise the DXF text into (code, value) pairs. */
function tokenize(text: string): Pair[] {
  // DXF lines can use \r\n or \n; values may contain leading/trailing spaces
  // that are significant for text but not for codes.
  const lines = text.split(/\r\n|\r|\n/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) { i -= 1; continue; } // resync on stray blank line
    pairs.push({ code, value: lines[i + 1] ?? '' });
  }
  return pairs;
}

/** DXF ACI colour index → whether an explicit colour was set (0/256 = BYBLOCK/BYLAYER). */
function normalizeColor(v: number | undefined): number | undefined {
  if (v == null || v === 0 || v === 256) return undefined;
  return v;
}

export function parseDxf(text: string): DxfDocument {
  const pairs = tokenize(text);
  const entities: CadEntity[] = [];
  const layers: CadLayer[] = [];
  const layerSeen = new Set<string>();
  const blocks = new Map<string, CadEntity[]>();

  let i = 0;
  const n = pairs.length;

  // ── 1. Parse TABLES for layer definitions ──────────────
  for (i = 0; i < n; i++) {
    if (pairs[i].code === 2 && pairs[i].value.trim() === 'LAYER' && i > 0 && pairs[i - 1].value.trim() === 'TABLE') {
      let cur: Partial<CadLayer> = {};
      for (i++; i < n; i++) {
        const { code, value } = pairs[i];
        if (code === 0) {
          if (cur.name && !layerSeen.has(cur.name)) { layers.push({ name: cur.name, color: cur.color ?? 7 }); layerSeen.add(cur.name); }
          if (value.trim() === 'ENDTAB') break;
          cur = {};
        } else if (code === 2) cur.name = value.trim();
        else if (code === 62) cur.color = Math.abs(parseInt(value, 10)) || 7;
      }
      break;
    }
  }

  // ── 2. Parse BLOCKS section ──────────────
  for (i = 0; i < n - 1; i++) {
    if (pairs[i].code === 0 && pairs[i].value.trim() === 'SECTION' &&
        pairs[i + 1].code === 2 && pairs[i + 1].value.trim() === 'BLOCKS') {
      let j = i + 2;
      while (j < n) {
        if (pairs[j].code === 0 && pairs[j].value.trim() === 'ENDSEC') break;
        if (pairs[j].code === 0 && pairs[j].value.trim() === 'BLOCK') {
          let blockName = '';
          let k = j + 1;
          for (; k < n && pairs[k].code !== 0; k++) {
            if (pairs[k].code === 2) blockName = pairs[k].value.trim();
          }
          const blockEntities: CadEntity[] = [];
          j = k;
          while (j < n) {
            if (pairs[j].code === 0 && pairs[j].value.trim() === 'ENDBLK') {
              j++; 
              while (j < n && pairs[j].code !== 0) j++;
              break;
            }
            if (pairs[j].code !== 0) { j++; continue; }
            
            const kind = pairs[j].value.trim();
            const body: Pair[] = [];
            k = j + 1;
            for (; k < n && pairs[k].code !== 0; k++) body.push(pairs[k]);
            
            const result = parseEntityBody(kind, body, pairs, j);
            if (result) {
              if (Array.isArray(result)) {
                blockEntities.push(result[0]);
                j = result[1];
                continue;
              } else {
                blockEntities.push(result);
              }
            }
            j = k;
          }
          if (blockName) blocks.set(blockName, blockEntities);
        } else {
          j++;
        }
      }
      break;
    }
  }

  // ── 3. Parse ENTITIES section ──────────────
  let start = -1;
  for (i = 0; i < n - 1; i++) {
    if (pairs[i].code === 0 && pairs[i].value.trim() === 'SECTION' &&
        pairs[i + 1].code === 2 && pairs[i + 1].value.trim() === 'ENTITIES') {
      start = i + 2;
      break;
    }
  }
  
  if (start !== -1) {
    i = start;
    while (i < n) {
      if (pairs[i].code !== 0) { i++; continue; }
      const kind = pairs[i].value.trim();
      if (kind === 'ENDSEC' || kind === 'EOF') break;

      const body: Pair[] = [];
      let j = i + 1;
      for (; j < n && pairs[j].code !== 0; j++) body.push(pairs[j]);

      if (kind === 'INSERT') {
        const insts = parseInsert(body, blocks);
        for (const inst of insts) entities.push(inst);
        i = j;
        continue;
      }

      const result = parseEntityBody(kind, body, pairs, i);
      if (result) {
        if (Array.isArray(result)) {
          entities.push(result[0]);
          i = result[1];
          continue;
        } else {
          entities.push(result);
        }
      }
      i = j;
    }
  }

  return { entities, layers, bounds: computeBounds(entities) };
}

// ── Per-entity parsers ───────────────────────────────────────────────────────

function parseEntityBody(kind: string, body: Pair[], pairs: Pair[], headerIndex: number): CadEntity | [CadEntity, number] | null {
  switch (kind) {
    case 'LINE': return parseLine(body);
    case 'CIRCLE': return parseCircle(body);
    case 'ARC': return parseArc(body);
    case 'LWPOLYLINE': return parseLwPolyline(body);
    case 'TEXT':
    case 'MTEXT': return parseText(body, kind === 'MTEXT');
    case 'POINT': return parsePoint(body);
    case 'ELLIPSE': return parseEllipse(body);
    case 'POLYLINE': {
      const { entity, nextIndex } = parseOldPolyline(pairs, headerIndex, body);
      return [entity, nextIndex];
    }
    default: return null;
  }
}

function grab(body: Pair[]) {
  const first = new Map<number, string>();
  const all: Pair[] = body;
  for (const p of body) if (!first.has(p.code)) first.set(p.code, p.value);
  const num = (code: number, def = 0) => { const v = first.get(code); return v == null ? def : parseFloat(v); };
  const str = (code: number, def = '') => (first.get(code) ?? def).trim();
  const layer = str(8, '0');
  const color = normalizeColor(first.has(62) ? parseInt(first.get(62)!, 10) : undefined);
  return { num, str, layer, color, all };
}

function parseLine(body: Pair[]): CadEntity {
  const g = grab(body);
  return { type: 'line', id: nextId('line'), layer: g.layer, color: g.color,
    a: { x: g.num(10), y: g.num(20) }, b: { x: g.num(11), y: g.num(21) } };
}

function parseCircle(body: Pair[]): CadEntity {
  const g = grab(body);
  return { type: 'circle', id: nextId('circle'), layer: g.layer, color: g.color,
    center: { x: g.num(10), y: g.num(20) }, radius: g.num(40) };
}

function parseArc(body: Pair[]): CadEntity {
  const g = grab(body);
  return { type: 'arc', id: nextId('arc'), layer: g.layer, color: g.color,
    center: { x: g.num(10), y: g.num(20) }, radius: g.num(40),
    startAngle: g.num(50), endAngle: g.num(51) };
}

function parseLwPolyline(body: Pair[]): CadEntity {
  const g = grab(body);
  const points: Pt[] = [];
  let cur: Partial<Pt> = {};
  for (const p of g.all) {
    if (p.code === 10) { if (cur.x != null) { points.push({ x: cur.x, y: cur.y ?? 0 }); } cur = { x: parseFloat(p.value) }; }
    else if (p.code === 20) cur.y = parseFloat(p.value);
  }
  if (cur.x != null) points.push({ x: cur.x, y: cur.y ?? 0 });
  const closed = (g.num(70) & 1) === 1;
  return { type: 'polyline', id: nextId('pline'), layer: g.layer, color: g.color, points, closed };
}

function parseOldPolyline(pairs: Pair[], headerIndex: number, headerBody: Pair[]): { entity: CadEntity; nextIndex: number } {
  const g = grab(headerBody);
  const closed = (g.num(70) & 1) === 1;
  const points: Pt[] = [];
  const n = pairs.length;
  let i = headerIndex + 1 + headerBody.length; 
  while (i < n) {
    if (pairs[i].code !== 0) { i++; continue; }
    const kind = pairs[i].value.trim();
    if (kind === 'SEQEND') { i++; break; }
    if (kind === 'VERTEX') {
      const vb: Pair[] = [];
      let j = i + 1;
      for (; j < n && pairs[j].code !== 0; j++) vb.push(pairs[j]);
      const vg = grab(vb);
      points.push({ x: vg.num(10), y: vg.num(20) });
      i = j;
    } else { break; }
  }
  return { entity: { type: 'polyline', id: nextId('pline'), layer: g.layer, color: g.color, points, closed }, nextIndex: i };
}

function parseText(body: Pair[], isMtext: boolean): CadEntity {
  const g = grab(body);
  let value = g.str(1);
  if (isMtext) {
    // Collect 3, then 1
    const parts = g.all.filter(p => p.code === 3).map(p => p.value);
    value = (parts.join('') + value)
      .replace(/\\P/g, '\n') // true newline for mtext
      .replace(/\\[A-Za-z][^;]*;/g, '');
  }
  const justify = g.num(72);
  return { type: 'text', id: nextId('text'), layer: g.layer, color: g.color,
    pos: { x: g.num(10), y: g.num(20) }, height: g.num(40) || 1,
    value, align: justify === 1 ? 'center' : justify === 2 ? 'right' : 'left' };
}

function parsePoint(body: Pair[]): CadEntity {
  const g = grab(body);
  return { type: 'point', id: nextId('point'), layer: g.layer, color: g.color, pos: { x: g.num(10), y: g.num(20) } };
}

function parseEllipse(body: Pair[]): CadEntity {
  const g = grab(body);
  // center
  const cx = g.num(10), cy = g.num(20);
  // major axis endpoint (relative to center)
  const mx = g.num(11), my = g.num(21);
  const ratio = g.num(40, 1);
  // angles are in radians for ELLIPSE in DXF
  let startAngle = g.num(41, 0) * 180 / Math.PI;
  let endAngle = g.num(42, Math.PI * 2) * 180 / Math.PI;
  return { type: 'ellipse', id: nextId('ellipse'), layer: g.layer, color: g.color,
    center: { x: cx, y: cy }, majorAxis: { x: mx, y: my }, ratio,
    startAngle, endAngle };
}

function parseInsert(body: Pair[], blocks: Map<string, CadEntity[]>): CadEntity[] {
  const g = grab(body);
  const name = g.str(2);
  const blockEntities = blocks.get(name);
  if (!blockEntities) return [];
  
  const tx = g.num(10), ty = g.num(20);
  const sx = g.num(41, 1), sy = g.num(42, 1);
  const rot = g.num(50, 0) * Math.PI / 180;
  
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  
  const tr = (p: Pt): Pt => {
    // scale
    let x = p.x * sx;
    let y = p.y * sy;
    // rotate
    let rx = x * cos - y * sin;
    let ry = x * sin + y * cos;
    // translate
    return { x: rx + tx, y: ry + ty };
  };
  
  return blockEntities.map(e => {
    const clone = { ...e, id: nextId(e.type), layer: g.layer }; // Inherit layer from insert
    if (g.color !== undefined && clone.color === undefined) clone.color = g.color; // Inherit color if block is bylayer
    switch (clone.type) {
      case 'line': return { ...clone, a: tr(clone.a), b: tr(clone.b) };
      case 'circle': return { ...clone, center: tr(clone.center), radius: clone.radius * Math.max(Math.abs(sx), Math.abs(sy)) };
      case 'arc': return { ...clone, center: tr(clone.center), radius: clone.radius * Math.max(Math.abs(sx), Math.abs(sy)) }; 
      case 'polyline': return { ...clone, points: clone.points.map(tr) };
      case 'text': return { ...clone, pos: tr(clone.pos), height: clone.height * Math.abs(sy) };
      case 'point': return { ...clone, pos: tr(clone.pos) };
      case 'ellipse': return { ...clone, center: tr(clone.center), majorAxis: { x: clone.majorAxis.x * cos - clone.majorAxis.y * sin, y: clone.majorAxis.x * sin + clone.majorAxis.y * cos } }; 
      default: return clone;
    }
  });
}

// ── Bounds ───────────────────────────────────────────────────────────────────

export function computeBounds(entities: CadEntity[]): DxfDocument['bounds'] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const acc = (x: number, y: number) => { if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y; };
  for (const e of entities) {
    switch (e.type) {
      case 'line': acc(e.a.x, e.a.y); acc(e.b.x, e.b.y); break;
      case 'circle': case 'arc': acc(e.center.x - e.radius, e.center.y - e.radius); acc(e.center.x + e.radius, e.center.y + e.radius); break;
      case 'ellipse': {
        const rad = Math.hypot(e.majorAxis.x, e.majorAxis.y);
        acc(e.center.x - rad, e.center.y - rad); acc(e.center.x + rad, e.center.y + rad);
        break;
      }
      case 'polyline': for (const p of e.points) acc(p.x, p.y); break;
      case 'text': acc(e.pos.x, e.pos.y); acc(e.pos.x + e.value.length * e.height * 0.6, e.pos.y + e.height); break;
      case 'point': acc(e.pos.x, e.pos.y); break;
    }
  }
  if (!isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export { nextId as cadNextId };
