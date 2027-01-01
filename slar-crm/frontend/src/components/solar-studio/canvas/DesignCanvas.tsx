// =============================================================================
// Design Canvas — Konva Stage with all layers
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { memo, useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Stage, Layer, Line, Circle, Rect, Text, Group, Image as KonvaImage, Ellipse, Shape } from 'react-konva';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE, matchesProjectType } from '../store/designStore';
import type { Point2D, DesignRoof, DesignObstruction, ToolType } from '../store/types';
import { uid, distance, isNearPoint, insetPolygon, getMercatorMetersPerPixel, pointInPolygon } from '../utils/geometry';

function snapToNearestWall(point: {x: number, y: number}, store: any) {
  const pxPerMeter = store.pxPerMeter;
  const INVERTER_BODY_W = 0.6;
  const INVERTER_BODY_H = 0.8;
  const INVERTER_BODY_D = 0.25;

  let bestGlobal: any = null;

  for (const roof of store.roofs) {
    if (!roof.vertices || roof.vertices.length < 2) continue;
    const verts = roof.vertices.map((v: any) => ({ x: v.x / pxPerMeter, y: v.y / pxPerMeter }));
    const baseHeight = roof.baseHeight || 0;
    const buildingHeight = roof.height ?? 3;
    
    const cx = verts.reduce((s: number, p: any) => s + p.x, 0) / verts.length;
    const cy = verts.reduce((s: number, p: any) => s + p.y, 0) / verts.length;

    const pt = { x: point.x / pxPerMeter, y: point.y / pxPerMeter };

    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.sqrt(dx*dx + dy*dy);
      if (len < 1e-6) continue;
      const dir = { x: dx/len, y: dy/len };
      
      let t = ((pt.x - a.x) * dir.x + (pt.y - a.y) * dir.y) / len;
      t = Math.max(0, Math.min(1, t));
      const proj = { x: a.x + dir.x * t * len, y: a.y + dir.y * t * len };
      const dist = Math.sqrt((proj.x - pt.x)**2 + (proj.y - pt.y)**2);
      
      if (!bestGlobal || dist < bestGlobal.dist) {
        bestGlobal = { dist, roof, i, a, b, dir, len, t, cx, cy, baseHeight, buildingHeight, proj };
      }
    }
  }

  // Snap threshold: within 1.5 meters from wall
  if (!bestGlobal || bestGlobal.dist > 1.5) return null;

  const { roof, i, a, b, dir, len, t, cx, cy, baseHeight, buildingHeight } = bestGlobal;
  
  let nx = dir.y;
  let ny = -dir.x;
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const toCx = cx - midX;
  const toCy = cy - midY;
  if (nx * toCx + ny * toCy > 0) {
    nx = -nx;
    ny = -ny;
  }

  const halfW = INVERTER_BODY_W / 2;
  const margin = Math.min(halfW + 0.05, len / 2);
  let along = t * len;
  along = Math.max(margin, Math.min(len - margin, along));

  const posOnEdgeX = a.x + dir.x * along;
  const posOnEdgeY = a.y + dir.y * along;
  
  const offset = INVERTER_BODY_D / 2 + 0.02;
  const finalX = posOnEdgeX + nx * offset;
  const finalY = posOnEdgeY + ny * offset;

  const halfH = INVERTER_BODY_H / 2;
  const minEl = baseHeight + halfH + 0.05;
  const maxEl = baseHeight + buildingHeight - halfH - 0.05;
  let elevation = baseHeight + buildingHeight / 2;
  if (maxEl >= minEl) elevation = Math.max(minEl, Math.min(maxEl, elevation));

  const rotation = (Math.atan2(nx, ny) * 180) / Math.PI;

  return {
    x: finalX * pxPerMeter,
    y: finalY * pxPerMeter,
    elevation,
    rotation,
    wallIndex: i,
    roofId: roof.id,
    mountType: 'wall' as const
  };
}
import { solarAccessColor } from '../engine/SolarAccessEngine';
import { monthlyPoaIrradiation } from '../engine/EnergyYield';
import {
  calculateShadowVector,
  calculateCylinderShadow,
  calculatePolygonShadow,
  calculateTreeShadow,
} from '../../../utils/solar-calculations';
import Konva from 'konva';

const GRID_SIZE = 20;
const ROOF_COLORS = ['#171717', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];

const STRING_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', 
  '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', 
  '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', 
  '#ec4899', '#f43f5e'
];

const ONE_CLICK_TOOLS = ['cylinder', 'tank', 'dish', 'chimney', 'windmill', 'light', 'tree', 'car', 'motorcycle'].map(t => `obstruction_${t}`);
const OUTLINE_TOOLS = ['polygon', 'safety_line', 'property_line', 'handrail'].map(t => `obstruction_${t}`);

/** What to do next with the chosen tool, in plain words. */
function getDrawingHint(tool: ToolType, isDrawing: boolean, corners: number): string {
  if (tool.startsWith('model_') || OUTLINE_TOOLS.includes(tool)) {
    if (!isDrawing) return tool.startsWith('model_') ? 'Click the first corner of the roof' : 'Click where it starts';
    return corners < 3
      ? 'Click the next corner · Esc to cancel'
      : 'Click the next corner, or press Enter to finish · Esc to cancel';
  }
  if (ONE_CLICK_TOOLS.includes(tool)) return 'Click where it stands · Esc to cancel';
  if (tool.startsWith('obstruction_') || tool === 'text_block' || tool === 'dimension') {
    return isDrawing ? 'Click the opposite end · Esc to cancel' : 'Click where it starts';
  }
  if (tool === 'module_add') return 'Click to place a panel · Esc when done';
  if (tool === 'module_delete') return 'Click a panel to remove it · Esc when done';
  if (tool === 'component_inverter') return 'Click where the inverter goes. Near a wall, it is mounted on the wall.';
  if (tool === 'lasso') return 'Hold the mouse button and drag a box around the panels';
  if (tool === 'add_table') return 'Click to place a table of panels · Esc when done';
  if (tool === 'module_toggle') return 'Click an empty spot to add a panel, or a panel to remove it · Esc when done';
  return '';
}

export default function DesignCanvas() {
  const stageRef = useRef<Konva.Stage>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 800, h: 600 });
  const store = useStudioStore();

  // Tracks the previous two-finger pinch state for touch zoom on mobile.
  const lastPinchRef = useRef<{ dist: number; center: { x: number; y: number } } | null>(null);
  const pinchingRef = useRef(false);

  const moduleStringColorMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!store.layers.stringing) return map;
    let globalIndex = 0;
    store.inverters.forEach(inv => {
      inv.strings.forEach(str => {
        const color = STRING_COLORS[globalIndex % STRING_COLORS.length];
        str.moduleIds.forEach(id => map.set(id, color));
        globalIndex++;
      });
    });
    return map;
  }, [store.inverters, store.layers.stringing]);

  // Irradiance Map rendering data for roof faces:
  //  - flatColors: one orientation-only colour per roof (annual plane-of-array
  //    irradiation from tilt/azimuth + site climate). Instant feedback, and the
  //    fallback until the ray-traced analysis has produced heatmap data.
  //  - images: per-roof offscreen canvases of the ray-traced shading heatmap
  //    (per-cell solar access × orientation flux), so obstruction, panel and
  //    inverter shadows darken the 2D map — like ARKA.
  const { flatColors: roofIrradianceColor, images: roofHeatmapImages } = useMemo(() => {
    const flatColors = new Map<string, string>();
    const images = new Map<string, { canvas: HTMLCanvasElement; x: number; y: number; width: number; height: number }>();
    if (!store.irradianceMap.enabled) return { flatColors, images };

    const lat = store.locationData?.lat ?? store.latitude ?? 28.6;
    const clearness = store.weatherData.monthlyClearness ?? undefined;
    const annualFor = (tilt: number, az: number) =>
      monthlyPoaIrradiation(lat, tilt, az, clearness).reduce((s, v) => s + v, 0);

    // Reference best/worst at this site to normalise the colour scale.
    const optimalTilt = Math.min(Math.abs(lat), 35);
    const bestAz = lat >= 0 ? 180 : 0;
    const best = annualFor(optimalTilt, bestAz);
    const worst = annualFor(optimalTilt, bestAz + 180); // facing away from equator
    const range = Math.max(1, best - worst);

    const ramp = (t: number) => {
      const stops = [
        [37, 99, 235],   // blue (low)
        [124, 58, 237],  // purple
        [234, 179, 8],   // amber
        [249, 115, 22],  // orange
        [239, 68, 68],   // red (high)
      ];
      const x = Math.max(0, Math.min(1, t));
      const seg = x * (stops.length - 1);
      const i = Math.min(Math.floor(seg), stops.length - 2);
      const f = seg - i;
      const [r1, g1, b1] = stops[i];
      const [r2, g2, b2] = stops[i + 1];
      return `rgb(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(b1 + (b2 - b1) * f)})`;
    };

    for (const roof of store.roofs) {
      const annual = annualFor(roof.tilt || 0, roof.azimuth || 180);
      flatColors.set(roof.id, ramp((annual - worst) / range));

      // Ray-traced per-cell heatmap (points are in world metres, access 0..1).
      const heatmapData = store.roofHeatmaps?.[roof.id];
      if (!heatmapData || Object.keys(heatmapData).length === 0 || roof.vertices.length < 3) continue;

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const v of roof.vertices) {
        if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
      }
      const wPx = maxX - minX, hPx = maxY - minY;
      if (wPx <= 0 || hPx <= 0) continue;

      const res = 4; // offscreen px per metre (matches the 0.25 m sampling grid)
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil((wPx / store.pxPerMeter) * res));
      canvas.height = Math.max(1, Math.ceil((hPx / store.pxPerMeter) * res));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      // Unshaded orientation colour fills the gaps between samples.
      ctx.fillStyle = ramp((annual - worst) / range);
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const cellPx = Math.ceil(0.5 * res); // 0.5 m cells cover the 0.25 m grid
      for (const d of Object.values(heatmapData) as any[]) {
        const access = d.solarAccess ?? (d.relativeIrradiance ?? 0) / 100;
        const px = Math.floor(((d.x * store.pxPerMeter - minX) / wPx) * canvas.width) - cellPx / 2;
        const py = Math.floor(((d.y * store.pxPerMeter - minY) / hPx) * canvas.height) - cellPx / 2;
        ctx.fillStyle = ramp((annual * access - worst) / range);
        ctx.fillRect(px, py, cellPx, cellPx);
      }
      images.set(roof.id, { canvas, x: minX, y: minY, width: wPx, height: hPx });
    }
    return { flatColors, images };
  }, [store.irradianceMap.enabled, store.roofs, store.roofHeatmaps, store.pxPerMeter, store.locationData, store.latitude, store.weatherData.monthlyClearness]);

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => {
      setDims({ w: el.clientWidth, h: el.clientHeight });
    });
    obs.observe(el);
    setDims({ w: el.clientWidth, h: el.clientHeight });
    return () => obs.disconnect();
  }, []);

  // The chosen site is at 0,0. Show it (or the roofs, once drawn) in the middle, unless the user moved the view already.
  const site = store.locationData ? `${store.locationData.lat},${store.locationData.lng}` : null;
  const centredSite = useRef<string | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !site || centredSite.current === site) return;
    const isFirst = centredSite.current === null;
    centredSite.current = site;
    const { canvasOffset, canvasScale, roofs, setCanvasOffset } = useDesignStore.getState();
    if (isFirst && (canvasOffset.x || canvasOffset.y)) return;
    const points = roofs.flatMap((r) => r.vertices);
    const middle = (values: number[]) => (values.length ? (Math.min(...values) + Math.max(...values)) / 2 : 0);
    setCanvasOffset({
      x: el.clientWidth / 2 - middle(points.map((p) => p.x)) * canvasScale,
      y: el.clientHeight / 2 - middle(points.map((p) => p.y)) * canvasScale,
    });
  }, [site]);

  // ─── Pan state ──────────────────────────────────────────────────────────────
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<Point2D | null>(null);

  // ─── Keyboard state for spacebar panning ───────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !store.isDrawing) {
        e.preventDefault();
        setIsPanning(true);
      }
    };
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsPanning(false);
        setPanStart(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [store.isDrawing]);

  // ─── Click Handler (delegated by tool) ─────────────────────────────────────

  const handleStageClick = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    // Read now, not at the last redraw: quick clicks would lose corners
    const store = useDesignStore.getState();
    const stage = stageRef.current;
    if (!stage) return;
    const pos = stage.getPointerPosition();
    if (!pos) return;

    // Adjust for stage position/scale  
    const scale = store.canvasScale;
    const offset = store.canvasOffset;
    const x = (pos.x - offset.x) / scale;
    const y = (pos.y - offset.y) / scale;
    const point: Point2D = { x, y };

    const tool = store.activeTool;

    // ─── SELECT TOOL ─────────────────────────────────────────────────
    if (tool === 'select') {
      // Check if we clicked on any object
      const target = e.target;
      const id = target.attrs?.id;
      if (id && id !== 'stage-bg') {
        const type = target.attrs?.['data-type'] || target.name() || 'unknown';
        if (e.evt.shiftKey) {
          // Multi-select
          store.selectObjects([...store.selectedIds, id], type);
        } else {
          store.selectObjects([id], type);
        }
      } else {
        store.clearSelection();
      }
      return;
    }

    // ─── ROOF DRAWING TOOLS ──────────────────────────────────────────
    if (tool === 'model_flat' || tool === 'model_pitch' || tool === 'model_draw' || tool === 'model_ground' || tool === 'model_carport' || tool === 'model_bike_shelter') {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        // Check if closing (clicking near first vertex)
        if (store.drawingVertices.length >= 3 && isNearPoint(point, store.drawingVertices[0], 15 / scale)) {
          finishRoof();
        } else {
          store.addDrawingVertex(point);
        }
      }
      return;
    }

    // ─── OBSTRUCTION TOOLS ───────────────────────────────────────────
    if (tool.startsWith('obstruction_')) {
      handleObstructionClick(tool, point, e);
      return;
    }

    // ─── MODULE ADD ──────────────────────────────────────────────────
    if (tool === 'module_add') {
      addModules(point);
      return;
    }

    if (tool === 'add_table') {
      addModules(point, true);
      return;
    }

    if (tool === 'module_toggle') {
      const { id } = e.target.attrs ?? {};
      if (id && e.target.name() === 'module') store.deleteModules([id]);
      else addModules(point);
      return;
    }

    // ─── MODULE DELETE ───────────────────────────────────────────────
    if (tool === 'module_delete') {
      const target = e.target;
      const id = target.attrs?.id;
      if (id && (target.attrs?.['data-type'] === 'module' || target.name() === 'module')) {
        store.deleteModules([id]);
      }
      return;
    }

    // ─── DIMENSION TOOL ──────────────────────────────────────────────
    if (tool === 'dimension') {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        const p1 = store.drawingVertices[0];
        store.addDimension({ id: uid(), p1, p2: point });
        store.clearDrawing();
      }
      return;
    }

    // ─── TEXT BLOCK ──────────────────────────────────────────────────
    if (tool === 'text_block') {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        const p1 = store.drawingVertices[0];
        const p2 = point;
        const x = Math.min(p1.x, p2.x);
        const y = Math.min(p1.y, p2.y);
        const width = Math.max(10, Math.abs(p2.x - p1.x));
        const height = Math.max(10, Math.abs(p2.y - p1.y));
        
        store.addTextBlock({
          id: uid(),
          x,
          y,
          width,
          height,
          text: 'New Text',
          fontSize: 24,
          color: '#ffffff',
          shapeWidth: 1,
          shapeColor: '#94a3b8'
        });
        store.clearDrawing();
        store.setActiveTool('select');
      }
      return;
    }

    // ─── INVERTER ────────────────────────────────────────────────────
    if (tool === 'component_inverter') {
      // Pick a default inverter matching the project type (falls back gracefully).
      const projType = store.projectConfig?.type;
      const defaultSpec =
        INVERTER_DATABASE.find(i => i.id === store.projectConfig?.defaultInverterId) ||
        INVERTER_DATABASE.find(i => matchesProjectType(i, projType)) ||
        INVERTER_DATABASE[0];
      const newInvId = uid();
      
      const mount = snapToNearestWall(point, store);
      
      if (mount) {
        store.addInverter({
          id: newInvId,
          inverterSpecId: defaultSpec.id,
          x: mount.x,
          y: mount.y,
          elevation: mount.elevation,
          rotation: mount.rotation,
          mountType: 'wall',
          roofId: mount.roofId,
          wallIndex: mount.wallIndex,
          quantity: 1,
          strings: [],
        });
      } else {
        store.addInverter({
          id: newInvId,
          inverterSpecId: defaultSpec.id,
          x: point.x,
          y: point.y,
          quantity: 1,
          strings: [],
        });
      }
      
      store.setActiveTool('select');
      store.selectObjects([newInvId], 'inverter');
      return;
    }

    // ─── LASSO ───────────────────────────────────────────────────────
  }, [store]);

  // ─── Mouse move for lasso drag and panning ─────────────────────────────────

  const [lassoEnd, setLassoEnd] = useState<Point2D | null>(null);

  const handleMouseMove = useCallback((_e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pos = stage.getPointerPosition();
    if (!pos) return;

    const x = (pos.x - store.canvasOffset.x) / store.canvasScale;
    const y = (pos.y - store.canvasOffset.y) / store.canvasScale;

    // Update cursor position in store (meters)
    store.updateCursorPosition(
      Math.round(x / store.pxPerMeter * 100) / 100,
      Math.round(y / store.pxPerMeter * 100) / 100
    );

    // Lasso or Text Block drawing
    if ((store.activeTool === 'lasso' || store.activeTool === 'text_block') && store.isDrawing) {
      setLassoEnd({ x, y });
    }

    // Spacebar or middle mouse panning
    if (isPanning && panStart) {
      const dx = pos.x - panStart.x;
      const dy = pos.y - panStart.y;
      store.setCanvasOffset({
        x: store.canvasOffset.x + dx,
        y: store.canvasOffset.y + dy,
      });
      setPanStart(pos);
    }
  }, [store.activeTool, store.isDrawing, store.canvasOffset, store.canvasScale, store.pxPerMeter, isPanning, panStart]);

  const handleMouseDown = useCallback((e: Konva.KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    if (!stage) return;
    const pos = stage.getPointerPosition();
    if (!pos) return;

    // Middle mouse button or spacebar for panning
    if (e.evt.button === 1 || isPanning) {
      e.evt.preventDefault();
      setIsPanning(true);
      setPanStart(pos);
      return;
    }

    // The lasso is a box, dragged from one corner to the other
    const { activeTool, canvasOffset, canvasScale, setIsDrawing, addDrawingVertex } = useDesignStore.getState();
    if (activeTool === 'lasso' && e.evt.button === 0) {
      setLassoEnd(null);
      setIsDrawing(true);
      addDrawingVertex({ x: (pos.x - canvasOffset.x) / canvasScale, y: (pos.y - canvasOffset.y) / canvasScale });
    }
  }, [isPanning]);

  const handleMouseUp = useCallback(() => {
    // Lasso selection
    if (store.activeTool === 'lasso' && store.isDrawing && lassoEnd && store.drawingVertices.length > 0) {
      const p1 = store.drawingVertices[0];
      const p2 = lassoEnd;
      const minX = Math.min(p1.x, p2.x), maxX = Math.max(p1.x, p2.x);
      const minY = Math.min(p1.y, p2.y), maxY = Math.max(p1.y, p2.y);

      // Find all modules fully inside
      const selected: string[] = [];
      for (const sa of store.subArrays) {
        for (const mod of sa.modules) {
          if (mod.x >= minX && mod.x <= maxX && mod.y >= minY && mod.y <= maxY) {
            selected.push(mod.id);
          }
        }
      }
      if (selected.length > 0) {
        store.selectObjects(selected, 'module');
      }
      store.clearDrawing();
      setLassoEnd(null);
    }

    // Stop panning
    if (isPanning) {
      setIsPanning(false);
      setPanStart(null);
    }
  }, [store, lassoEnd, isPanning]);

  // ─── Close polygon listener ────────────────────────────────────────────────

  useEffect(() => {
    const handler = () => {
      const store = useDesignStore.getState();
      if (store.isDrawing && store.activeTool.startsWith('model_')) {
        finishRoof();
      } else if (store.isDrawing && store.activeTool.startsWith('obstruction_')) {
        finishObstruction();
      }
    };
    window.addEventListener('studio:close-polygon', handler);
    return () => window.removeEventListener('studio:close-polygon', handler);
  }, [store.isDrawing, store.drawingVertices, store.activeTool]);

  // ─── Double-click toggle 3D ────────────────────────────────────────────────

  const handleDblClick = useCallback(() => {
    if (useDesignStore.getState().isDrawing) return;
    store.setViewMode(store.viewMode === '3d' ? '2d' : '3d');
  }, [store.viewMode]);

  // ─── Finish Drawing Helpers ────────────────────────────────────────────────

  const finishRoof = () => {
    const store = useDesignStore.getState();
    if (store.drawingVertices.length < 3) return;
    const colorIdx = store.roofs.length % ROOF_COLORS.length;
    
    let baseHeight = 0;
    let height = 3;
    let tilt = 0;
    let templateType: any = 'tilted_mount';
    let structureType: any = 'default';
    
    if (store.activeTool === 'model_pitch') {
      baseHeight = 0;
      height = 5;
      tilt = 20;
      templateType = 'roof_mount';
    } else if (store.activeTool === 'model_ground') {
      baseHeight = 0;
      height = 0;
      tilt = 0;
      templateType = 'ground_mount';
    } else if (store.activeTool === 'model_carport') {
      baseHeight = 3.0;
      height = 0.2;
      tilt = 0;
      templateType = 'tilted_mount';
      structureType = 'carport';
    } else if (store.activeTool === 'model_bike_shelter') {
      baseHeight = 2.3;
      height = 0.2;
      tilt = 0;
      templateType = 'tilted_mount';
      structureType = 'bike_shelter';
    } else { // model_flat
      baseHeight = 0;
      height = 3;
      tilt = 0;
      templateType = 'tilted_mount';
    }

    const roof: DesignRoof = {
      id: uid(),
      name: `Roof ${store.roofs.length + 1}`,
      vertices: [...store.drawingVertices],
      height,
      parapetHeight: 0.3,
      tilt,
      azimuth: 180,
      setbacks: { n: 0.5, e: 0.5, s: 0.5, w: 0.5 },
      flashType: false,
      baseHeight,
      templateType,
      structureType,
      color: ROOF_COLORS[colorIdx],
    };
    store.addRoof(roof);
    store.clearDrawing();
    store.setActiveTool('select');
    store.selectObjects([roof.id], 'roof');
  };

  const finishObstruction = () => {
    const store = useDesignStore.getState();
    if (store.drawingVertices.length < 2) return;
    const tool = store.activeTool;
    const p0 = store.drawingVertices[0];
    let roofId = '';
    if (p0) {
      for (let i = store.roofs.length - 1; i >= 0; i--) {
        if (pointInPolygon(p0, store.roofs[i].vertices)) {
          roofId = store.roofs[i].id;
          break;
        }
      }
    }

    let type: DesignObstruction['type'] = 'polygon';
    if (tool === 'obstruction_safety_line') type = 'safety_line';
    else if (tool === 'obstruction_property_line') type = 'property_line';
    else if (tool === 'obstruction_handrail') type = 'handrail';
    else if (tool === 'obstruction_polygon') type = 'polygon';

    const obs: DesignObstruction = {
      id: uid(),
      type,
      roofId,
      vertices: [...store.drawingVertices],
      height: type === 'handrail' ? 0.9 : 0.6,
    };
    store.addObstruction(obs);
    store.clearDrawing();
    store.setActiveTool('select');
    store.selectObjects([obs.id], 'obstruction');
  };

  const handleObstructionClick = (tool: ToolType, point: Point2D, _e: any) => {
    let roofId = '';
    for (let i = store.roofs.length - 1; i >= 0; i--) {
      if (pointInPolygon(point, store.roofs[i].vertices)) {
        roofId = store.roofs[i].id;
        break;
      }
    }

    if (['obstruction_cylinder', 'obstruction_tank', 'obstruction_dish', 'obstruction_chimney', 'obstruction_windmill', 'obstruction_light'].includes(tool)) {
      const type = tool.replace('obstruction_', '') as DesignObstruction['type'];
      const newId = uid();
      store.addObstruction({
        id: newId, type, roofId,
        vertices: [], center: point, radius: 12, height: type === 'windmill' ? 8 : (type === 'light' ? 4.5 : (type === 'tank' ? 2 : 0.6)), lightType: 'solar_led',
      });
      store.setActiveTool('select');
      store.selectObjects([newId], 'obstruction');
      return;
    }

    if (['obstruction_rectangle', 'obstruction_elevated', 'obstruction_building', 'obstruction_solar_wh', 'obstruction_other', 'obstruction_road', 'obstruction_gate', 'obstruction_window', 'obstruction_door'].includes(tool)) {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        const p1 = store.drawingVertices[0];
        const type = tool.replace('obstruction_', '') as DesignObstruction['type'];
        const obs: DesignObstruction = {
          id: uid(), type, roofId,
          vertices: [
            p1, { x: point.x, y: p1.y },
            point, { x: p1.x, y: point.y },
          ],
          height: type === 'building' ? 6 : (type === 'solar_wh' ? 1.2 : (type === 'gate' ? 2.5 : (type === 'door' ? 2.1 : (type === 'window' ? 1.2 : (type === 'road' ? 0.05 : 0.6))))),
          elevation: type === 'window' ? 1.0 : 0,
          azimuth: 0,
          width: Math.abs(point.x - p1.x) / store.pxPerMeter,
          length: Math.abs(point.y - p1.y) / store.pxPerMeter,
        };
        store.addObstruction(obs);
        store.clearDrawing();
        store.setActiveTool('select');
        store.selectObjects([obs.id], 'obstruction');
      }
      return;
    }

    if (tool === 'obstruction_ladder') {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        const p1 = store.drawingVertices[0];
        const obs: DesignObstruction = {
          id: uid(), type: 'ladder', roofId,
          vertices: [p1, point],
          height: 3,
        };
        store.addObstruction(obs);
        store.clearDrawing();
        store.setActiveTool('select');
        store.selectObjects([obs.id], 'obstruction');
      }
      return;
    }

    if (tool === 'obstruction_walkway') {
      if (!store.isDrawing) {
        store.setIsDrawing(true);
        store.addDrawingVertex(point);
      } else {
        const p1 = store.drawingVertices[0];
        const obs: DesignObstruction = {
          id: uid(), type: 'walkway', roofId,
          vertices: [
            p1, { x: point.x, y: p1.y },
            point, { x: p1.x, y: point.y },
          ],
          height: 0, width: Math.abs(point.x - p1.x) / store.pxPerMeter,
        };
        store.addObstruction(obs);
        store.clearDrawing();
        store.setActiveTool('select');
        store.selectObjects([obs.id], 'obstruction');
      }
      return;
    }

    if (tool === 'obstruction_tree' || tool === 'obstruction_car' || tool === 'obstruction_motorcycle') {
      const newId = uid();
      let type: any = 'tree';
      let height = 5;
      let width = 2.5;
      let radius = 2.5;
      if (tool === 'obstruction_car') {
        type = 'car'; height = 1.6; width = 2.0; radius = 4.5;
      } else if (tool === 'obstruction_motorcycle') {
        type = 'motorcycle'; height = 1.2; width = 0.8; radius = 2.0;
      }
      store.addObstruction({
        id: newId, type, roofId,
        vertices: [], center: point, height, width, radius,
        trunkHeight: 3, crownHeight: 4, crownRadius: 2.5,
        treeModel: 'ficus', azimuth: 0,
      });
      store.setActiveTool('select');
      store.selectObjects([newId], 'obstruction');
      return;
    }

    // Polygon / line types: add vertices
    if (!store.isDrawing) {
      store.setIsDrawing(true);
      store.addDrawingVertex(point);
    } else {
      if (store.drawingVertices.length >= 2 && isNearPoint(point, store.drawingVertices[0], 15 / store.canvasScale)) {
        finishObstruction();
      } else {
        store.addDrawingVertex(point);
      }
    }
  };

  /** Places one panel, or a whole table with its first panel under the mouse. */
  const addModules = (point: Point2D, wholeTable = false) => {
    const store = useDesignStore.getState();
    const roof = store.roofs.find(r => pointInPolygon(point, r.vertices));
    let sa = roof ? store.subArrays.find(a => a.roofId === roof.id) : store.subArrays[0];
    if (!sa) {
      const specId = store.projectConfig?.defaultModuleId || MODULE_DATABASE[0].id;
      sa = {
        id: uid(), roofId: roof?.id ?? store.roofs[0]?.id ?? '', moduleSpecId: specId,
        modules: [], tilt: 10, azimuth: 180, mountHeight: 0.15,
        rowSpacing: 1.5, rowSpacingMode: 'auto', orientation: 'portrait',
        tableRows: 2, tableCols: 3, vSpacing: 0.02, hSpacing: 0.02,
        tableSpacing: 0.5, templateType: 'tilted_mount', structureType: 'default',
      };
      store.addSubArray(sa);
    }

    // Derive grid indices from the drop position so the BOM engine's
    // clamp/table math sees adjacent hand-placed panels as one table
    // instead of every panel claiming row 0 / col 0.
    const spec = MODULE_DATABASE.find(m => m.id === sa!.moduleSpecId) || MODULE_DATABASE[0];
    let wPx = spec.widthMm / 1000 * store.pxPerMeter;
    let hPx = spec.lengthMm / 1000 * store.pxPerMeter;
    if (sa.orientation === 'landscape') [wPx, hPx] = [hPx, wPx];
    const pitchX = wPx + (sa.hSpacing ?? 0.02) * store.pxPerMeter;
    const pitchY = hPx + (sa.vSpacing ?? 0.02) * store.pxPerMeter;
    const anchor = sa.modules[0];
    const row = anchor ? anchor.row + Math.round((point.y - anchor.y) / pitchY) : 0;
    const col = anchor ? anchor.col + Math.round((point.x - anchor.x) / pitchX) : 0;
    const turn = (sa.azimuth - 180) * Math.PI / 180;
    const place = (r: number, c: number) => ({
      id: uid(), subArrayId: sa!.id,
      x: point.x + c * pitchX * Math.cos(turn) - r * pitchY * Math.sin(turn),
      y: point.y + c * pitchX * Math.sin(turn) + r * pitchY * Math.cos(turn),
      row: row + r, col: col + c,
    });

    if (!wholeTable) {
      store.addModuleToSubArray(sa.id, place(0, 0));
      return;
    }
    const table = Array.from({ length: sa.tableRows }, (_, r) => Array.from({ length: sa!.tableCols }, (_, c) => place(r, c))).flat();
    store.updateSubArray(sa.id, { modules: [...sa.modules, ...table] });
    store.updateBOM(sa.id);
  };

  // ─── Zoom / Pan ────────────────────────────────────────────────────────────

  const handleWheel = useCallback((e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const oldScale = store.canvasScale;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    // For trackpads (which may send small or large deltas) and pinch-to-zoom (ctrlKey),
    // we use an exponential decay to compute the scale factor smoothly.
    let zoomAmount = 0;
    if (e.evt.ctrlKey) {
      zoomAmount = e.evt.deltaY * 0.01;
    } else {
      zoomAmount = Math.sign(e.evt.deltaY) * Math.min(Math.abs(e.evt.deltaY * 0.003), 0.15);
    }
    
    const scaleFactor = Math.exp(-zoomAmount);
    const newScale = oldScale * scaleFactor;
    // Allow zooming out more and zooming in more
    const clampedScale = Math.max(0.02, Math.min(30, newScale));

    const mousePointTo = {
      x: (pointer.x - store.canvasOffset.x) / oldScale,
      y: (pointer.y - store.canvasOffset.y) / oldScale,
    };

    store.setCanvasScale(clampedScale);
    store.setCanvasOffset({
      x: pointer.x - mousePointTo.x * clampedScale,
      y: pointer.y - mousePointTo.y * clampedScale,
    });
  }, [store]);

  // ─── Touch pinch-to-zoom (mobile) ──────────────────────────────────────────
  // Two-finger pinch zooms toward the midpoint between fingers and pans with it,
  // mirroring native map gestures. Single-finger touches fall through to Konva's
  // built-in drag (pan) / tap (select) behaviour.
  const handleTouchMove = useCallback((e: Konva.KonvaEventObject<TouchEvent>) => {
    const touches = e.evt.touches;
    if (touches.length < 2) return;

    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const [t1, t2] = [touches[0], touches[1]];
    const box = stage.container().getBoundingClientRect();
    const p1 = { x: t1.clientX - box.left, y: t1.clientY - box.top };
    const p2 = { x: t2.clientX - box.left, y: t2.clientY - box.top };
    const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

    // Disable Konva's own dragging while pinching so the two gestures don't fight.
    if (!pinchingRef.current) {
      pinchingRef.current = true;
      stage.stopDrag();
    }

    const last = lastPinchRef.current;
    if (last && last.dist > 0) {
      const oldScale = store.canvasScale;
      const newScale = Math.max(0.02, Math.min(30, oldScale * (dist / last.dist)));

      // Keep the point under the pinch center anchored while zooming.
      const pointTo = {
        x: (center.x - store.canvasOffset.x) / oldScale,
        y: (center.y - store.canvasOffset.y) / oldScale,
      };
      store.setCanvasScale(newScale);
      store.setCanvasOffset({
        x: center.x - pointTo.x * newScale + (center.x - last.center.x),
        y: center.y - pointTo.y * newScale + (center.y - last.center.y),
      });
    }
    lastPinchRef.current = { dist, center };
  }, [store]);

  const handleTouchEnd = useCallback((e: Konva.KonvaEventObject<TouchEvent>) => {
    if (e.evt.touches.length < 2) {
      lastPinchRef.current = null;
      pinchingRef.current = false;
    }
  }, []);

  // ─── Render ────────────────────────────────────────────────────────────────

  const zoomBy = (factor: number) => {
    const { canvasScale, canvasOffset, setCanvasScale, setCanvasOffset } = useDesignStore.getState();
    const scale = Math.max(0.02, Math.min(30, canvasScale * factor));
    const middle = { x: dims.w / 2, y: dims.h / 2 };
    setCanvasScale(scale);
    setCanvasOffset({
      x: middle.x - ((middle.x - canvasOffset.x) / canvasScale) * scale,
      y: middle.y - ((middle.y - canvasOffset.y) / canvasScale) * scale,
    });
  };

  const fitDesign = () => {
    const { roofs, subArrays, setCanvasScale, setCanvasOffset, pxPerMeter } = useDesignStore.getState();
    const points = [...roofs.flatMap(r => r.vertices), ...subArrays.flatMap(sa => sa.modules)];
    if (points.length === 0) points.push({ x: -20 * pxPerMeter, y: -20 * pxPerMeter }, { x: 20 * pxPerMeter, y: 20 * pxPerMeter });
    const box = points.reduce(
      (b, p) => ({ x0: Math.min(b.x0, p.x), x1: Math.max(b.x1, p.x), y0: Math.min(b.y0, p.y), y1: Math.max(b.y1, p.y) }),
      { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
    );
    const room = 80;
    const scale = Math.max(0.02, Math.min(5,
      (dims.w - room * 2) / Math.max(1, box.x1 - box.x0),
      (dims.h - room * 2) / Math.max(1, box.y1 - box.y0),
    ));
    setCanvasScale(scale);
    setCanvasOffset({ x: dims.w / 2 - ((box.x0 + box.x1) / 2) * scale, y: dims.h / 2 - ((box.y0 + box.y1) / 2) * scale });
  };

  const drawingHint = getDrawingHint(store.activeTool, store.isDrawing, store.drawingVertices.length);

  return (
    <div className="studio-canvas-area" ref={containerRef}>
      {drawingHint && <div className="drawing-hint">{drawingHint}</div>}

      {store.solarAccessError && (
        <div style={{
          position: 'absolute', top: 16, left: 16, right: 16, zIndex: 50,
          background: '#fee2e2', border: '1px solid #ef4444', color: '#b91c1c',
          padding: '12px 16px', borderRadius: '6px',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          boxShadow: '0 4px 6px rgba(0,0,0,0.1)'
        }}>
          <div>
            <strong>Shading analysis unavailable:</strong> {store.solarAccessError.message}
          </div>
          <button onClick={store.clearSolarAccessError} style={{
            background: 'none', border: 'none', color: '#b91c1c', cursor: 'pointer', fontSize: '18px', fontWeight: 'bold'
          }}>×</button>
        </div>
      )}

      {/* Solar access legend (panels) */}
      {(store.solarAccessRun || store.solarAccessStale) && (
        <div style={{
          position: 'absolute', bottom: 84, left: 16, zIndex: 30,
          display: 'flex', flexDirection: 'column',
          width: '320px', border: '1px solid #000', backgroundColor: '#fff',
        }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#000', padding: '3px 6px 0', display: 'flex', justifyContent: 'space-between' }}>
            <span>Solar Access (panels)</span>
            {store.solarAccessStale && <span style={{ color: '#ef4444' }}>(Stale)</span>}
          </div>
          <div style={{
            height: '28px', width: '100%',
            background: 'linear-gradient(to right, #ef4444 0%, #f97316 20%, #facc15 40%, #84cc16 60%, #22c55e 80%, #15803d 100%)',
            borderBottom: '1px solid #000'
          }} />
          <div style={{ 
            display: 'flex', justifyContent: 'space-between', 
            fontSize: '11px', color: '#000', fontWeight: 'bold', 
            padding: '2px 6px 4px 6px', position: 'relative'
          }}>
            {[0.7, 0.76, 0.82, 0.88, 0.94, 1.0].map((val) => (
              <div key={val} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative' }}>
                <div style={{ position: 'absolute', top: '-6px', width: '1px', height: '6px', backgroundColor: '#000' }} />
                <span>{val}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Irradiance map legend — roof faces, by orientation */}
      {store.irradianceMap.enabled && (
        <div style={{
          position: 'absolute', bottom: store.solarAccessRun || store.solarAccessStale ? 146 : 44, left: 16, zIndex: 30,
          background: '#1a1d27cc', backdropFilter: 'blur(8px)',
          border: '1px solid #2a2d3a', borderRadius: 8, padding: '8px 12px',
          display: 'flex', flexDirection: 'column', gap: 4,
        }}>
          <div style={{ fontSize: 10, color: '#f59e0b', fontWeight: 600, marginBottom: 2 }}>
            ☀ Irradiance Map (roof)
            {store.solarAnalysisComputing && <span style={{ color: '#94a3b8', fontWeight: 400 }}> · computing…</span>}
            {!store.solarAnalysisComputing && store.solarAccessStale && <span style={{ color: '#ef4444', fontWeight: 400 }}> · stale</span>}
          </div>
          <div style={{
            width: 140, height: 10, borderRadius: 4,
            background: 'linear-gradient(to right, #2563eb, #7c3aed, #eab308, #f97316, #ef4444)',
          }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: '#94a3b8' }}>
            <span>Low</span><span>kWh/m²/yr</span><span>High</span>
          </div>
        </div>
      )}

      {/* Compass rose — top right */}
      <div style={{
        position: 'absolute', top: 12, right: 12, zIndex: 30,
        width: 48, height: 48,
        background: '#1a1d27cc', backdropFilter: 'blur(8px)',
        border: '1px solid #2a2d3a', borderRadius: '50%',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <svg width="40" height="40" viewBox="0 0 40 40">
          {/* N arrow */}
          <polygon points="20,4 17,20 20,18 23,20" fill="#ef4444" />
          {/* S arrow */}
          <polygon points="20,36 17,20 20,22 23,20" fill="#94a3b8" />
          {/* E/W ticks */}
          <line x1="4" y1="20" x2="8" y2="20" stroke="#64748b" strokeWidth="1.5" />
          <line x1="32" y1="20" x2="36" y2="20" stroke="#64748b" strokeWidth="1.5" />
          {/* Center dot */}
          <circle cx="20" cy="20" r="2" fill="#e2e8f0" />
          {/* Labels */}
          <text x="20" y="3" textAnchor="middle" fontSize="7" fill="#ef4444" fontWeight="bold">N</text>
          <text x="20" y="40" textAnchor="middle" fontSize="7" fill="#94a3b8">S</text>
          <text x="1" y="23" textAnchor="middle" fontSize="7" fill="#94a3b8">W</text>
          <text x="39" y="23" textAnchor="middle" fontSize="7" fill="#94a3b8">E</text>
        </svg>
      </div>




      <Stage
        ref={stageRef}
        width={dims.w}
        height={dims.h}
        scaleX={store.canvasScale}
        scaleY={store.canvasScale}
        x={store.canvasOffset.x}
        y={store.canvasOffset.y}
        draggable={store.activeTool === 'select' && !isPanning}
        onClick={handleStageClick}
        onDblClick={handleDblClick}
        onWheel={handleWheel}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDragEnd={(e) => {
          store.setCanvasOffset({ x: e.target.x(), y: e.target.y() });
        }}
        style={{ cursor: isPanning ? 'grabbing' : 'default', position: 'relative', zIndex: 1 }}
      >
        <Layer listening={false}>
          <GridShape width={dims.w} height={dims.h} />
        </Layer>

        {/* Map background layer — inside Konva, perfectly synced with canvas */}
        {(() => {
          const lat = store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude ?? 28.6139;
          const lng = store.locationData?.lng ?? store.projectOrigin?.lng ?? 77.2090;
          return (
            <SatelliteKonvaLayer
              lat={lat}
              lng={lng}
              pxPerMeter={store.pxPerMeter}
              imageUrl={store.locationData?.imageUrl}
              mapSource={store.canvasUI.mapSource || 'satellite'}
              dualMapEnabled={store.canvasUI.dualMapEnabled}
            />
          );
        })()}

        {/* Roofs layer */}
        <Layer>
          {store.roofs.map(roof => {
            const flat = roof.vertices.flatMap(v => [v.x, v.y]);
            const isSelected = store.selectedIds.includes(roof.id);
            const irrColor = roofIrradianceColor.get(roof.id);
            return (
              <Group key={roof.id}>
                <Line
                  id={roof.id}
                  name="roof"
                  data-type="roof"
                  points={flat}
                  closed
                  fill={irrColor ? irrColor : roof.color + '22'}
                  opacity={irrColor ? 0.85 : 1}
                  stroke={isSelected ? '#fbbf24' : roof.color}
                  strokeWidth={isSelected ? 2.5 : 1.5}
                  hitStrokeWidth={10}
                  onClick={(e) => {
                    if (store.activeTool === 'select') {
                      e.cancelBubble = true;
                      store.selectObjects([roof.id], 'roof');
                    }
                  }}
                  onTap={(e) => {
                    if (store.activeTool === 'select') {
                      e.cancelBubble = true;
                      store.selectObjects([roof.id], 'roof');
                    }
                  }}
                />
                {/* Ray-traced shading heatmap overlay (obstruction/panel/inverter shadows) */}
                {(() => {
                  const heat = roofHeatmapImages.get(roof.id);
                  if (!heat) return null;
                  return (
                    <Group
                      listening={false}
                      clipFunc={(ctx) => {
                        ctx.beginPath();
                        roof.vertices.forEach((v, i) => i === 0 ? ctx.moveTo(v.x, v.y) : ctx.lineTo(v.x, v.y));
                        ctx.closePath();
                      }}
                    >
                      <KonvaImage
                        image={heat.canvas}
                        x={heat.x}
                        y={heat.y}
                        width={heat.width}
                        height={heat.height}
                        opacity={store.solarAccessStale ? 0.5 : 0.9}
                        listening={false}
                      />
                    </Group>
                  );
                })()}
                {store.layers.setbackLines && roof.vertices.length >= 3 && (() => {
                  let avg = (roof.setbacks.n + roof.setbacks.e + roof.setbacks.s + roof.setbacks.w) / 4;
                  if (roof.templateType === 'tilted_mount') {
                    const pThick = roof.parapetThickness ?? 0.3;
                    const pOut = roof.setbackOutside ?? 0.1;
                    const pIn = roof.setbackInside ?? 0.1;
                    avg = pOut + pThick + pIn;
                  }
                  const insetPts = insetPolygon(roof.vertices, avg * store.pxPerMeter);
                  if (insetPts.length < 3) return null;
                  return (
                    <Line
                      points={insetPts.flatMap((v: Point2D) => [v.x, v.y])}
                      closed
                      stroke="#f59e0b44"
                      strokeWidth={1}
                      dash={[6, 4]}
                      listening={false}
                    />
                  );
                })()}
                {/* Roof label */}
                <Text
                  x={roof.vertices[0]?.x || 0}
                  y={(roof.vertices[0]?.y || 0) - 16 / store.canvasScale}
                  text={roof.name}
                  fontSize={14 / store.canvasScale}
                  fill={roof.color}
                  listening={false}
                />
                
                {/* Editable Vertices & Edge Lengths */}
                {isSelected && (
                  <Group>
                    {roof.vertices.map((v, i) => {
                      const nextIdx = (i + 1) % roof.vertices.length;
                      const nextV = roof.vertices[nextIdx];
                      const d = distance(v, nextV) / store.pxPerMeter;
                      const size = 10 / store.canvasScale;
                      
                      return (
                        <Group key={`edge-${i}`}>
                          <Rect
                            x={v.x - size / 2}
                            y={v.y - size / 2}
                            width={size}
                            height={size}
                            fill="#f59e0b"
                            draggable
                            onDragEnd={(e) => {
                              const newVertices = [...roof.vertices];
                              newVertices[i] = { x: e.target.x(), y: e.target.y() };
                              store.updateRoof(roof.id, { vertices: newVertices });
                            }}
                          />
                          <Text
                            x={(v.x + nextV.x) / 2 - 15 / store.canvasScale}
                            y={(v.y + nextV.y) / 2 - 10 / store.canvasScale}
                            text={d.toFixed(2)}
                            fontSize={14 / store.canvasScale}
                            fontStyle="bold"
                            fill="#ffffff"
                            stroke="#000000"
                            strokeWidth={3 / store.canvasScale}
                            fillAfterStrokeEnabled={true}
                            listening={false}
                          />
                        </Group>
                      );
                    })}
                  </Group>
                )}
              </Group>
            );
          })}
        </Layer>

        {/* Obstructions layer */}
        <Layer>
          {store.obstructions.map(obs => {
            const isSelected = store.selectedIds.includes(obs.id);
            const strokeColor = isSelected ? '#fbbf24' : '#ef4444';

            if (['cylinder', 'tank', 'dish', 'chimney', 'windmill', 'light'].includes(obs.type) && obs.center) {
              return (
                <Circle
                  key={obs.id}
                  id={obs.id}
                  name="obstruction"
                  data-type="obstruction"
                  x={obs.center.x}
                  y={obs.center.y}
                  radius={obs.radius || 15}
                  fill={obs.type === 'light' ? '#fef08a66' : '#ef444433'}
                  stroke={obs.type === 'light' ? '#eab308' : strokeColor}
                  strokeWidth={1.5}
                  hitStrokeWidth={15}
                  draggable={store.activeTool === 'select'}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onDragEnd={(e) => {
                    store.updateObstruction(obs.id, {
                      center: { x: e.target.x(), y: e.target.y() },
                    });
                  }}
                />
              );
            }

            if ((obs.type === 'tree' || obs.type === 'car' || obs.type === 'motorcycle') && obs.center) {
              const isCar = obs.type === 'car';
              const isMotorcycle = obs.type === 'motorcycle';
              const r = isCar
                ? Math.max((obs.width || 2.0) / 2, (obs.length || obs.radius || 4.5) / 2) * store.pxPerMeter
                : isMotorcycle
                ? Math.max((obs.width || 0.8) / 2, (obs.length || obs.radius || 2.0) / 2) * store.pxPerMeter
                : (obs.radius || 2.5) * store.pxPerMeter;
              const icon = isCar ? '🚗' : isMotorcycle ? '🏍️' : '🌳';
              const color = isCar ? '#3b82f6' : isMotorcycle ? '#f59e0b' : '#16a34a';
              const bgColor = isCar ? '#3b82f633' : isMotorcycle ? '#f59e0b33' : '#16a34a33';

              return (
                <Group key={obs.id} x={obs.center.x} y={obs.center.y} draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    store.updateObstruction(obs.id, {
                      center: { x: e.target.x(), y: e.target.y() },
                    });
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                >
                  <Circle radius={r} fill={bgColor} stroke={isSelected ? '#fbbf24' : color} strokeWidth={isSelected ? 3 : 1.5} hitStrokeWidth={15}
                    id={obs.id} name="obstruction" data-type="obstruction" />
                  {store.layers.obstructionLabels && (
                    <Text text={`${icon} ${obs.type}`} fontSize={10} fill={color} y={-r - 14} x={-20} listening={false} />
                  )}
                </Group>
              );
            }

            if (obs.type === 'walkway' && obs.vertices && obs.vertices.length >= 4) {
              const flat = obs.vertices.flatMap(v => [v.x, v.y]);
              return (
                <Group key={obs.id}
                  draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    const dx = e.target.x();
                    const dy = e.target.y();
                    store.updateObstruction(obs.id, {
                      vertices: obs.vertices.map(v => ({ x: v.x + dx, y: v.y + dy })),
                    });
                    e.target.x(0);
                    e.target.y(0);
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                >
                  <Line id={obs.id} name="obstruction" data-type="obstruction" points={flat} closed
                    fill="#f59e0b22" stroke="#f59e0b" strokeWidth={1} dash={[4, 4]} hitStrokeWidth={15} />
                  {/* Hatching */}
                  {(() => {
                    const minX = Math.min(...obs.vertices.map(v => v.x));
                    const maxX = Math.max(...obs.vertices.map(v => v.x));
                    const minY = Math.min(...obs.vertices.map(v => v.y));
                    const maxY = Math.max(...obs.vertices.map(v => v.y));
                    const lines: JSX.Element[] = [];
                    for (let x = minX; x < maxX; x += 8) {
                      lines.push(
                        <Line key={`h-${obs.id}-${x}`} points={[x, minY, x + 8, maxY]}
                          stroke="#f59e0b22" strokeWidth={0.5} listening={false} />
                      );
                    }
                    return lines;
                  })()}
                </Group>
              );
            }

            if ((obs.type === 'safety_line' || obs.type === 'property_line') && obs.vertices) {
              const flat = obs.vertices.flatMap(v => [v.x, v.y]);
              return (
                <Line key={obs.id} id={obs.id} name="obstruction" data-type="obstruction"
                  points={flat} stroke={strokeColor} strokeWidth={1.5}
                  dash={[8, 4]} hitStrokeWidth={15}
                  draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    const dx = e.target.x();
                    const dy = e.target.y();
                    store.updateObstruction(obs.id, {
                      vertices: obs.vertices.map(v => ({ x: v.x + dx, y: v.y + dy })),
                    });
                    e.target.x(0);
                    e.target.y(0);
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }} />
              );
            }

            if (obs.type === 'handrail' && obs.vertices) {
              const flat = obs.vertices.flatMap(v => [v.x, v.y]);
              const isSelected = store.selectedIds.includes(obs.id);
              return (
                <Line key={obs.id} id={obs.id} name="obstruction" data-type="obstruction"
                  points={flat} stroke={isSelected ? '#fbbf24' : '#eab308'} strokeWidth={3} hitStrokeWidth={15}
                  draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    const dx = e.target.x();
                    const dy = e.target.y();
                    store.updateObstruction(obs.id, {
                      vertices: obs.vertices.map(v => ({ x: v.x + dx, y: v.y + dy })),
                    });
                    e.target.x(0);
                    e.target.y(0);
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }} />
              );
            }

            if (obs.type === 'ladder' && obs.vertices && obs.vertices.length === 2) {
              const flat = obs.vertices.flatMap(v => [v.x, v.y]);
              return (
                <Line key={obs.id} id={obs.id} name="obstruction" data-type="obstruction"
                  points={flat} stroke={strokeColor} strokeWidth={4} hitStrokeWidth={15}
                  dash={[2, 2]} // dashed to look slightly like a ladder in 2D
                  draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    const dx = e.target.x();
                    const dy = e.target.y();
                    store.updateObstruction(obs.id, {
                      vertices: obs.vertices.map(v => ({ x: v.x + dx, y: v.y + dy })),
                    });
                    e.target.x(0);
                    e.target.y(0);
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }} />
              );
            }

            // Polygon / Rectangle
            if (obs.vertices && obs.vertices.length >= 3) {
              const flat = obs.vertices.flatMap(v => [v.x, v.y]);
              const fill = obs.type === 'road' ? '#33415555' : (obs.type === 'gate' ? '#f59e0b55' : (obs.type === 'door' ? '#4b556355' : (obs.type === 'window' ? '#38bdf855' : '#ef444422')));
              const stroke = obs.type === 'road' ? '#94a3b8' : (obs.type === 'gate' ? '#f59e0b' : (obs.type === 'door' ? '#6b7280' : (obs.type === 'window' ? '#38bdf8' : strokeColor)));
              return (
                <Line key={obs.id} id={obs.id} name="obstruction" data-type="obstruction"
                  points={flat} closed fill={fill} stroke={stroke}
                  strokeWidth={1.5} hitStrokeWidth={15}
                  draggable={store.activeTool === 'select'}
                  onDragEnd={(e) => {
                    const dx = e.target.x();
                    const dy = e.target.y();
                    store.updateObstruction(obs.id, {
                      vertices: obs.vertices.map(v => ({ x: v.x + dx, y: v.y + dy })),
                    });
                    e.target.x(0);
                    e.target.y(0);
                  }}
                  onClick={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }}
                  onTap={(e) => { if (store.activeTool === 'select') { e.cancelBubble = true; store.selectObjects([obs.id], 'obstruction'); } }} />
              );
            }

            return null;
          })}
        </Layer>

        {/* Shadow layer — rendered below modules */}
        {store.sunSimulation.enabled && store.sunSimulation.sunElevation > 0 && (
          <Layer listening={false}>
            {store.obstructions.map(obs => {
              const metersPerPixel = 1 / store.pxPerMeter;
              const obstructionHeight = obs.type === 'tree'
                ? (obs.trunkHeight || 3) + (obs.crownHeight || 4)
                : obs.height || 1.5;
              const shadowVec = calculateShadowVector(
                { azimuth: store.sunSimulation.sunAzimuth, elevation: store.sunSimulation.sunElevation, declination: 0, hourAngle: 0, isAboveHorizon: true },
                obstructionHeight,
                metersPerPixel
              );
              if (shadowVec.length === 0) return null;

              if (['cylinder', 'tank', 'dish', 'chimney', 'windmill', 'light'].includes(obs.type) && obs.center) {
                const pts = calculateCylinderShadow(obs.center.x, obs.center.y, obs.radius || 15, shadowVec);
                if (pts.length === 0) return null;
                return (
                  <Line key={`sh-${obs.id}`} points={pts} closed
                    fill="#00000055" stroke="transparent" strokeWidth={0} />
                );
              }

              if (obs.type === 'tree' && obs.center) {
                const treeShadow = calculateTreeShadow(
                  obs.center.x, obs.center.y,
                  (obs.trunkHeight || 3) * store.pxPerMeter,
                  (obs.crownRadius || 2.5) * store.pxPerMeter,
                  (obs.crownHeight || 4) * store.pxPerMeter,
                  shadowVec,
                  { azimuth: store.sunSimulation.sunAzimuth, elevation: store.sunSimulation.sunElevation, declination: 0, hourAngle: 0, isAboveHorizon: true }
                );
                if (treeShadow.radiusX === 0) return null;
                return (
                  <Ellipse key={`sh-${obs.id}`}
                    x={treeShadow.centerX} y={treeShadow.centerY}
                    radiusX={treeShadow.radiusX} radiusY={treeShadow.radiusY}
                    rotation={store.sunSimulation.sunAzimuth}
                    fill="#00000055" stroke="transparent" />
                );
              }

              if (obs.vertices && obs.vertices.length >= 2) {
                const flat = obs.vertices.flatMap(v => [v.x, v.y]);
                const pts = calculatePolygonShadow(flat, obs.height || 0.6, shadowVec);
                if (pts.length === 0) return null;
                return (
                  <Line key={`sh-${obs.id}`} points={pts} closed
                    fill="#00000055" stroke="transparent" strokeWidth={0} />
                );
              }

              return null;
            })}
          </Layer>
        )}

        <ModulesLayer stringColors={moduleStringColorMap} />

        {store.layers.stringing && <StringsLayer />}

        {/* Inverters layer */}
        <Layer>
          {store.inverters.map(inv => {
            const invSpec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
            const isSelected = store.selectedIds.includes(inv.id);
            return (
              <Group key={inv.id} x={inv.x} y={inv.y} draggable
                onDragEnd={(e) => {
                  const mount = snapToNearestWall({ x: e.target.x(), y: e.target.y() }, store);
                  if (mount) {
                    store.updateInverter(inv.id, { 
                      x: mount.x, 
                      y: mount.y,
                      elevation: mount.elevation,
                      rotation: mount.rotation,
                      mountType: 'wall',
                      roofId: mount.roofId,
                      wallIndex: mount.wallIndex
                    });
                    // Reset Konva node position to the snapped coordinates so the
                    // internal position matches the store — prevents visual desync.
                    e.target.position({ x: mount.x, y: mount.y });
                  } else {
                    store.updateInverter(inv.id, { 
                      x: e.target.x(), y: e.target.y(),
                      mountType: undefined, roofId: undefined, wallIndex: undefined 
                    });
                  }
                }}
              >
                <Rect
                  id={inv.id}
                  name="inverter"
                  data-type="inverter"
                  width={30}
                  height={30}
                  offsetX={15}
                  offsetY={15}
                  fill="#7c3aed33"
                  stroke={isSelected ? '#fbbf24' : '#7c3aed'}
                  strokeWidth={isSelected ? 2 : 1.5}
                  cornerRadius={4}
                />
                <Text text="⚡" fontSize={14} offsetX={7} offsetY={7} listening={false} />
                <Text text={invSpec?.model || 'INV'} fontSize={8} fill="#a78bfa" y={18} offsetX={15} width={30} align="center" listening={false} />
              </Group>
            );
          })}
        </Layer>

        {/* Dimension lines */}
        <Layer listening={false}>
          {store.dimensions.map(dim => {
            const d = distance(dim.p1, dim.p2);
            const distM = d / store.pxPerMeter;
            const midX = (dim.p1.x + dim.p2.x) / 2;
            const midY = (dim.p1.y + dim.p2.y) / 2;
            return (
              <Group key={dim.id}>
                <Line
                  id={dim.id}
                  name="dimension"
                  data-type="dimension"
                  points={[dim.p1.x, dim.p1.y, dim.p2.x, dim.p2.y]}
                  stroke="#f59e0b"
                  strokeWidth={1}
                />
                <Circle x={dim.p1.x} y={dim.p1.y} radius={3} fill="#f59e0b" />
                <Circle x={dim.p2.x} y={dim.p2.y} radius={3} fill="#f59e0b" />
                <Text
                  x={midX - 20 / store.canvasScale}
                  y={midY - 14 / store.canvasScale}
                  text={`${distM.toFixed(2)} m`}
                  fontSize={14 / store.canvasScale}
                  fontStyle="bold"
                  fill="#ffffff"
                  stroke="#000000"
                  strokeWidth={3 / store.canvasScale}
                  fillAfterStrokeEnabled={true}
                  listening={false}
                />
              </Group>
            );
          })}
        </Layer>

        {/* Text blocks */}
        <Layer>
          {store.textBlocks.map(tb => {
            const isSelected = store.selectedIds.includes(tb.id);
            const w = tb.width || 100;
            const h = tb.height || 50;
            return (
              <Group
                key={tb.id}
                id={tb.id}
                name="textBlock"
                data-type="textBlock"
                x={tb.x}
                y={tb.y}
                draggable
                onDragEnd={(e) => {
                  store.updateTextBlock(tb.id, { x: e.target.x(), y: e.target.y() });
                }}
              >
                <Rect
                  id={tb.id}
                  name="textBlock"
                  data-type="textBlock"
                  width={w}
                  height={h}
                  stroke={isSelected ? '#fbbf24' : (tb.shapeColor || '#262626')}
                  strokeWidth={isSelected ? 2 : (tb.shapeWidth || 1)}
                  fill="transparent"
                />
                <Text
                  id={tb.id}
                  name="textBlock"
                  data-type="textBlock"
                  text={tb.text}
                  width={w}
                  height={h}
                  padding={8}
                  fontSize={tb.fontSize}
                  fill={tb.color}
                  fontFamily={tb.font || 'sans-serif'}
                  fontStyle={`${tb.isBold ? 'bold ' : ''}${tb.isItalic ? 'italic' : ''}${isSelected && !tb.isBold && !tb.isItalic ? 'normal' : ''}`}
                  align="left"
                  verticalAlign="top"
                />
              </Group>
            );
          })}
        </Layer>

        {store.drawingVertices.length > 0 && <DrawingPreview />}

        {/* Lasso / Text Box selection preview */}
        {store.isDrawing && (store.activeTool === 'lasso' || store.activeTool === 'text_block') && lassoEnd && store.drawingVertices.length > 0 && (
          <Layer listening={false}>
            <Rect
              x={Math.min(store.drawingVertices[0].x, lassoEnd.x)}
              y={Math.min(store.drawingVertices[0].y, lassoEnd.y)}
              width={Math.abs(lassoEnd.x - store.drawingVertices[0].x)}
              height={Math.abs(lassoEnd.y - store.drawingVertices[0].y)}
              fill={store.activeTool === 'lasso' ? "#17171711" : "transparent"}
              stroke="#94a3b8"
              strokeWidth={1}
              dash={[4, 4]}
            />
          </Layer>
        )}
      </Stage>

      {/* Bottom bar — Map Source, 3D Source, Dual Map, Resize + coordinate display */}
      <div className="canvas-bottom-bar" style={{
        position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 30,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: '#1a1d27ee', borderTop: '1px solid #2a2d3a',
        padding: '4px 12px', gap: 8,
      }}>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          {([['satellite', 'Satellite'], ['hybrid', 'Satellite + names'], ['roadmap', 'Street map']] as const).map(([src, label]) => (
            <button
              key={src}
              className={`canvas-chip ${store.canvasUI.mapSource === src ? 'active' : ''}`}
              onClick={() => store.setCanvasUI({ mapSource: src })}
            >
              {label}
            </button>
          ))}
          <button
            className={`canvas-chip ${store.canvasUI.dualMapEnabled ? 'active' : ''}`}
            onClick={() => store.setCanvasUI({ dualMapEnabled: !store.canvasUI.dualMapEnabled })}
            title="Satellite on the left, street map on the right"
          >
            Split map
          </button>
        </div>

        <div className="canvas-zoom">
          {store.selectedIds.length > 0 && <span style={{ color: '#fbbf24' }}>{store.selectedIds.length} selected</span>}
          <CursorPosition />
          <button onClick={() => zoomBy(1 / 1.25)} title="Zoom out" aria-label="Zoom out">−</button>
          <span style={{ minWidth: 40, textAlign: 'center' }}>{(store.canvasScale * 100).toFixed(0)}%</span>
          <button onClick={() => zoomBy(1.25)} title="Zoom in" aria-label="Zoom in">+</button>
          <button onClick={fitDesign} title="Show the whole design">Fit</button>
        </div>
      </div>
    </div>
  );
}

// ─── Layers that redraw on their own, so panning and zooming stay light ──────

/** Grid lines for the part that is on screen, at least 16 screen pixels apart. */
function GridShape({ width, height }: { width: number; height: number }) {
  const store = useStudioStore();
  const { canvasScale: scale, canvasOffset: offset } = store;
  return (
    <Shape
      perfectDraw={false}
      stroke="#1e2030"
      strokeWidth={0.5 / scale}
      sceneFunc={(ctx, shape) => {
        let step = GRID_SIZE;
        while (step * scale < 16) step *= 2;
        const left = -offset.x / scale, top = -offset.y / scale;
        const right = left + width / scale, bottom = top + height / scale;
        ctx.beginPath();
        for (let x = Math.ceil(left / step) * step; x <= right; x += step) { ctx.moveTo(x, top); ctx.lineTo(x, bottom); }
        for (let y = Math.ceil(top / step) * step; y <= bottom; y += step) { ctx.moveTo(left, y); ctx.lineTo(right, y); }
        ctx.strokeShape(shape);
      }}
    />
  );
}

const ModuleRect = memo(function ModuleRect({ id, x, y, width, height, rotation, fill, isSelected }: {
  id: string; x: number; y: number; width: number; height: number; rotation: number; fill: string; isSelected: boolean;
}) {
  return (
    <Rect
      id={id}
      name="module"
      data-type="module"
      x={x}
      y={y}
      offsetX={width / 2}
      offsetY={height / 2}
      width={width}
      height={height}
      rotation={rotation}
      fill={fill}
      stroke={isSelected ? '#fbbf24' : '#171717'}
      strokeWidth={isSelected ? 2 : 0.5}
      perfectDraw={false}
      shadowForStrokeEnabled={false}
    />
  );
});

const ModulesLayer = memo(function ModulesLayer({ stringColors }: { stringColors: Map<string, string> }) {
  const store = useStudioStore();
  const selected = new Set(store.selectedIds);
  const { solarAccess, solarAccessRun, pxPerMeter } = store;
  return (
    <Layer>
      {store.subArrays.map(sa => {
        const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
        if (!spec) return null;
        let mw = spec.widthMm / 1000 * pxPerMeter;
        let mh = spec.lengthMm / 1000 * pxPerMeter;
        if (sa.orientation === 'landscape') [mw, mh] = [mh, mw];
        return sa.modules.map(mod => {
          // Panels show SOLAR ACCESS (shading %) once it has run, their string until then. The irradiance map
          // is a separate roof-face overlay and does not recolour panels.
          const solarPct = solarAccess[mod.id];
          return (
            <ModuleRect
              key={mod.id}
              id={mod.id}
              x={mod.x}
              y={mod.y}
              width={mw}
              height={mh}
              rotation={sa.azimuth - 180}
              fill={solarAccessRun && solarPct !== undefined ? solarAccessColor(solarPct) : stringColors.get(mod.id) || '#1e3a5f'}
              isSelected={selected.has(mod.id)}
            />
          );
        });
      })}
    </Layer>
  );
});

const StringsLayer = memo(function StringsLayer() {
  const store = useStudioStore();
  const positions = new Map<string, Point2D>();
  for (const sa of store.subArrays) for (const mod of sa.modules) positions.set(mod.id, mod);
  let index = 0;
  return (
    <Layer listening={false}>
      {store.inverters.map(inv => {
        const spec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
        return inv.strings.map((str, si) => {
          const lineColor = STRING_COLORS[index++ % STRING_COLORS.length];
          const points = str.moduleIds.flatMap(id => {
            const p = positions.get(id);
            return p ? [p.x, p.y] : [];
          });
          if (points.length === 0) return null;
          const isValid = !spec || (str.moduleIds.length >= spec.minString && str.moduleIds.length <= spec.maxString);
          return (
            <Line
              key={`${inv.id}-s${si}`}
              points={[...points, inv.x, inv.y]}
              stroke={isValid ? lineColor : '#ef4444'}
              strokeWidth={1.5}
              opacity={0.7}
              perfectDraw={false}
            />
          );
        });
      })}
    </Layer>
  );
});

/** The shape being drawn, up to the mouse. */
function DrawingPreview() {
  const store = useStudioStore();
  return (
    <Layer listening={false}>
      {(() => {
        const cursorPt = { x: store.cursor.x * store.pxPerMeter, y: store.cursor.y * store.pxPerMeter };
        const pts = store.isDrawing ? [...store.drawingVertices, cursorPt] : store.drawingVertices;
        return (
          <>
            <Line
              points={pts.flatMap(v => [v.x, v.y])}
              stroke="#f59e0b"
              strokeWidth={2}
              dash={[6, 3]}
            />
            {pts.map((v, i) => {
              const els: JSX.Element[] = [];
              const size = 10 / store.canvasScale;
              els.push(<Rect key={`v-${i}`} x={v.x - size / 2} y={v.y - size / 2} width={size} height={size} fill="#f59e0b" />);
              if (i > 0) {
                const prev = pts[i - 1];
                const d = distance(prev, v) / store.pxPerMeter;
                els.push(
                  <Text
                    key={`l-${i}`}
                    x={(prev.x + v.x) / 2 - 15 / store.canvasScale}
                    y={(prev.y + v.y) / 2 - 10 / store.canvasScale}
                    text={d.toFixed(2)}
                    fontSize={14 / store.canvasScale}
                    fontStyle="bold"
                    fill="#ffffff"
                    stroke="#000000"
                    strokeWidth={3 / store.canvasScale}
                    fillAfterStrokeEnabled={true}
                  />
                );
              }
              return els;
            })}
          </>
        );
      })()}
    </Layer>
  );
}

function CursorPosition() {
  const cursor = useDesignStore(s => s.cursor);
  return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{cursor.x.toFixed(2)} m, {cursor.y.toFixed(2)} m</span>;
}

// ─── Map Background Konva Layer — draws tiled & static imagery cleanly inside Konva ──

function MapTile({ urls, x, y, width, height, opacity }: { urls: string[]; x: number; y: number; width: number; height: number; opacity: number }) {
  const [img, setImg] = useState<HTMLImageElement | undefined>(undefined);

  useEffect(() => {
    let active = true;
    let idx = 0;

    const tryNext = () => {
      if (!active || idx >= urls.length) return;
      const url = urls[idx++];
      const image = new window.Image();
      // Use anonymous crossOrigin where possible to prevent canvas tainting
      if (url.includes('arcgisonline.com') || url.includes('openstreetmap.org') || url.includes('google.com')) {
        image.crossOrigin = 'anonymous';
      }
      image.onload = () => {
        if (active) setImg(image);
      };
      image.onerror = () => {
        if (!active) return;
        if (idx < urls.length) {
          tryNext();
        } else {
          // Final fallback: load without crossOrigin so at least the image displays cleanly
          const fallback = new window.Image();
          fallback.onload = () => {
            if (active) setImg(fallback);
          };
          fallback.src = url;
        }
      };
      image.src = url;
    };

    tryNext();
    return () => { active = false; };
  }, [urls.join('|')]);

  if (!img) return null;
  return <KonvaImage image={img} x={x} y={y} width={width} height={height} opacity={opacity} />;
}

const SatelliteKonvaLayer = memo(function SatelliteKonvaLayer({
  lat,
  lng,
  pxPerMeter,
  imageUrl,
  mapSource = 'satellite',
  dualMapEnabled = false
}: {
  lat: number;
  lng: number;
  pxPerMeter: number;
  imageUrl?: string;
  mapSource?: string;
  dualMapEnabled?: boolean;
}) {
  const zoom = 19;
  const metersPerPixel = getMercatorMetersPerPixel(lat, zoom);
  const n = Math.pow(2, zoom);
  const xTileExact = ((lng + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yTileExact = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;

  const centerTx = Math.floor(xTileExact);
  const centerTy = Math.floor(yTileExact);

  const tiles = useMemo(() => {
    const list: { key: string; urls: string[]; x: number; y: number; width: number; height: number }[] = [];
    const radius = 2; // 5x5 grid

    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = centerTx + dx;
        const ty = centerTy + dy;

        const dxMercatorPx = (tx - xTileExact) * 256;
        const dyMercatorPx = (ty - yTileExact) * 256;
        const xCanvas = dxMercatorPx * metersPerPixel * pxPerMeter;
        const yCanvas = dyMercatorPx * metersPerPixel * pxPerMeter;
        const widthCanvas = 256 * metersPerPixel * pxPerMeter;
        const heightCanvas = 256 * metersPerPixel * pxPerMeter;

        const urls: string[] = [];

        // Dual map mode: left side uses satellite, right side uses roadmap/osm
        const effectiveSource = dualMapEnabled ? (dxMercatorPx < 0 ? 'satellite' : 'roadmap') : mapSource;

        if (effectiveSource === 'osm') {
          urls.push(`https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`);
        } else if (effectiveSource === 'roadmap') {
          urls.push(`https://mt0.google.com/vt/lyrs=m&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://mt1.google.com/vt/lyrs=m&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://tile.openstreetmap.org/${zoom}/${tx}/${ty}.png`);
        } else if (effectiveSource === 'hybrid') {
          urls.push(`https://mt0.google.com/vt/lyrs=y&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://mt1.google.com/vt/lyrs=y&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`);
        } else {
          // satellite (default)
          urls.push(`https://mt0.google.com/vt/lyrs=s&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://mt1.google.com/vt/lyrs=s&x=${tx}&y=${ty}&z=${zoom}`);
          urls.push(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`);
        }

        list.push({
          key: `${tx}-${ty}-${effectiveSource}`,
          urls,
          x: xCanvas,
          y: yCanvas,
          width: widthCanvas,
          height: heightCanvas
        });
      }
    }
    return list;
  }, [centerTx, centerTy, xTileExact, yTileExact, metersPerPixel, pxPerMeter, mapSource, dualMapEnabled]);

  const physicalWidthM = 640 * metersPerPixel;
  const sizePx = physicalWidthM * pxPerMeter;

  return (
    <Layer listening={false}>
      {tiles.map(t => (
        <MapTile key={t.key} urls={t.urls} x={t.x} y={t.y} width={t.width} height={t.height} opacity={0.85} />
      ))}
      {dualMapEnabled && (
        // Divider line for Dual Map mode
        <Line
          points={[0, -sizePx, 0, sizePx]}
          stroke="#a855f7"
          strokeWidth={2}
          dash={[6, 6]}
        />
      )}
    </Layer>
  );
});
