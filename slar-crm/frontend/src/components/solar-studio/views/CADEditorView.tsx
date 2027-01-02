// =============================================================================
// CAD Editor View — open, edit and export AutoCAD DXF drawings
//
// A lightweight 2D CAD editor built on Konva. It can:
//   • import a .dxf file (drag-drop or picker) via DxfReader
//   • pull the current solar design in as an editable drawing
//   • draw / edit LINE, CIRCLE, POLYLINE, TEXT, ARC entities on layers
//   • select, move and delete entities; pan and zoom the sheet
//   • export the edited drawing back to a .dxf file
//
// Coordinates are stored in CAD world space (Y-up, metres). The view maps
// world → screen manually (screen Y-down) so text renders upright.
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Line, Circle, Arc, Text, Rect, Ellipse } from 'react-konva';
import type Konva from 'konva';
import {
  Upload, Download, MousePointer2, Minus, Circle as CircleIcon,
  Spline, Type as TypeIcon, Trash2, Hand, LayoutGrid, Home,
} from 'lucide-react';
import { parseDxf, computeBounds, cadNextId, type CadEntity, type CadLayer, type Pt } from '../engine/DxfReader';
import { serializeCad } from '../engine/CadDxfSerialize';
import { exportLayoutDxf } from '../engine/LayoutDxfExport';
import { MODULE_DATABASE } from '../store/designStore';

type CadTool = 'select' | 'pan' | 'line' | 'circle' | 'polyline' | 'text' | 'arc';

// AutoCAD Color Index → hex (indices 1-9, the common set). Falls back to grey.
const ACI: Record<number, string> = {
  1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff',
  5: '#3b82f6', 6: '#ff00ff', 7: '#e5e7eb', 8: '#6b7280', 9: '#9ca3af',
};
const aciHex = (c?: number, layerColor = 7): string => ACI[c ?? layerColor] ?? ACI[layerColor] ?? '#e5e7eb';

export default function CADEditorView() {
  const store = useStudioStore();
  const wrapRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });

  const [entities, setEntities] = useState<CadEntity[]>([]);
  const [layers, setLayers] = useState<CadLayer[]>([{ name: '0', color: 7 }]);
  const [tool, setTool] = useState<CadTool>('select');
  const [activeLayer, setActiveLayer] = useState('0');
  
  // Selection can now hold multiple IDs
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [fileName, setFileName] = useState<string>('drawing.dxf');

  // View transform: world → screen.  screen = world * scale + pan (Y flipped).
  const [scale, setScale] = useState(20);
  const [pan, setPan] = useState({ x: 100, y: 400 });

  // In-progress drawing state.
  const [draft, setDraft] = useState<Pt[]>([]);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [snapPt, setSnapPt] = useState<Pt | null>(null);
  
  const dragRef = useRef<{ ids: string[]; start: Pt; origs: Map<string, CadEntity> } | null>(null);
  const panRef = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const boxSelectRef = useRef<{ startX: number; startY: number; curX: number; curY: number } | null>(null);

  // Inline text editing state
  const [editingText, setEditingText] = useState<{ id: string; value: string; pos: { x: number; y: number } } | null>(null);

  // ── Coordinate mapping ─────────────────────────────────────────────────────
  const toScreen = useCallback((p: Pt) => ({ x: p.x * scale + pan.x, y: -p.y * scale + pan.y }), [scale, pan]);
  const toWorld = useCallback((s: Pt) => ({ x: (s.x - pan.x) / scale, y: -(s.y - pan.y) / scale }), [scale, pan]);

  // ── Resize observer ─────────────────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ── Fit the drawing to the viewport ─────────────────────────────────────────
  const fitToView = useCallback((ents: CadEntity[] = entities) => {
    // Measured here: a drawing that is opened together with this view arrives before `size` is known
    const size = { w: wrapRef.current?.clientWidth || 800, h: wrapRef.current?.clientHeight || 600 };
    const b = computeBounds(ents);
    if (!b) { setScale(20); setPan({ x: size.w / 2, y: size.h / 2 }); return; }
    const pad = 60;
    const w = Math.max(b.maxX - b.minX, 1e-3);
    const h = Math.max(b.maxY - b.minY, 1e-3);
    const avail = { w: Math.max(size.w - 2 * pad, 100), h: Math.max(size.h - 2 * pad, 100) };
    let s = Math.min(avail.w / w, avail.h / h);
    if (!isFinite(s) || s <= 0) s = 20;
    s = Math.max(0.0005, Math.min(2000, s));
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    setScale(s);
    setPan({ x: size.w / 2 - cx * s, y: size.h / 2 + cy * s });
  }, [entities]);

  // ── Import ──────────────────────────────────────────────────────────────────
  const loadDxfText = useCallback((text: string, name: string) => {
    const doc = parseDxf(text);
    const layerList = doc.layers.length ? doc.layers : [{ name: '0', color: 7 }];
    setEntities(doc.entities);
    setLayers(layerList);
    setActiveLayer(layerList[0]?.name ?? '0');
    setSelectedIds(new Set());
    setFileName(name.replace(/\.dxf$/i, '') + '.dxf');
    // Defer fit until state + size are settled.
    setTimeout(() => fitToView(doc.entities), 0);
  }, [fitToView]);

  const onPickFile = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => loadDxfText(String(reader.result || ''), f.name);
    reader.readAsText(f);
    e.target.value = '';
  }, [loadDxfText]);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (!f || !/\.dxf$/i.test(f.name)) return;
    const reader = new FileReader();
    reader.onload = () => loadDxfText(String(reader.result || ''), f.name);
    reader.readAsText(f);
  }, [loadDxfText]);

  const entityCountRef = useRef(0);
  entityCountRef.current = entities.length;
  useEffect(() => {
    const seed = store.cadSeedDxf;
    if (!seed) return;
    const ok = entityCountRef.current === 0
      || window.confirm('Replace the current CAD drawing with the generated fabrication set? Unsaved edits will be lost.');
    if (ok) loadDxfText(seed.text, seed.name);
    store.consumeCadSeed();
  }, [store.cadSeedDxf, loadDxfText, store]);

  const loadCurrentDesign = useCallback(() => {
    const projectName = (store.projectConfig as any)?.name as string | undefined;
    const dxf = exportLayoutDxf(store, {
      projectName,
      pxPerMeter: store.pxPerMeter,
      getModuleSpec: (id: string) => MODULE_DATABASE.find(m => m.id === id),
    });
    loadDxfText(dxf, (projectName || 'solar-layout') + '.dxf');
  }, [store, loadDxfText]);

  // ── Export ──────────────────────────────────────────────────────────────────
  const exportDxf = useCallback(() => {
    const text = serializeCad(entities, layers);
    const blob = new Blob([text], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }, [entities, layers, fileName]);

  // ── Object Snapping (OSNAP) ─────────────────────────────────────────────────
  const getSnapPoint = useCallback((w: Pt): Pt | null => {
    if (tool === 'select' || tool === 'pan' || tool === 'text') return null;
    let bestPt: Pt | null = null;
    let bestDist = Infinity;
    const snapRadius = 15 / scale; // 15px in world space

    const check = (pt: Pt) => {
      const d = Math.hypot(pt.x - w.x, pt.y - w.y);
      if (d < snapRadius && d < bestDist) {
        bestDist = d;
        bestPt = pt;
      }
    };

    for (const e of entities) {
      if (e.type === 'line') {
        check(e.a); check(e.b);
        check({ x: (e.a.x + e.b.x)/2, y: (e.a.y + e.b.y)/2 });
      } else if (e.type === 'polyline') {
        for (const p of e.points) check(p);
      } else if (e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse') {
        check(e.center);
      }
    }
    return bestPt;
  }, [entities, scale, tool]);

  // ── Hit testing ─────────────────────────────────────────────────────────────
  const hitTest = useCallback((sw: Pt): string | null => {
    const tol = 8; // px
    const distToSeg = (p: Pt, a: Pt, b: Pt) => {
      const dx = b.x - a.x, dy = b.y - a.y;
      const l2 = dx * dx + dy * dy || 1;
      let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    };
    
    // Iterate back-to-front so topmost wins.
    for (let i = entities.length - 1; i >= 0; i--) {
      const e = entities[i];
      if (e.type === 'line') {
        if (distToSeg(sw, toScreen(e.a), toScreen(e.b)) <= tol) return e.id;
      } else if (e.type === 'polyline') {
        const pts = e.points.map(toScreen);
        const lim = e.closed ? pts.length : pts.length - 1;
        for (let k = 0; k < lim; k++) if (distToSeg(sw, pts[k], pts[(k + 1) % pts.length]) <= tol) return e.id;
      } else if (e.type === 'circle' || e.type === 'arc') {
        const c = toScreen(e.center);
        const r = e.radius * scale;
        if (Math.abs(Math.hypot(sw.x - c.x, sw.y - c.y) - r) <= tol) return e.id;
      } else if (e.type === 'ellipse') {
        const c = toScreen(e.center);
        // Simple bounding radius check for hit testing ellipses
        const r = Math.hypot(e.majorAxis.x, e.majorAxis.y) * scale;
        if (Math.abs(Math.hypot(sw.x - c.x, sw.y - c.y) - r) <= tol) return e.id;
      } else if (e.type === 'text') {
        const c = toScreen(e.pos);
        // True to scale, so the text fits its drawing; too small to read is left out until zoomed in
        const fs = e.height * scale;
        if (fs < 2) return null;
        // Bounding box hit test for text
        const w = Math.max(fs * 2, e.value.length * fs * 0.6);
        const h = fs * (e.value.split('\n').length);
        let left = c.x;
        if (e.align === 'center') left -= w / 2;
        else if (e.align === 'right') left -= w;
        const top = c.y - fs;
        
        if (sw.x >= left && sw.x <= left + w && sw.y >= top && sw.y <= top + h) return e.id;
      } else if (e.type === 'point') {
        const c = toScreen(e.pos);
        if (Math.hypot(sw.x - c.x, sw.y - c.y) <= Math.max(tol, 4)) return e.id;
      }
    }
    return null;
  }, [entities, toScreen, scale]);

  const hitTestBox = useCallback((box: {minX: number, minY: number, maxX: number, maxY: number}): string[] => {
    const hits: string[] = [];
    const inBox = (p: Pt) => p.x >= box.minX && p.x <= box.maxX && p.y >= box.minY && p.y <= box.maxY;
    
    for (const e of entities) {
      if (e.type === 'line') {
        if (inBox(toScreen(e.a)) && inBox(toScreen(e.b))) hits.push(e.id);
      } else if (e.type === 'circle' || e.type === 'arc' || e.type === 'ellipse') {
        if (inBox(toScreen(e.center))) hits.push(e.id);
      } else if (e.type === 'polyline') {
        if (e.points.every(p => inBox(toScreen(p)))) hits.push(e.id);
      } else if (e.type === 'text' || e.type === 'point') {
        if (inBox(toScreen(e.pos))) hits.push(e.id);
      }
    }
    return hits;
  }, [entities, toScreen]);


  // ── Entity mutation helpers ─────────────────────────────────────────────────
  const updateEntity = useCallback((id: string, patch: Partial<CadEntity>) => {
    setEntities(es => es.map(e => (e.id === id ? { ...e, ...patch } as CadEntity : e)));
  }, []);

  const translateEntity = (e: CadEntity, dx: number, dy: number): CadEntity => {
    const mv = (p: Pt) => ({ x: p.x + dx, y: p.y + dy });
    switch (e.type) {
      case 'line': return { ...e, a: mv(e.a), b: mv(e.b) };
      case 'circle': case 'arc': return { ...e, center: mv(e.center) };
      case 'ellipse': return { ...e, center: mv(e.center) };
      case 'polyline': return { ...e, points: e.points.map(mv) };
      case 'text': case 'point': return { ...e, pos: mv(e.pos) };
    }
  };

  const deleteSelected = useCallback(() => {
    if (selectedIds.size === 0) return;
    setEntities(es => es.filter(e => !selectedIds.has(e.id)));
    setSelectedIds(new Set());
    setEditingText(null);
  }, [selectedIds]);

  // ── Keyboard: delete, escape, tool hotkeys ──────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'Delete' || e.key === 'Backspace') { deleteSelected(); }
      else if (e.key === 'Escape') { setDraft([]); setSelectedIds(new Set()); setTool('select'); setEditingText(null); }
      else if (e.key === 'v') setTool('select');
      else if (e.key === 'l') setTool('line');
      else if (e.key === 'c') setTool('circle');
      else if (e.key === 'p') setTool('polyline');
      else if (e.key === 't') setTool('text');
      else if (e.key === 'a') setTool('arc');
      else if (e.key === 'h') setTool('pan');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelected]);

  // ── Zoom to cursor ──────────────────────────────────────────────────────────
  const onWheel = useCallback((e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = e.target.getStage();
    if (!stage) return;
    const ptr = stage.getPointerPosition();
    if (!ptr) return;
    const factor = e.evt.deltaY < 0 ? 1.1 : 1 / 1.1;
    const newScale = Math.max(0.0005, Math.min(2000, scale * factor));
    // Keep the world point under the cursor fixed.
    const wx = (ptr.x - pan.x) / scale;
    const wy = -(ptr.y - pan.y) / scale;
    setScale(newScale);
    setPan({ x: ptr.x - wx * newScale, y: ptr.y + wy * newScale });
    
    // update text editing overlay position if open
    if (editingText) {
      setEditingText(prev => prev ? { ...prev } : null); // Trigger re-render to reposition
    }
  }, [scale, pan, editingText]);

  // ── Pointer interactions ────────────────────────────────────────────────────
  const stagePtr = (e: Konva.KonvaEventObject<any>): Pt | null => {
    const p = e.target.getStage()?.getPointerPosition();
    return p ? { x: p.x, y: p.y } : null;
  };

  const onMouseDown = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    if (editingText) {
      setEditingText(null); // Click anywhere to close text editor
    }

    const sp = stagePtr(e);
    if (!sp) return;
    const w = snapPt || toWorld(sp);

    if (tool === 'pan' || e.evt.button === 1) {
      panRef.current = { sx: sp.x, sy: sp.y, px: pan.x, py: pan.y };
      return;
    }
    if (tool === 'select') {
      const id = hitTest(sp);
      if (id) {
        let newSelection = new Set(selectedIds);
        if (e.evt.shiftKey) {
          if (newSelection.has(id)) newSelection.delete(id);
          else newSelection.add(id);
        } else {
          if (!newSelection.has(id)) newSelection = new Set([id]);
        }
        setSelectedIds(newSelection);
        
        const origs = new Map();
        newSelection.forEach(sid => origs.set(sid, entities.find(x => x.id === sid)!));
        dragRef.current = { ids: Array.from(newSelection), start: w, origs };
      } else {
        if (!e.evt.shiftKey) setSelectedIds(new Set());
        // Start box selection
        boxSelectRef.current = { startX: sp.x, startY: sp.y, curX: sp.x, curY: sp.y };
      }
      return;
    }
    if (tool === 'line' || tool === 'circle' || tool === 'arc') {
      if (draft.length === 0) setDraft([w]);
      else {
        if (tool === 'line') {
          setEntities(es => [...es, { type: 'line', id: cadNextId('line'), layer: activeLayer, a: draft[0], b: w }]);
        } else if (tool === 'circle') {
          const r = Math.hypot(w.x - draft[0].x, w.y - draft[0].y);
          setEntities(es => [...es, { type: 'circle', id: cadNextId('circle'), layer: activeLayer, center: draft[0], radius: r }]);
        } else if (tool === 'arc') {
          const r = Math.hypot(w.x - draft[0].x, w.y - draft[0].y);
          // Default start 0 end 180 for simple arc drawing. User can edit properties.
          setEntities(es => [...es, { type: 'arc', id: cadNextId('arc'), layer: activeLayer, center: draft[0], radius: r, startAngle: 0, endAngle: 180 }]);
        }
        setDraft([]);
      }
      return;
    }
    if (tool === 'polyline') {
      setDraft(d => [...d, w]);
      return;
    }
    if (tool === 'text') {
      const h = 12 / scale;
      const newText: CadEntity = { type: 'text', id: cadNextId('text'), layer: activeLayer, pos: w, height: h, value: 'Text', align: 'left' };
      setEntities(es => [...es, newText]);
      setEditingText({ id: newText.id, value: 'Text', pos: toScreen(w) });
      setTool('select');
      setSelectedIds(new Set([newText.id]));
      return;
    }
  }, [tool, toWorld, hitTest, entities, draft, activeLayer, pan, scale, snapPt, selectedIds, editingText, toScreen]);

  const onMouseMove = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const sp = stagePtr(e);
    if (!sp) return;
    
    setSnapPt(getSnapPoint(toWorld(sp)));
    setCursor(toWorld(sp));

    if (panRef.current) {
      setPan({ x: panRef.current.px + (sp.x - panRef.current.sx), y: panRef.current.py + (sp.y - panRef.current.sy) });
      return;
    }
    if (boxSelectRef.current) {
      boxSelectRef.current.curX = sp.x;
      boxSelectRef.current.curY = sp.y;
      
      const b = boxSelectRef.current;
      const minX = Math.min(b.startX, b.curX);
      const maxX = Math.max(b.startX, b.curX);
      const minY = Math.min(b.startY, b.curY);
      const maxY = Math.max(b.startY, b.curY);
      
      const hits = hitTestBox({ minX, minY, maxX, maxY });
      
      let newSelection = new Set<string>();
      if (e.evt.shiftKey) newSelection = new Set(selectedIds);
      hits.forEach(h => newSelection.add(h));
      setSelectedIds(newSelection);
      return;
    }
    if (dragRef.current) {
      const w = snapPt || toWorld(sp);
      const dx = w.x - dragRef.current.start.x;
      const dy = w.y - dragRef.current.start.y;
      
      setEntities(es => es.map(x => {
        if (dragRef.current!.origs.has(x.id)) {
          return translateEntity(dragRef.current!.origs.get(x.id)!, dx, dy);
        }
        return x;
      }));
      
      if (editingText) setEditingText(null);
    }
  }, [toWorld, getSnapPoint, hitTestBox, selectedIds, snapPt, editingText]);

  const onMouseUp = useCallback(() => {
    panRef.current = null;
    dragRef.current = null;
    boxSelectRef.current = null;
  }, []);

  const onDblClick = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    // Finish an open polyline on double-click.
    if (tool === 'polyline' && draft.length >= 2) {
      setEntities(es => [...es, { type: 'polyline', id: cadNextId('pline'), layer: activeLayer, points: draft, closed: false }]);
      setDraft([]);
    }
    
    // Double click to edit text
    if (tool === 'select') {
      const sp = stagePtr(e);
      if (sp) {
        const id = hitTest(sp);
        if (id) {
          const entity = entities.find(x => x.id === id);
          if (entity && entity.type === 'text') {
            setEditingText({ id: entity.id, value: entity.value, pos: toScreen(entity.pos) });
          }
        }
      }
    }
  }, [tool, draft, activeLayer, entities, hitTest, toScreen]);

  // ── Selected entity summary (for the properties panel) ──────────────────────
  const selected = useMemo(() => {
    if (selectedIds.size === 1) return entities.find(e => e.id === Array.from(selectedIds)[0]) || null;
    return null;
  }, [entities, selectedIds]);

  // ── Background grid lines (world-aligned, adaptive spacing) ──────────────────
  const grid = useMemo(() => {
    const lines: { pts: number[]; major: boolean }[] = [];
    const s = isFinite(scale) && scale > 1e-6 ? scale : 20;
    let step = 1, guard = 0;
    while (step * s < 40 && guard++ < 40) step *= 10;
    while (step * s > 120 && guard++ < 80) step /= 10;
    const tl = toWorld({ x: 0, y: 0 });
    const br = toWorld({ x: size.w, y: size.h });
    const x0 = Math.floor(Math.min(tl.x, br.x) / step) * step;
    const x1 = Math.max(tl.x, br.x);
    const y0 = Math.floor(Math.min(tl.y, br.y) / step) * step;
    const y1 = Math.max(tl.y, br.y);
    for (let x = x0; x <= x1; x += step) {
      const a = toScreen({ x, y: y0 }), b = toScreen({ x, y: y1 });
      lines.push({ pts: [a.x, a.y, b.x, b.y], major: Math.abs(x % (step * 10)) < step / 2 });
    }
    for (let y = y0; y <= y1; y += step) {
      const a = toScreen({ x: x0, y }), b = toScreen({ x: x1, y });
      lines.push({ pts: [a.x, a.y, b.x, b.y], major: Math.abs(y % (step * 10)) < step / 2 });
    }
    return { lines, step };
  }, [scale, pan, size, toWorld, toScreen]);

  // ── Render one entity ───────────────────────────────────────────────────────
  const layerColor = (name: string) => layers.find(l => l.name === name)?.color ?? 7;
  const renderEntity = (e: CadEntity) => {
    const sel = selectedIds.has(e.id);
    const color = sel ? '#f59e0b' : aciHex(e.color, layerColor(e.layer));
    const sw = sel ? 2 : 1.2;
    switch (e.type) {
      case 'line': {
        const a = toScreen(e.a), b = toScreen(e.b);
        return <Line key={e.id} points={[a.x, a.y, b.x, b.y]} stroke={color} strokeWidth={sw} />;
      }
      case 'polyline': {
        const pts = e.points.flatMap(p => { const s = toScreen(p); return [s.x, s.y]; });
        return <Line key={e.id} points={pts} stroke={color} strokeWidth={sw} closed={e.closed} />;
      }
      case 'circle': {
        const c = toScreen(e.center);
        return <Circle key={e.id} x={c.x} y={c.y} radius={e.radius * scale} stroke={color} strokeWidth={sw} />;
      }
      case 'arc': {
        const c = toScreen(e.center);
        const rot = -e.endAngle;
        const sweep = ((e.endAngle - e.startAngle) % 360 + 360) % 360;
        return <Arc key={e.id} x={c.x} y={c.y} innerRadius={e.radius * scale} outerRadius={e.radius * scale}
          angle={sweep} rotation={rot} stroke={color} strokeWidth={sw} />;
      }
      case 'ellipse': {
        const c = toScreen(e.center);
        const majorPx = Math.hypot(e.majorAxis.x, e.majorAxis.y) * scale;
        const minorPx = majorPx * e.ratio;
        // Konva Ellipse expects radiusX, radiusY and rotation.
        const rot = -Math.atan2(e.majorAxis.y, e.majorAxis.x) * 180 / Math.PI;
        return <Ellipse key={e.id} x={c.x} y={c.y} radiusX={majorPx} radiusY={minorPx} rotation={rot} stroke={color} strokeWidth={sw} />;
      }
      case 'text': {
        // If currently editing this text, don't draw it on canvas to prevent double text
        if (editingText?.id === e.id) return null;
        const p = toScreen(e.pos);
        // True to scale, so the text fits its drawing; too small to read is left out until zoomed in
        const fs = e.height * scale;
        if (fs < 2) return null;
        // Better alignment logic
        let offsetX = 0;
        if (e.align === 'center') offsetX = (e.value.length * fs * 0.3); // Approximation, true measurement needs canvas ctx
        if (e.align === 'right') offsetX = (e.value.length * fs * 0.6);
        return <Text key={e.id} x={p.x - offsetX} y={p.y - fs} text={e.value} fontSize={fs} fill={color} />;
      }
      case 'point': {
        const p = toScreen(e.pos);
        return <Circle key={e.id} x={p.x} y={p.y} radius={3} fill={color} />;
      }
    }
  };

  // Preview of the in-progress draft.
  const draftPreview = () => {
    const activeCursor = snapPt || cursor;
    if (draft.length === 0 || !activeCursor) return null;
    if (tool === 'line') {
      const a = toScreen(draft[0]), b = toScreen(activeCursor);
      return <Line points={[a.x, a.y, b.x, b.y]} stroke="#f59e0b" strokeWidth={1} dash={[4, 4]} />;
    }
    if (tool === 'circle' || tool === 'arc') {
      const c = toScreen(draft[0]);
      const r = Math.hypot(activeCursor.x - draft[0].x, activeCursor.y - draft[0].y) * scale;
      return <Circle x={c.x} y={c.y} radius={r} stroke="#f59e0b" strokeWidth={1} dash={[4, 4]} />;
    }
    if (tool === 'polyline') {
      const pts = [...draft, activeCursor].flatMap(p => { const s = toScreen(p); return [s.x, s.y]; });
      return <Line points={pts} stroke="#f59e0b" strokeWidth={1} dash={[4, 4]} />;
    }
    return null;
  };

  // Box Selection overlay
  const renderBoxSelect = () => {
    if (!boxSelectRef.current) return null;
    const { startX, startY, curX, curY } = boxSelectRef.current;
    return <Rect x={Math.min(startX, curX)} y={Math.min(startY, curY)} width={Math.abs(curX - startX)} height={Math.abs(curY - startY)} fill="rgba(37, 99, 235, 0.2)" stroke="#2563eb" strokeWidth={1} />;
  };

  const tools: { id: CadTool; icon: JSX.Element; label: string }[] = [
    { id: 'select', icon: <MousePointer2 size={16} />, label: 'Select (V)' },
    { id: 'pan', icon: <Hand size={16} />, label: 'Pan (H)' },
    { id: 'line', icon: <Minus size={16} />, label: 'Line (L)' },
    { id: 'polyline', icon: <Spline size={16} />, label: 'Polyline (P)' },
    { id: 'circle', icon: <CircleIcon size={16} />, label: 'Circle (C)' },
    { id: 'arc', icon: <CircleIcon size={16} style={{clipPath: 'polygon(0 0, 100% 0, 100% 50%, 0 50%)'}} />, label: 'Arc (A)' },
    { id: 'text', icon: <TypeIcon size={16} />, label: 'Text (T)' },
  ];

  const cursorStyle = tool === 'pan' ? (panRef.current ? 'grabbing' : 'grab') : tool === 'select' ? 'default' : 'crosshair';

  return (
    <div className="cad-editor" style={{ display: 'flex', width: '100%', height: '100%', background: '#0f172a', color: '#e5e7eb' }}>
      {/* Left tool rail */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: 6, background: '#111827', borderRight: '1px solid #1f2937' }}>
        {tools.map(t => (
          <button key={t.id} title={t.label} onClick={() => { setTool(t.id); setDraft([]); }}
            style={railBtn(tool === t.id)}>
            {t.icon}
          </button>
        ))}
        <div style={{ height: 1, background: '#1f2937', margin: '4px 0' }} />
        <button title="Delete (Del)" onClick={deleteSelected} disabled={selectedIds.size === 0} style={railBtn(false, selectedIds.size === 0)}>
          <Trash2 size={16} />
        </button>
        <button title="Fit to view" onClick={() => fitToView()} style={railBtn(false)}>
          <Home size={16} />
        </button>
      </div>

      {/* Canvas */}
      <div ref={wrapRef} style={{ position: 'relative', flex: 1, overflow: 'hidden' }}
        onDrop={onDrop} onDragOver={e => e.preventDefault()}>
        <Stage width={size.w} height={size.h} onWheel={onWheel}
          onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp} onDblClick={onDblClick} style={{ cursor: cursorStyle }}>
          <Layer listening={false}>
            <Rect x={0} y={0} width={size.w} height={size.h} fill="#0f172a" />
            {grid.lines.map((g, i) => (
              <Line key={i} points={g.pts} stroke={g.major ? '#1e293b' : '#172033'} strokeWidth={1} />
            ))}
          </Layer>
          <Layer>
            {entities.map(renderEntity)}
            {draftPreview()}
            {renderBoxSelect()}
            {snapPt && <Circle x={toScreen(snapPt).x} y={toScreen(snapPt).y} radius={4} stroke="#f59e0b" strokeWidth={1} fill="transparent" />}
          </Layer>
        </Stage>
        
        {/* Inline Text Editor */}
        {editingText && (
          <textarea
            autoFocus
            value={editingText.value}
            onChange={e => {
              setEditingText({ ...editingText, value: e.target.value });
              updateEntity(editingText.id, { value: e.target.value } as any);
            }}
            style={{
              position: 'absolute',
              left: (() => {
                 const entity = entities.find(x => x.id === editingText.id);
                 if (entity && entity.type === 'text') {
                    const fs = Math.max(6, entity.height * scale);
                    let offsetX = 0;
                    if (entity.align === 'center') offsetX = (entity.value.length * fs * 0.3);
                    if (entity.align === 'right') offsetX = (entity.value.length * fs * 0.6);
                    return toScreen(entity.pos).x - offsetX;
                 }
                 return editingText.pos.x;
              })(),
              top: (() => {
                 const entity = entities.find(x => x.id === editingText.id);
                 if (entity && entity.type === 'text') {
                    const fs = Math.max(6, entity.height * scale);
                    return toScreen(entity.pos).y - fs;
                 }
                 return editingText.pos.y - 12;
              })(),
              background: 'transparent',
              color: '#f59e0b',
              border: '1px dashed #334155',
              outline: 'none',
              padding: 0,
              margin: 0,
              fontSize: (() => {
                const entity = entities.find(x => x.id === editingText.id);
                return entity && entity.type === 'text' ? Math.max(6, entity.height * scale) : 12;
              })(),
              fontFamily: 'sans-serif',
              lineHeight: 1,
              minWidth: 100,
              minHeight: 20,
              resize: 'none',
              overflow: 'hidden'
            }}
            onBlur={() => setEditingText(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditingText(null);
            }}
          />
        )}

        {/* Empty-state overlay */}
        {entities.length === 0 && (
          <div style={overlayCard}>
            <LayoutGrid size={40} style={{ opacity: 0.5, marginBottom: 12 }} />
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>CAD Editor — DXF</div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 16, textAlign: 'center', maxWidth: 280 }}>
              Open an AutoCAD .dxf file, or bring your current solar layout in as an editable drawing.
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={() => fileRef.current?.click()} style={primaryBtn}><Upload size={14} /> Open DXF</button>
              <button onClick={loadCurrentDesign} style={ghostBtn}><LayoutGrid size={14} /> Load layout</button>
            </div>
          </div>
        )}

        {/* Coordinate readout */}
        {(cursor || snapPt) && (
          <div style={{ position: 'absolute', bottom: 8, left: 8, fontSize: 11, color: '#64748b', background: 'rgba(15,23,42,0.8)', padding: '2px 8px', borderRadius: 4, fontFamily: 'monospace' }}>
            X {(snapPt || cursor!).x.toFixed(2)}  Y {(snapPt || cursor!).y.toFixed(2)}  ·  grid {grid.step}m  ·  {entities.length} entities
          </div>
        )}
      </div>

      {/* Right inspector */}
      <div style={{ width: 220, background: '#111827', borderLeft: '1px solid #1f2937', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: 10, borderBottom: '1px solid #1f2937', display: 'flex', gap: 6 }}>
          <button onClick={() => fileRef.current?.click()} style={{ ...ghostBtn, flex: 1 }}><Upload size={13} /> Open</button>
          <button onClick={exportDxf} style={{ ...primaryBtn, flex: 1 }} disabled={entities.length === 0}><Download size={13} /> Export</button>
        </div>
        <button onClick={loadCurrentDesign} style={{ ...ghostBtn, margin: 10 }}><LayoutGrid size={13} /> Load current layout</button>

        {/* Layers */}
        <div style={{ padding: '4px 10px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: '#64748b' }}>Layers</div>
        <div style={{ overflowY: 'auto', maxHeight: 180, padding: '0 6px' }}>
          {layers.map(l => (
            <div key={l.name} onClick={() => setActiveLayer(l.name)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 4, cursor: 'pointer',
                background: activeLayer === l.name ? '#1e293b' : 'transparent' }}>
              <span style={{ width: 12, height: 12, borderRadius: 2, background: aciHex(l.color), border: '1px solid #334155' }} />
              <span style={{ fontSize: 12, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.name}</span>
              <span style={{ fontSize: 10, color: '#64748b' }}>{entities.filter(e => e.layer === l.name).length}</span>
            </div>
          ))}
        </div>

        {/* Properties */}
        <div style={{ padding: '8px 10px', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, color: '#64748b', borderTop: '1px solid #1f2937', marginTop: 8 }}>Properties</div>
        <div style={{ padding: '0 10px 10px', fontSize: 12 }}>
          {selectedIds.size > 1 ? (
             <div style={{ color: '#64748b', fontSize: 12 }}>{selectedIds.size} entities selected.</div>
          ) : selected ? (
            <>
              <Row k="Type" v={selected.type} />
              <Row k="Layer" v={selected.layer} />
              {selected.type === 'circle' && <Row k="Radius" v={selected.radius.toFixed(3) + ' m'} />}
              {selected.type === 'line' && <Row k="Length" v={Math.hypot(selected.b.x - selected.a.x, selected.b.y - selected.a.y).toFixed(3) + ' m'} />}
              {selected.type === 'polyline' && <Row k="Vertices" v={String(selected.points.length)} />}
              {selected.type === 'text' && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ color: '#64748b', marginBottom: 2 }}>Text</div>
                  <textarea value={selected.value} onChange={ev => updateEntity(selected.id, { value: ev.target.value } as any)}
                    style={{ width: '100%', background: '#0f172a', border: '1px solid #334155', color: '#e5e7eb', padding: '4px 6px', borderRadius: 4, fontSize: 12, minHeight: 60 }} />
                </div>
              )}
            </>
          ) : (
            <div style={{ color: '#64748b', fontSize: 12 }}>Nothing selected. Click an entity to inspect it.</div>
          )}
        </div>
      </div>

      <input ref={fileRef} type="file" accept=".dxf" onChange={onPickFile} style={{ display: 'none' }} />
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: '1px solid #1f2937' }}>
      <span style={{ color: '#64748b' }}>{k}</span>
      <span style={{ fontFamily: 'monospace' }}>{v}</span>
    </div>
  );
}

const railBtn = (active: boolean, disabled = false): React.CSSProperties => ({
  width: 34, height: 34, display: 'flex', alignItems: 'center', justifyContent: 'center',
  background: active ? '#2563eb' : 'transparent', color: disabled ? '#475569' : '#e5e7eb',
  border: '1px solid ' + (active ? '#2563eb' : '#1f2937'), borderRadius: 6,
  cursor: disabled ? 'not-allowed' : 'pointer',
});

const primaryBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  background: '#2563eb', color: '#fff', border: 'none', borderRadius: 6, padding: '7px 10px', fontSize: 12, cursor: 'pointer',
};
const ghostBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  background: 'transparent', color: '#e5e7eb', border: '1px solid #334155', borderRadius: 6, padding: '7px 10px', fontSize: 12, cursor: 'pointer',
};
const overlayCard: React.CSSProperties = {
  position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
  display: 'flex', flexDirection: 'column', alignItems: 'center',
  background: 'rgba(17,24,39,0.92)', border: '1px solid #1f2937', borderRadius: 12, padding: 28,
};
