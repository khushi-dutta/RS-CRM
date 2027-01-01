// =============================================================================
// CadEntity[] → DXF (R12 ASCII) serializer
//
// Round-trips the editable CAD model produced by DxfReader / edited in the CAD
// editor back to a DXF string. Layers are collected from the entities (plus any
// explicitly-provided layer table) so colours survive the round-trip.
// =============================================================================

import { DxfWriter } from './DxfWriter';
import type { CadEntity, CadLayer } from './DxfReader';

export function serializeCad(entities: CadEntity[], layers: CadLayer[] = []): string {
  const dxf = new DxfWriter();

  // Register every known layer, then any referenced by entities but not declared.
  const declared = new Set<string>();
  for (const l of layers) { dxf.addLayer(l.name, l.color); declared.add(l.name); }
  for (const e of entities) {
    if (!declared.has(e.layer)) { dxf.addLayer(e.layer, e.color ?? 7); declared.add(e.layer); }
  }
  // Ensure the default layer '0' always exists.
  if (!declared.has('0')) dxf.addLayer('0', 7);

  for (const e of entities) {
    switch (e.type) {
      case 'line': dxf.line(e.layer, e.a, e.b); break;
      case 'circle': dxf.circle(e.layer, e.center, e.radius); break;
      case 'arc': dxf.arc(e.layer, e.center, e.radius, e.startAngle, e.endAngle); break;
      case 'polyline': dxf.polyline(e.layer, e.points, e.closed); break;
      case 'text': dxf.text(e.layer, e.pos, e.height, e.value, e.align ?? 'left'); break;
      case 'point': dxf.point(e.layer, e.pos); break;
    }
  }

  return dxf.toDxf();
}
