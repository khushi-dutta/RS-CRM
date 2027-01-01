// =============================================================================
// DXF reader + round-trip (read → edit model → serialize) tests
// =============================================================================

import { describe, it, expect } from 'vitest';
import { DxfWriter } from '../DxfWriter';
import { parseDxf, computeBounds } from '../DxfReader';
import { serializeCad } from '../CadDxfSerialize';

function buildSample(): string {
  const w = new DxfWriter();
  w.addLayer('WALLS', 5).addLayer('NOTES', 3);
  w.line('WALLS', { x: 0, y: 0 }, { x: 10, y: 0 });
  w.polyline('WALLS', [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 6 }, { x: 0, y: 6 }], true);
  w.circle('WALLS', { x: 5, y: 3 }, 1.5);
  w.arc('WALLS', { x: 2, y: 2 }, 1, 0, 90);
  w.text('NOTES', { x: 1, y: 5 }, 0.5, 'ROOM A', 'left');
  w.point('NOTES', { x: 9, y: 5 });
  return w.toDxf();
}

describe('parseDxf', () => {
  it('reads every emitted entity type back out', () => {
    const doc = parseDxf(buildSample());
    const kinds = doc.entities.map(e => e.type).sort();
    expect(kinds).toEqual(['arc', 'circle', 'line', 'point', 'polyline', 'text'].sort());
  });

  it('recovers layers and their colours', () => {
    const doc = parseDxf(buildSample());
    const walls = doc.layers.find(l => l.name === 'WALLS');
    const notes = doc.layers.find(l => l.name === 'NOTES');
    expect(walls?.color).toBe(5);
    expect(notes?.color).toBe(3);
  });

  it('preserves geometry values', () => {
    const doc = parseDxf(buildSample());
    const circle = doc.entities.find(e => e.type === 'circle');
    expect(circle).toMatchObject({ type: 'circle', center: { x: 5, y: 3 }, radius: 1.5 });
    const line = doc.entities.find(e => e.type === 'line');
    expect(line).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 10, y: 0 } });
    const pl = doc.entities.find(e => e.type === 'polyline') as any;
    expect(pl.points).toHaveLength(4);
    expect(pl.closed).toBe(true);
  });

  it('reads text content and position', () => {
    const doc = parseDxf(buildSample());
    const text = doc.entities.find(e => e.type === 'text') as any;
    expect(text.value).toBe('ROOM A');
    expect(text.pos).toEqual({ x: 1, y: 5 });
  });

  it('returns an empty document without throwing on garbage input', () => {
    const doc = parseDxf('not a dxf file\nreally not');
    expect(doc.entities).toHaveLength(0);
    expect(doc.bounds).toBeNull();
  });

  it('computes bounds over all entities', () => {
    const doc = parseDxf(buildSample());
    const b = computeBounds(doc.entities)!;
    expect(b.minX).toBeLessThanOrEqual(0);
    expect(b.maxX).toBeGreaterThanOrEqual(10);
  });
});

describe('round-trip (parse → serialize → parse)', () => {
  it('is stable in entity count and geometry across a full cycle', () => {
    const first = parseDxf(buildSample());
    const dxf2 = serializeCad(first.entities, first.layers);
    const second = parseDxf(dxf2);
    expect(second.entities).toHaveLength(first.entities.length);

    const c1 = first.entities.find(e => e.type === 'circle') as any;
    const c2 = second.entities.find(e => e.type === 'circle') as any;
    expect(c2.radius).toBeCloseTo(c1.radius, 4);
    expect(c2.center.x).toBeCloseTo(c1.center.x, 4);

    // Layers survive the trip.
    expect(second.layers.find(l => l.name === 'WALLS')?.color).toBe(5);
  });

  it('serializes an edited model with an undeclared layer', () => {
    const dxf = serializeCad(
      [{ type: 'line', id: 'x', layer: 'NEWLAYER', a: { x: 0, y: 0 }, b: { x: 1, y: 1 } }],
      [],
    );
    expect(dxf).toContain('NEWLAYER');
    const doc = parseDxf(dxf);
    expect(doc.entities).toHaveLength(1);
  });
});
