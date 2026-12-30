// =============================================================================
// Solar Design Studio — Zustand Store with Undo/Redo
// =============================================================================

import { create } from 'zustand';
import { api } from '../../../lib/api';
import { useAuthStore } from '../../../store/authStore';
import { message } from 'antd';
import type {
  ToolType, ViewMode, DesignRoof, DesignObstruction, DesignSubArray,
  DesignInverter, DesignDimension, DesignTextBlock, DesignData,
  DesignModule, DesignString, DesignElevationMarker, LayerVisibility, SolarAccessResult,
  ModuleSpec, InverterSpec, Point2D, ClipboardItem,
  BOMItem, MountingConfig,
} from './types';
import { uid } from '../utils/geometry';
import { generateStructure, resolveMountingConfig } from '../engine/MountingStructureEngine';

// ─── Module & Inverter Databases ─────────────────────────────────────────────

export let MODULE_DATABASE: ModuleSpec[] = [
  // Residential (1-20 kW)
  { id: 'res400', brand: 'Generic', model: '400W Mono PERC', wattage: 400, lengthMm: 1722, widthMm: 1134, voc: 41.5, isc: 12.5, vmpp: 34.5, impp: 11.6, efficiency: 0.205, tempCoeffVoc: -0.0028, weightKg: 21.0, category: 'residential' },
  { id: 'res420', brand: 'Generic', model: '420W TOPCon', wattage: 420, lengthMm: 1722, widthMm: 1134, voc: 42.0, isc: 12.8, vmpp: 35.0, impp: 12.0, efficiency: 0.215, tempCoeffVoc: -0.0026, weightKg: 21.0, category: 'residential' },
  { id: 'res450', brand: 'Generic', model: '450W TOPCon', wattage: 450, lengthMm: 1722, widthMm: 1134, voc: 42.5, isc: 13.5, vmpp: 35.5, impp: 12.7, efficiency: 0.230, tempCoeffVoc: -0.0025, weightKg: 21.5, category: 'residential' },
  { id: 'res500', brand: 'Generic', model: '500W TOPCon', wattage: 500, lengthMm: 1908, widthMm: 1134, voc: 43.5, isc: 14.2, vmpp: 36.5, impp: 13.7, efficiency: 0.231, tempCoeffVoc: -0.0025, weightKg: 24.0, category: 'residential' },

  // Commercial (20kW-5MW)
  { id: 'com540', brand: 'Generic', model: '540W Mono PERC', wattage: 540, lengthMm: 2278, widthMm: 1134, voc: 49.9, isc: 13.7, vmpp: 42.0, impp: 12.9, efficiency: 0.209, tempCoeffVoc: -0.0028, weightKg: 27.5, category: 'commercial' },
  { id: 'com550', brand: 'Generic', model: '550W Mono PERC', wattage: 550, lengthMm: 2278, widthMm: 1134, voc: 50.1, isc: 13.9, vmpp: 42.2, impp: 13.0, efficiency: 0.213, tempCoeffVoc: -0.0028, weightKg: 27.5, category: 'commercial' },
  { id: 'com565', brand: 'Generic', model: '565W TOPCon', wattage: 565, lengthMm: 2278, widthMm: 1134, voc: 50.5, isc: 14.1, vmpp: 42.5, impp: 13.3, efficiency: 0.219, tempCoeffVoc: -0.0025, weightKg: 28.0, category: 'commercial' },
  { id: 'com575', brand: 'Generic', model: '575W TOPCon', wattage: 575, lengthMm: 2278, widthMm: 1134, voc: 51.0, isc: 14.3, vmpp: 42.8, impp: 13.4, efficiency: 0.223, tempCoeffVoc: -0.0025, weightKg: 28.0, category: 'commercial' },
  { id: 'com580', brand: 'Generic', model: '580W TOPCon', wattage: 580, lengthMm: 2278, widthMm: 1134, voc: 51.5, isc: 14.5, vmpp: 43.0, impp: 13.5, efficiency: 0.225, tempCoeffVoc: -0.0025, weightKg: 28.0, category: 'commercial' },
  { id: 'com590', brand: 'Generic', model: '590W TOPCon', wattage: 590, lengthMm: 2278, widthMm: 1134, voc: 52.0, isc: 14.7, vmpp: 43.5, impp: 13.6, efficiency: 0.228, tempCoeffVoc: -0.0025, weightKg: 28.0, category: 'commercial' },

  // Utility
  { id: 'uti600', brand: 'Generic', model: '600W TOPCon', wattage: 600, lengthMm: 2384, widthMm: 1134, voc: 52.5, isc: 15.0, vmpp: 44.0, impp: 13.6, efficiency: 0.222, tempCoeffVoc: -0.0025, weightKg: 31.0, category: 'utility' },
  { id: 'uti620', brand: 'Generic', model: '620W TOPCon', wattage: 620, lengthMm: 2384, widthMm: 1134, voc: 53.0, isc: 15.3, vmpp: 44.5, impp: 13.9, efficiency: 0.229, tempCoeffVoc: -0.0025, weightKg: 31.0, category: 'utility' },
  { id: 'uti650', brand: 'Generic', model: '650W Bifacial TOPCon', wattage: 650, lengthMm: 2384, widthMm: 1303, voc: 53.5, isc: 16.0, vmpp: 45.0, impp: 14.4, efficiency: 0.209, tempCoeffVoc: -0.0025, weightKg: 34.0, category: 'utility' },
  { id: 'uti700', brand: 'Generic', model: '700W Bifacial TOPCon', wattage: 700, lengthMm: 2384, widthMm: 1303, voc: 54.5, isc: 16.8, vmpp: 46.0, impp: 15.2, efficiency: 0.225, tempCoeffVoc: -0.0025, weightKg: 34.5, category: 'utility' },
];

export let INVERTER_DATABASE: InverterSpec[] = [
  // Residential
  { id: 'resi1', brand: 'Generic', model: '1kW String', capacityKw: 1, maxInputVoltage: 500, mpptCount: 1, minString: 3, maxString: 6, efficiency: 0.97, phase: 'Single', category: 'residential' },
  { id: 'resi2', brand: 'Generic', model: '2kW String', capacityKw: 2, maxInputVoltage: 500, mpptCount: 1, minString: 4, maxString: 8, efficiency: 0.97, phase: 'Single', category: 'residential' },
  { id: 'resi3', brand: 'Generic', model: '3kW String', capacityKw: 3, maxInputVoltage: 600, mpptCount: 2, minString: 5, maxString: 12, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi5', brand: 'Generic', model: '5kW String', capacityKw: 5, maxInputVoltage: 600, mpptCount: 2, minString: 6, maxString: 14, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi6', brand: 'Generic', model: '6kW String', capacityKw: 6, maxInputVoltage: 600, mpptCount: 2, minString: 6, maxString: 16, efficiency: 0.975, phase: 'Single', category: 'residential' },
  { id: 'resi8', brand: 'Generic', model: '8kW String', capacityKw: 8, maxInputVoltage: 1000, mpptCount: 2, minString: 7, maxString: 20, efficiency: 0.98, phase: 'Three', category: 'residential' },
  { id: 'resi10', brand: 'Generic', model: '10kW String', capacityKw: 10, maxInputVoltage: 1000, mpptCount: 2, minString: 8, maxString: 22, efficiency: 0.98, phase: 'Three', category: 'residential' },

  // Commercial
  { id: 'com20', brand: 'Generic', model: '20kW String', capacityKw: 20, maxInputVoltage: 1000, mpptCount: 3, minString: 8, maxString: 22, efficiency: 0.982, phase: 'Three', category: 'commercial' },
  { id: 'com30', brand: 'Generic', model: '30kW String', capacityKw: 30, maxInputVoltage: 1000, mpptCount: 4, minString: 8, maxString: 22, efficiency: 0.984, phase: 'Three', category: 'commercial' },
  { id: 'com50', brand: 'Generic', model: '50kW String', capacityKw: 50, maxInputVoltage: 1100, mpptCount: 5, minString: 10, maxString: 24, efficiency: 0.985, phase: 'Three', category: 'commercial' },
  { id: 'com80', brand: 'Generic', model: '80kW String', capacityKw: 80, maxInputVoltage: 1100, mpptCount: 6, minString: 10, maxString: 24, efficiency: 0.985, phase: 'Three', category: 'commercial' },
  { id: 'com100', brand: 'Generic', model: '100kW String', capacityKw: 100, maxInputVoltage: 1100, mpptCount: 9, minString: 12, maxString: 24, efficiency: 0.986, phase: 'Three', category: 'commercial' },
  { id: 'com110', brand: 'Generic', model: '110kW String', capacityKw: 110, maxInputVoltage: 1100, mpptCount: 9, minString: 12, maxString: 24, efficiency: 0.987, phase: 'Three', category: 'commercial' },
  { id: 'com125', brand: 'Generic', model: '125kW String', capacityKw: 125, maxInputVoltage: 1500, mpptCount: 10, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'commercial' },

  // Utility
  { id: 'uti250', brand: 'Generic', model: '250kW Central', capacityKw: 250, maxInputVoltage: 1500, mpptCount: 12, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti500', brand: 'Generic', model: '500kW Central', capacityKw: 500, maxInputVoltage: 1500, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti1000', brand: 'Generic', model: '1MW Central', capacityKw: 1000, maxInputVoltage: 1500, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti2500', brand: 'Generic', model: '2.5MW Central', capacityKw: 2500, maxInputVoltage: 1500, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
  { id: 'uti3125', brand: 'Generic', model: '3.125MW Central', capacityKw: 3125, maxInputVoltage: 1500, mpptCount: 1, minString: 15, maxString: 30, efficiency: 0.99, phase: 'Three', category: 'utility' },
];

export async function fetchSolarDatabases() {
  try {
    const authHeader = { 'Authorization': `Bearer ${localStorage.getItem('token') || ''}` };
    const pRes = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:4000/api') + '/solar-engine/panels', { headers: authHeader });
    const iRes = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:4000/api') + '/solar-engine/inverters', { headers: authHeader });
    if (pRes.ok) { const d = await pRes.json(); if (d.success && d.data?.length) MODULE_DATABASE = d.data; }
    if (iRes.ok) { const d = await iRes.json(); if (d.success && d.data?.length) INVERTER_DATABASE = d.data; }
  } catch (e) {
    console.warn('Using local PV databases (backend fetch failed)', e);
  }
}

// ─── Store State Interface ───────────────────────────────────────────────────

interface DesignStoreState {
  projectId: string | null;
  projectName: string;
  projectConfig: { type: 'residential' | 'commercial' | 'utility'; defaultModuleId: string; defaultInverterId: string; } | null;
  // Design data
  roofs: DesignRoof[];
  obstructions: DesignObstruction[];
  subArrays: DesignSubArray[];
  inverters: DesignInverter[];
  dimensions: DesignDimension[];
  textBlocks: DesignTextBlock[];
  solarAccess: SolarAccessResult;
  elevationMarkers: DesignElevationMarker[];
  bomResults: Record<string, BOMItem[]>;

  // UI state
  activeTool: ToolType;
  viewMode: ViewMode;
  selectedIds: string[];
  selectedType: string | null;
  drawingVertices: Point2D[];
  isDrawing: boolean;
  pxPerMeter: number;
  canvasOffset: Point2D;
  canvasScale: number;
  latitude: number;
  lat?: number;
  lng?: number;
  setSelectedIds?: (ids: string[]) => void;
  setSelectedType?: (type: string | null) => void;

  // Layers
  layers: LayerVisibility;

  // Clipboard
  clipboard: ClipboardItem[];
  lastPasteOffset: Point2D | null;
  pasteMode: 'none' | 'mirror' | 'repeat';

  // Undo/Redo
  history: DesignData[];
  historyIndex: number;

  // Auto-save
  isDirty: boolean;
  lastSaved: string | null;
  isSaving: boolean;
  saveError: string | null;
  draftId?: string;

  // Solar access
  solarAccessRun: boolean;
  showIrradianceMap: boolean;

  // Location data
  locationData: { address: string; lat: number; lng: number; elevation: number; imageUrl: string } | null;
  projectOrigin: { lat: number; lng: number; alt: number } | null;

  // Sun path simulation
  sunSimulation: {
    enabled: boolean;
    day: number;
    month: number;
    hour: number;
    minute: number;
    isPlaying: boolean;
    playMode: 'hour' | 'month';
    sunAzimuth: number;
    sunElevation: number;
    shadowPolygons: any[];
  };

  // Irradiance map
  irradianceMap: {
    enabled: boolean;
    fluxData: Float32Array | null;
    minFlux: number;
    maxFlux: number;
    moduleFluxMap: Map<string, number>;
    legendMin: number;
    legendMax: number;
  };

  // Roof heatmaps (ShadingEngine results)
  roofHeatmaps: Record<string, any>;
  setRoofHeatmaps: (data: Record<string, any>) => void;
  
  // Diagnostic Mode
  diagnosticPoint: { x: number; y: number; z: number; roofId: string } | null;
  setDiagnosticPoint: (pt: { x: number; y: number; z: number; roofId: string } | null) => void;

  // Energy results
  energyResults: {
    calculated: boolean;
    lastCalculatedAt: Date | null;
    annualGenerationMWh: number;
    specGenKwhPerKwp: number;
    performanceRatio: number;
    energyOffsetPct: number;
    systemKWp: number;
    monthlyBreakdown: number[];
  };

  // Canvas UI
  canvasUI: {
    mapSource: 'satellite' | 'hybrid' | 'roadmap' | 'osm';
    threeDSource: 'google-solar-3d' | 'flat-2d';
    dualMapEnabled: boolean;
    cursorX: number;
    cursorY: number;
    cursorZ: number;
    compassBearing: number;
  };

  // Actions
  setActiveTool: (tool: ToolType) => void;
  setViewMode: (mode: ViewMode) => void;
  selectObjects: (ids: string[], type: string | null) => void;
  clearSelection: () => void;

  // Drawing
  addDrawingVertex: (point: Point2D) => void;
  clearDrawing: () => void;
  setIsDrawing: (v: boolean) => void;

  // Canvas
  setCanvasScale: (s: number) => void;
  setCanvasOffset: (o: Point2D) => void;
  setPxPerMeter: (v: number) => void;

  // Roofs
  addRoof: (roof: DesignRoof) => void;
  updateRoof: (id: string, updates: Partial<DesignRoof>) => void;
  deleteRoof: (id: string) => void;

  // Obstructions
  addObstruction: (obs: DesignObstruction) => void;
  updateObstruction: (id: string, updates: Partial<DesignObstruction>) => void;
  deleteObstruction: (id: string) => void;

  // Sub-arrays
  addSubArray: (sa: DesignSubArray) => void;
  updateSubArray: (id: string, updates: Partial<DesignSubArray>) => void;
  deleteSubArray: (id: string) => void;
  setSubArrayMounting: (id: string, config: Partial<MountingConfig>) => void;
  updateBOM: (subArrayId: string) => void;

  // Modules
  addModuleToSubArray: (subArrayId: string, mod: DesignModule) => void;
  deleteModule: (subArrayId: string, moduleId: string) => void;
  deleteModules: (moduleIds: string[]) => void;

  // Inverters
  addInverter: (inv: DesignInverter) => void;
  updateInverter: (id: string, updates: Partial<DesignInverter>) => void;
  deleteInverter: (id: string) => void;
  addStringToInverter: (inverterId: string, str: DesignString) => void;
  autoStringModules: () => void;

  // Dimensions
  addDimension: (dim: DesignDimension) => void;
  deleteDimension: (id: string) => void;

  // Text blocks
  addTextBlock: (tb: DesignTextBlock) => void;
  updateTextBlock: (id: string, updates: Partial<DesignTextBlock>) => void;
  deleteTextBlock: (id: string) => void;

  // Layers
  setLayerVisibility: (layer: keyof LayerVisibility, visible: boolean) => void;

  // Solar access
  setSolarAccess: (result: SolarAccessResult) => void;
  setSolarAccessRun: (v: boolean) => void;
  setShowIrradianceMap: (v: boolean) => void;

  // Location
  setLocationData: (data: { address: string; lat: number; lng: number; elevation: number; imageUrl: string } | null) => void;
  setProjectOrigin: (origin: { lat: number; lng: number; alt: number } | null) => void;
  setProjectConfig: (config: DesignStoreState['projectConfig']) => void;

  // Sun simulation
  setSunSimulation: (updates: Partial<DesignStoreState['sunSimulation']>) => void;
  toggleSunSimulation: () => void;
  updateSunPosition: () => void;

  // Irradiance map
  setIrradianceMap: (updates: Partial<DesignStoreState['irradianceMap']>) => void;
  toggleIrradianceMap: () => void;

  // Energy results
  setEnergyResults: (results: Partial<DesignStoreState['energyResults']>) => void;

  // Canvas UI
  setCanvasUI: (updates: Partial<DesignStoreState['canvasUI']>) => void;
  updateCursorPosition: (x: number, y: number, z: number) => void;

  // Selection & delete
  deleteSelected: () => void;

  // Clipboard
  copySelected: () => void;
  paste: () => void;
  setPasteMode: (mode: 'none' | 'mirror' | 'repeat') => void;

  // Undo/Redo
  undo: () => void;
  redo: () => void;
  pushHistory: () => void;

  // Save/Load
  saveDesign: () => Promise<void>;
  loadDesign: (designId: string, signal?: AbortSignal) => Promise<boolean>;
  duplicateElement?: () => void;
  exportJSON: () => string;
  exportPVsystLayout: () => string;
  importJSON: (json: string) => void;
}

// ─── Helper to snapshot design data ──────────────────────────────────────────

function getDesignData(state: DesignStoreState): DesignData {
  return {
    roofs: state.roofs,
    obstructions: state.obstructions,
    subArrays: state.subArrays,
    inverters: state.inverters,
    dimensions: state.dimensions,
    textBlocks: state.textBlocks,
    solarAccess: state.solarAccess,
    elevationMarkers: state.elevationMarkers,
  };
}

type SavedDesignData = DesignData & {
  projectConfig?: DesignStoreState['projectConfig'];
  site?: { address: string; elevation: number } | null;
};

type ProjectResponse = {
  success: boolean;
  data: { project: { id: string; name: string; lat: number; lng: number; designData: SavedDesignData } };
};

let persistenceVersion = 0;
let activeSave: AbortController | undefined;

// ─── Create Store ────────────────────────────────────────────────────────────

export const useDesignStore = create<DesignStoreState>()((set, get) => ({
  projectId: null,
  projectName: '',
  projectConfig: null,

  // Initial Data
  roofs: [],
  obstructions: [],
  subArrays: [],
  inverters: [],
  dimensions: [],
  textBlocks: [],
  solarAccess: {},
  elevationMarkers: [],
  bomResults: {},

  // UI state
  activeTool: 'select',
  viewMode: '2d',
  selectedIds: [],
  selectedType: null,
  drawingVertices: [],
  isDrawing: false,
  pxPerMeter: 20, // default: 20px = 1m
  canvasOffset: { x: 0, y: 0 },
  canvasScale: 1,
  latitude: 28.6, // Delhi default

  // Layers
  layers: {
    arc: true,
    stringing: true,
    hCenter: false,
    setbackLines: true,
    obstructionLabels: true,
  },

  // Clipboard
  clipboard: [],
  lastPasteOffset: null,
  pasteMode: 'none',

  // Undo/Redo
  history: [],
  historyIndex: -1,

  // Auto-save
  isDirty: false,
  lastSaved: null,
  isSaving: false,
  saveError: null,
  draftId: undefined,

  // Solar access
  solarAccessRun: false,
  showIrradianceMap: false,

  // Location data
  locationData: null,
  projectOrigin: null,

  // Sun path simulation
  sunSimulation: {
    enabled: false,
    day: new Date().getDate(),
    month: new Date().getMonth() + 1,
    hour: 12,
    minute: 0,
    isPlaying: false,
    playMode: 'hour',
    sunAzimuth: 180,
    sunElevation: 45,
    shadowPolygons: [],
  },

  // Irradiance map
  irradianceMap: {
    enabled: false,
    fluxData: null,
    minFlux: 0,
    maxFlux: 0,
    moduleFluxMap: new Map(),
    legendMin: 0.7,
    legendMax: 1.0,
  },

  // Roof heatmaps
  roofHeatmaps: {},
  setRoofHeatmaps: (data) => set({ roofHeatmaps: data }),

  // Diagnostic mode
  diagnosticPoint: null,
  setDiagnosticPoint: (pt) => set({ diagnosticPoint: pt }),

  // Energy results
  energyResults: {
    calculated: false,
    lastCalculatedAt: null,
    annualGenerationMWh: 0,
    specGenKwhPerKwp: 0,
    performanceRatio: 0,
    energyOffsetPct: 0,
    systemKWp: 0,
    monthlyBreakdown: Array(12).fill(0),
  },

  // Canvas UI
  canvasUI: {
    mapSource: 'satellite',
    threeDSource: 'flat-2d',
    dualMapEnabled: false,
    cursorX: 0,
    cursorY: 0,
    cursorZ: 0,
    compassBearing: 0,
  },

  // ─── Tool & View ─────────────────────────────────────────────────────────

  setActiveTool: (tool) => set({ activeTool: tool, drawingVertices: [], isDrawing: false }),
  setViewMode: (mode) => set({ viewMode: mode }),

  selectObjects: (ids, type) => set({ selectedIds: ids, selectedType: type }),
  clearSelection: () => set({ selectedIds: [], selectedType: null }),

  // ─── Drawing ─────────────────────────────────────────────────────────────

  addDrawingVertex: (point) => set(s => ({ drawingVertices: [...s.drawingVertices, point] })),
  clearDrawing: () => set({ drawingVertices: [], isDrawing: false }),
  setIsDrawing: (v) => set({ isDrawing: v }),

  // ─── Canvas ──────────────────────────────────────────────────────────────

  setCanvasScale: (s) => set({ canvasScale: s }),
  setCanvasOffset: (o) => set({ canvasOffset: o }),
  setPxPerMeter: (v) => set({ pxPerMeter: v }),

  // ─── Roofs ───────────────────────────────────────────────────────────────

  addRoof: (roof) => {
    get().pushHistory();
    set(s => ({ roofs: [...s.roofs, roof], isDirty: true }));
  },
  updateRoof: (id, updates) => {
    get().pushHistory();
    set(s => ({
      roofs: s.roofs.map(r => r.id === id ? { ...r, ...updates } : r),
      isDirty: true,
    }));
  },
  deleteRoof: (id) => {
    get().pushHistory();
    set(s => ({
      roofs: s.roofs.filter(r => r.id !== id),
      obstructions: s.obstructions.filter(o => o.roofId !== id),
      subArrays: s.subArrays.filter(sa => sa.roofId !== id),
      isDirty: true,
    }));
  },

  // ─── Obstructions ────────────────────────────────────────────────────────

  addObstruction: (obs) => {
    get().pushHistory();
    set(s => ({ obstructions: [...s.obstructions, obs], isDirty: true }));
  },
  updateObstruction: (id, updates) => {
    get().pushHistory();
    set(s => ({
      obstructions: s.obstructions.map(o => o.id === id ? { ...o, ...updates } : o),
      isDirty: true,
    }));
  },
  deleteObstruction: (id) => {
    get().pushHistory();
    set(s => ({
      obstructions: s.obstructions.filter(o => o.id !== id),
      isDirty: true,
    }));
  },

  // ─── Sub-arrays ──────────────────────────────────────────────────────────

  addSubArray: (sa) => {
    get().pushHistory();
    set(s => ({ subArrays: [...s.subArrays, sa], isDirty: true }));
    get().updateBOM(sa.id);
  },
  updateSubArray: (id, updates) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa => sa.id === id ? { ...sa, ...updates } : sa),
      isDirty: true,
    }));
    get().updateBOM(id);
  },
  deleteSubArray: (id) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.filter(sa => sa.id !== id),
      bomResults: Object.fromEntries(Object.entries(s.bomResults).filter(([subArrayId]) => subArrayId !== id)),
      isDirty: true,
    }));
  },
  setSubArrayMounting: (id, config) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa => sa.id === id
        ? { ...sa, mountingConfig: { ...resolveMountingConfig(sa), ...config } }
        : sa),
      isDirty: true,
    }));
    get().updateBOM(id);
  },
  updateBOM: (subArrayId) => {
    const s = get();
    const subArray = s.subArrays.find(sa => sa.id === subArrayId);
    if (!subArray) return;
    const moduleSpec = MODULE_DATABASE.find(m => m.id === subArray.moduleSpecId);
    if (!moduleSpec) return;
    const roof = s.roofs.find(r => r.id === subArray.roofId);
    const baseElevationM = roof ? (roof.baseHeight || 0) + (roof.height || 3) + 0.2 : 0;
    const assembly = generateStructure({ subArray, moduleSpec, pxPerMeter: s.pxPerMeter, baseElevationM });
    set(prev => ({
      bomResults: { ...prev.bomResults, [subArrayId]: assembly.bom },
    }));
  },

  // ─── Modules ─────────────────────────────────────────────────────────────

  addModuleToSubArray: (subArrayId, mod) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa =>
        sa.id === subArrayId
          ? { ...sa, modules: [...sa.modules, mod] }
          : sa
      ),
      isDirty: true,
    }));
    get().updateBOM(subArrayId);
  },
  deleteModule: (subArrayId, moduleId) => {
    get().pushHistory();
    set(s => ({
      subArrays: s.subArrays.map(sa =>
        sa.id === subArrayId
          ? { ...sa, modules: sa.modules.filter(m => m.id !== moduleId) }
          : sa
      ),
      isDirty: true,
    }));
    get().updateBOM(subArrayId);
  },
  deleteModules: (moduleIds) => {
    get().pushHistory();
    const idSet = new Set(moduleIds);
    set(s => ({
      subArrays: s.subArrays.map(sa => ({
        ...sa,
        modules: sa.modules.filter(m => !idSet.has(m.id)),
      })).filter(sa => sa.modules.length > 0),
      isDirty: true,
    }));
  },

  // ─── Inverters ───────────────────────────────────────────────────────────

  addInverter: (inv) => {
    get().pushHistory();
    set(s => ({ inverters: [...s.inverters, inv], isDirty: true }));
  },
  updateInverter: (id, updates) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.map(i => i.id === id ? { ...i, ...updates } : i),
      isDirty: true,
    }));
  },
  deleteInverter: (id) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.filter(i => i.id !== id),
      isDirty: true,
    }));
  },
  addStringToInverter: (inverterId, str) => {
    get().pushHistory();
    set(s => ({
      inverters: s.inverters.map(i =>
        i.id === inverterId
          ? { ...i, strings: [...i.strings, str] }
          : i
      ),
      isDirty: true,
    }));
  },
  autoStringModules: () => {
    get().pushHistory();
    const { inverters, subArrays } = get();
    if (subArrays.length === 0) {
      message.warning("Please place some solar modules first.");
      return;
    }
    const newInverters = inverters.map(inv => ({ ...inv, strings: [] as DesignString[] }));
    let inverterIndex = 0;

    const allModules: {id: string, spec: ModuleSpec}[] = [];
    subArrays.forEach(sa => {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (spec) sa.modules.forEach(m => allModules.push({id: m.id, spec}));
    });

    let moduleIndex = 0;

    let needsMoreInverters = false;
    do {
      needsMoreInverters = false;
      while (moduleIndex < allModules.length && inverterIndex < newInverters.length) {
        let currentInverter = newInverters[inverterIndex];
        let invSpec = INVERTER_DATABASE.find(s => s.id === currentInverter.inverterSpecId);
        
        if (!invSpec) {
          inverterIndex++;
          continue;
        }

        let dcCapacityW = invSpec.capacityKw * 1000 * 1.5; 
        let currentInverterW = 0;
        
        const maxStr = invSpec.maxString;
        const minStr = invSpec.minString;

        let currentMppt = 0;
        let stringAddedToInverter = true;

        while (moduleIndex < allModules.length && currentInverterW < dcCapacityW && stringAddedToInverter) {
          stringAddedToInverter = false;

          const remainingModules = allModules.length - moduleIndex;
          let stringSize = 0;
          let stringW = 0;
          let winterVocTotal = 0;
          
          for (let i = 0; i < remainingModules; i++) {
              const spec = allModules[moduleIndex + i].spec;
              
              // Voc(T) = Voc(STC) * (1 + tempCoeff * (T - 25)) 
              // Delhi winter worst case: -5C
              const vocWinter = spec.voc * (1 + spec.tempCoeffVoc * (-5 - 25));

              if (winterVocTotal + vocWinter > invSpec.maxInputVoltage) break;
              if (stringSize >= maxStr) break;
              if (stringW + spec.wattage > (dcCapacityW - currentInverterW) && stringSize >= minStr) break;

              winterVocTotal += vocWinter;
              stringSize++;
              stringW += spec.wattage;
          }

          if (stringSize >= minStr || (remainingModules > 0 && remainingModules < minStr && inverterIndex === newInverters.length - 1)) {
            // Fallback for remaining tiny clusters at the very end
            if (stringSize === 0) { stringSize = remainingModules; }

            const stringModuleIds = [];
            for (let i = 0; i < stringSize; i++) {
              stringModuleIds.push(allModules[moduleIndex].id);
              moduleIndex++;
            }

            currentInverter.strings.push({
              id: uid(),
              inverterPlacementId: currentInverter.id,
              mpptIndex: currentMppt,
              moduleIds: stringModuleIds,
              wireSize: 4 // default 4 sqmm
            });

            currentInverterW += stringW;
            currentMppt = (currentMppt + 1) % invSpec.mpptCount;
            stringAddedToInverter = true;
          } else if (stringSize > 0 && stringSize < minStr) {
             // Not enough to make a valid string, and not the last inverter
             break;
          }
        }

        inverterIndex++;
      }

      if (moduleIndex < allModules.length) {
         const remainingModulesCount = allModules.length - moduleIndex;
         const remainingW = allModules.slice(moduleIndex).reduce((sum, m) => sum + m.spec.wattage, 0);
         const requiredKw = (remainingW / 1000).toFixed(1);
         
         const lastInv = newInverters.length > 0 ? newInverters[newInverters.length - 1] : null;
         const templateSpecId = lastInv ? lastInv.inverterSpecId : (get().projectConfig?.defaultInverterId || INVERTER_DATABASE[0].id);
         const templateSpec = INVERTER_DATABASE.find(s => s.id === templateSpecId);

           if (templateSpec) {
             const dcCapacityKw = templateSpec.capacityKw * 1.5;
             const invertersNeeded = Math.ceil(parseFloat(requiredKw) / dcCapacityKw);
             
             message.info(`Automatically added ${invertersNeeded} x ${templateSpec.brand} ${templateSpec.capacityKw}kW inverter(s) to handle the remaining ${requiredKw} kW load.`);
             
             const baseLastInvX = lastInv?.x || ((allModules[0] as any)?.x || 0);
             const baseLastInvY = lastInv?.y || (((allModules[0] as any)?.y || 0) + 40);
             const startX = lastInv ? baseLastInvX + 25 : baseLastInvX;
             const startY = baseLastInvY;
             const MAX_COLS = 8;
             
             for (let i = 0; i < invertersNeeded; i++) {
               const col = i % MAX_COLS;
               const row = Math.floor(i / MAX_COLS);
               newInverters.push({
                 id: uid(),
                 inverterSpecId: templateSpecId,
                 x: startX + col * 20,
                 y: startY + row * 20,
                 quantity: 1,
                 strings: []
               });
             }
           needsMoreInverters = true;
         } else {
           message.warning(`Not enough inverter capacity: ${remainingModulesCount} modules (${requiredKw} kW) could not be stringed. Please place more inverters.`);
         }
      }
    } while (needsMoreInverters);

    set({ inverters: newInverters, isDirty: true });
  },

  // ─── Dimensions ──────────────────────────────────────────────────────────

  addDimension: (dim) => {
    get().pushHistory();
    set(s => ({ dimensions: [...s.dimensions, dim], isDirty: true }));
  },
  deleteDimension: (id) => {
    get().pushHistory();
    set(s => ({
      dimensions: s.dimensions.filter(d => d.id !== id),
      isDirty: true,
    }));
  },

  // ─── Text blocks ─────────────────────────────────────────────────────────

  addTextBlock: (tb) => {
    get().pushHistory();
    set(s => ({ textBlocks: [...s.textBlocks, tb], isDirty: true }));
  },
  updateTextBlock: (id, updates) => {
    get().pushHistory();
    set(s => ({
      textBlocks: s.textBlocks.map(tb => tb.id === id ? { ...tb, ...updates } : tb),
      isDirty: true,
    }));
  },
  deleteTextBlock: (id) => {
    get().pushHistory();
    set(s => ({
      textBlocks: s.textBlocks.filter(tb => tb.id !== id),
      isDirty: true,
    }));
  },

  // ─── Layers ──────────────────────────────────────────────────────────────

  setLayerVisibility: (layer, visible) => set(s => ({
    layers: { ...s.layers, [layer]: visible },
  })),

  // ─── Solar access ────────────────────────────────────────────────────────

  setSolarAccess: (result) => set({ solarAccess: result }),
  setSolarAccessRun: (v) => set({ solarAccessRun: v }),
  setShowIrradianceMap: (v) => set(s => ({
    showIrradianceMap: v,
    irradianceMap: { ...s.irradianceMap, enabled: v },
  })),

  // ─── Location ────────────────────────────────────────────────────────────

  setLocationData: (data) => {
    set(s => ({
      locationData: data,
      projectOrigin: data ? { lat: data.lat, lng: data.lng, alt: data.elevation } : null,
      isDirty: s.isDirty || !!s.projectId,
      saveError: null,
    }));
    get().pushHistory();
  },
  setProjectOrigin: (origin) => {
    set({ projectOrigin: origin });
    get().pushHistory();
  },
  setProjectConfig: (config) => {
    set(s => ({ projectConfig: config, isDirty: s.isDirty || !!s.projectId }));
  },

  // ─── Sun simulation ──────────────────────────────────────────────────────

  setSunSimulation: (updates) => set(s => ({
    sunSimulation: { ...s.sunSimulation, ...updates },
  })),

  toggleSunSimulation: () => set(s => ({
    sunSimulation: { ...s.sunSimulation, enabled: !s.sunSimulation.enabled },
  })),

  updateSunPosition: () => {
    const s = get();
    if (!s.locationData) return;

    // Import will be done in component
    // This is a placeholder - actual calculation happens in component
    set(s => ({
      sunSimulation: {
        ...s.sunSimulation,
        // sunAzimuth and sunElevation will be updated by component
      },
    }));
  },

  // ─── Irradiance map ──────────────────────────────────────────────────────

  setIrradianceMap: (updates) => set(s => {
    const irradianceMap = { ...s.irradianceMap, ...updates };
    return {
      irradianceMap,
      showIrradianceMap: updates.enabled ?? s.showIrradianceMap,
    };
  }),

  toggleIrradianceMap: () => set(s => ({
    showIrradianceMap: !s.irradianceMap.enabled,
    irradianceMap: { ...s.irradianceMap, enabled: !s.irradianceMap.enabled },
  })),

  // ─── Energy results ──────────────────────────────────────────────────────

  setEnergyResults: (results) => set(s => ({
    energyResults: { ...s.energyResults, ...results },
  })),

  // ─── Canvas UI ───────────────────────────────────────────────────────────

  setCanvasUI: (updates) => set(s => ({
    canvasUI: { ...s.canvasUI, ...updates },
  })),

  updateCursorPosition: (x, y, z) => set(s => ({
    canvasUI: { ...s.canvasUI, cursorX: x, cursorY: y, cursorZ: z },
  })),

  // ─── Delete selected ──────────────────────────────────────────────────────

  deleteSelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    get().pushHistory();

    const idSet = new Set(s.selectedIds);

    set(prev => ({
      roofs: prev.roofs.filter(r => !idSet.has(r.id)),
      obstructions: prev.obstructions.filter(o => !idSet.has(o.id)),
      subArrays: prev.subArrays.map(sa => ({
        ...sa,
        modules: sa.modules.filter(m => !idSet.has(m.id)),
      })).filter(sa => sa.modules.length > 0 || !idSet.has(sa.id)),
      inverters: prev.inverters.filter(i => !idSet.has(i.id)),
      dimensions: prev.dimensions.filter(d => !idSet.has(d.id)),
      textBlocks: prev.textBlocks.filter(tb => !idSet.has(tb.id)),
      selectedIds: [],
      selectedType: null,
      isDirty: true,
    }));
  },

  // ─── Clipboard ───────────────────────────────────────────────────────────

  copySelected: () => {
    const s = get();
    if (s.selectedIds.length === 0) return;
    const items: ClipboardItem[] = [];

    for (const id of s.selectedIds) {
      // Check modules first
      for (const sa of s.subArrays) {
        const mod = sa.modules.find(m => m.id === id);
        if (mod) {
          items.push({ type: 'module', data: { ...mod, subArrayId: sa.id }, originalPosition: { x: mod.x, y: mod.y } });
        }
      }
      // Obstructions
      const obs = s.obstructions.find(o => o.id === id);
      if (obs) {
        items.push({ type: 'obstruction', data: { ...obs }, originalPosition: obs.center || (obs.vertices[0] ?? { x: 0, y: 0 }) });
      }
      // Text blocks
      const tb = s.textBlocks.find(t => t.id === id);
      if (tb) {
        items.push({ type: 'textBlock', data: { ...tb }, originalPosition: { x: tb.x, y: tb.y } });
      }
    }

    set({ clipboard: items });
  },

  paste: () => {
    const s = get();
    if (s.clipboard.length === 0) return;
    get().pushHistory();

    const offset = 20;
    for (const item of s.clipboard) {
      if (item.type === 'module') {
        const newMod: DesignModule = {
          ...item.data,
          id: uid(),
          x: item.data.x + offset,
          y: item.data.y + offset,
        };
        const sa = s.subArrays.find(sa => sa.id === item.data.subArrayId);
        if (sa) {
          get().addModuleToSubArray(sa.id, newMod);
        }
      }
      if (item.type === 'textBlock') {
        get().addTextBlock({
          ...item.data,
          id: uid(),
          x: item.data.x + offset,
          y: item.data.y + offset,
        });
      }
      if (item.type === 'obstruction') {
        get().addObstruction({
          ...item.data,
          id: uid(),
          vertices: item.data.vertices.map((v: Point2D) => ({ x: v.x + offset, y: v.y + offset })),
          center: item.data.center ? { x: item.data.center.x + offset, y: item.data.center.y + offset } : undefined,
        });
      }
    }

    set({ lastPasteOffset: { x: offset, y: offset }, isDirty: true });
  },

  setPasteMode: (mode) => set({ pasteMode: mode }),

  // ─── Undo / Redo ─────────────────────────────────────────────────────────

  pushHistory: () => {
    const s = get();
    const snapshot = JSON.parse(JSON.stringify(getDesignData(s)));
    const newHistory = s.history.slice(0, s.historyIndex + 1);
    newHistory.push(snapshot);
    if (newHistory.length > 50) newHistory.shift();
    set({ history: newHistory, historyIndex: newHistory.length - 1 });
  },

  undo: () => {
    const s = get();
    if (s.historyIndex < 0) return;
    const snapshot = s.history[s.historyIndex];
    set({
      ...snapshot,
      historyIndex: s.historyIndex - 1,
      isDirty: true,
    });
  },

  redo: () => {
    const s = get();
    if (s.historyIndex >= s.history.length - 1) return;
    const snapshot = s.history[s.historyIndex + 1];
    set({
      ...snapshot,
      historyIndex: s.historyIndex + 1,
      isDirty: true,
    });
  },

  // ─── Save / Load ─────────────────────────────────────────────────────────

  saveDesign: async () => {
    const s = get();
    if (s.isSaving) return;
    const ownerId = useAuthStore.getState().user?.id;
    const lat = s.locationData?.lat ?? s.lat;
    const lng = s.locationData?.lng ?? s.lng;
    if (lat === undefined || lng === undefined) {
      set({ saveError: 'Select a site location before saving.' });
      return;
    }

    const version = persistenceVersion;
    const stillCurrent = () => version === persistenceVersion && ownerId === useAuthStore.getState().user?.id;
    const draftId = s.projectId ? undefined : s.draftId ?? crypto.randomUUID();
    const designData: SavedDesignData = {
      ...getDesignData(s),
      projectConfig: s.projectConfig,
      site: s.locationData && { address: s.locationData.address, elevation: s.locationData.elevation },
    };
    const controller = new AbortController();
    activeSave = controller;
    set({ isSaving: true, saveError: null, draftId });
    try {
      const { data } = await api.post<ProjectResponse>('/solar-projects', {
        id: s.projectId, draftId, name: s.projectName, lat, lng, designData,
      }, { signal: controller.signal });
      if (!data.success) throw new Error('Save rejected');
      if (!stillCurrent()) return;

      const project = data.data.project;
      const current = get();
      // Keep any edits made while the server was saving the previous snapshot.
      const currentDesign = getDesignData(current);
      const changed = (Object.keys(currentDesign) as (keyof DesignData)[]).some(key => currentDesign[key] !== designData[key])
        || current.projectConfig !== s.projectConfig || current.locationData !== s.locationData;
      set({ projectId: project.id, projectName: project.name, draftId: undefined, isDirty: changed, lastSaved: new Date().toISOString() });
    } catch {
      if (stillCurrent()) set({ saveError: 'The design could not be saved. Check your connection or sign in again, then retry.' });
    } finally {
      if (activeSave === controller) activeSave = undefined;
      if (version === persistenceVersion) set({ isSaving: false });
    }
  },

  loadDesign: async (designId, signal) => {
    const ownerId = useAuthStore.getState().user?.id;
    try {
      const { data } = await api.get<ProjectResponse>('/solar-projects/' + encodeURIComponent(designId), { signal });
      if (!data.success || signal?.aborted || ownerId !== useAuthStore.getState().user?.id) return false;

      const project = data.data.project;
      const design = project.designData;
      const elevation = design.site?.elevation ?? 0;
      const address = design.site?.address ?? '';
      persistenceVersion++;
      set({
        ...getDesignData({ ...useDesignStore.getInitialState(), ...design }),
        projectId: project.id,
        projectName: project.name,
        projectConfig: design.projectConfig ?? null,
        lat: project.lat,
        lng: project.lng,
        locationData: { address, lat: project.lat, lng: project.lng, elevation, imageUrl: '' },
        projectOrigin: { lat: project.lat, lng: project.lng, alt: elevation },
        isDirty: false,
        lastSaved: null,
        isSaving: false,
        saveError: null,
        draftId: undefined,
        selectedIds: [],
        selectedType: null,
        drawingVertices: [],
        isDrawing: false,
        history: [],
        historyIndex: -1,
      });
      return true;
    } catch {
      return false;
    }
  },


  exportJSON: () => {
    const s = get();
    return JSON.stringify(getDesignData(s), null, 2);
  },

  exportPVsystLayout: () => {
    const s = get();
    const rows = ['Module ID,X(m),Y(m),Z(m),Azimuth,Tilt,String ID,Inverter ID'];
    s.subArrays.forEach(sa => {
       const tilt = sa.tilt || 15;
       const azimuth = sa.azimuth || 180;
       sa.modules.forEach(mod => {
          let strId = '';
          let invId = '';
          s.inverters.forEach(inv => {
             inv.strings.forEach((str, strIdx) => {
                if (str.moduleIds.includes(mod.id)) {
                   strId = str.id || `String_${strIdx}`;
                   invId = inv.id;
                }
             });
          });
          const xM = mod.x / s.pxPerMeter;
          const yM = mod.y / s.pxPerMeter;
          // Interpolate terrain elevation if exists, otherwise 0
          let zM = 0;
          if (s.elevationMarkers.length > 0) {
              // Basic inverse distance weighting
              let num = 0;
              let den = 0;
              s.elevationMarkers.forEach(em => {
                  const dx = (mod.x - em.x) / s.pxPerMeter;
                  const dy = (mod.y - em.y) / s.pxPerMeter;
                  const dist = Math.sqrt(dx*dx + dy*dy);
                  if (dist < 0.1) { zM = em.elevationM ?? em.elevation ?? 0; return; }
                  const w = 1 / (dist * dist);
                  num += (em.elevationM ?? em.elevation ?? 0) * w;
                  den += w;
              });
              if (den > 0 && zM === 0) zM = num / den;
          }
          rows.push(`${mod.id},${xM.toFixed(3)},${yM.toFixed(3)},${zM.toFixed(3)},${azimuth},${tilt},${strId},${invId}`);
       });
    });
    return rows.join('\\n');
  },

  importJSON: (json) => {
    try {
      const data: DesignData = JSON.parse(json);
      get().pushHistory();
      set({ ...data, isDirty: true });
    } catch (e) {
      console.error('Failed to import JSON', e);
    }
  },
}));

// Keep a draft across navigation for the same user, but never expose it to another session.
let studioOwnerId = useAuthStore.getState().user?.id;
useAuthStore.subscribe(({ user }) => {
  if (user?.id !== studioOwnerId) activeSave?.abort();
  if (!user || user.id === studioOwnerId) return;
  if (studioOwnerId) {
    persistenceVersion++;
    useDesignStore.setState(useDesignStore.getInitialState());
  }
  studioOwnerId = user.id;
});
