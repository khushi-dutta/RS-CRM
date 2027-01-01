// =============================================================================
// Right Panel — Context-Sensitive Properties
// =============================================================================

import { useState, useMemo, useEffect } from 'react';
import {
  useDesignStore,
  MODULE_DATABASE,
  INVERTER_DATABASE,
  matchesProjectType,
  getEffectiveInverters,
  getInverterUnitCount,
  getTotalInverterCapacityKw,
} from '../store/designStore';
import { useIsMobile } from '../hooks/useIsMobile';
import type {
  BOMItem,
  DesignRoof,
  DesignObstruction,
  DesignSubArray,
  DesignInverter,
  DesignModule,
  FoundationType,
  MountingConfig,
  MountingStructureType,
  TreeModelType,
  Point2D,
  SoilProfile,
  SoilType,
} from '../store/types';
import { DEFAULT_MOUNTING_CONFIGS } from '../store/types';
import { uid, polygonArea, shadowFreeRowSpacing, obstructionToPolygon, insetPolygon, insetPolygonPerEdge } from '../utils/geometry';
import { runPlacement, autoRowSpacingPx, autoTableGapPx } from '../engine/PlacementEngine';
import { aggregateSystemYield, energyOptionsToYield } from '../engine/SystemYield';
import { computeSiteHorizonProfile } from '../engine/HorizonProfileEngine';
import { calculateWireSize } from '../engine/WireSizeCalc';
import { calculateStringWireLength3D } from '../engine/WireRoutingEngine';
import { generateStructure, resolveMountingConfig } from '../engine/MountingStructureEngine';
import { DEFAULT_COMPONENT_CONFIG, C_CHANNEL_PRESETS, HAT_CHANNEL_PRESETS, SHS_PRESETS, CHS_PRESETS, L_ANGLE_PRESETS } from '../engine/StandardPresets';
import { generateUnifiedProjectBOM } from '../engine/UnifiedBOMEngine';
import { exportLayoutDxf } from '../engine/LayoutDxfExport';
import { exportDrawingSetDxf } from '../engine/DrawingSetDxf';
import { buildCalcReportHtml, openPrintableReport } from '../engine/StructuralCalcReport';
import { dcSystemVoltage } from '../../../utils/sld-calculator';
import { runDesignRulesCheck } from '../engine/ProductizationEngine';
import { exportStructureIfc } from '../engine/IfcExport';
import { exportStructure3DDxf } from '../engine/Structure3DExport';
import { buildFabricationDrawingSetHtml } from '../engine/FabricationDrawingSet';
import { exportFabricationDrawingSetDxf } from '../engine/FabricationDrawingSetDxf';
import { generateFabricationBatch } from '../engine/FabricationBatchClient';
import { type FabricationBatchItem } from '../engine/FabricationBatch';
import { DEFAULT_SOIL_PROFILE } from '../engine/GeotechModel';

// New calculation engines
import { calculateEarthingDesign } from '../engine/EarthingDesignEngine';
import { calculateLightningProtection } from '../engine/LightningProtectionEngine';
import { calculateMvHvDesign } from '../engine/MvHvDesignEngine';
import { calculateCivilSite } from '../engine/CivilSiteEngine';
import { generateCableSchedule, exportCableScheduleCsv } from '../engine/CableScheduleEngine';
import { generateDesignBasisReport } from '../engine/DeliverablesExportEngine';
import { export8760HourlyCsv } from '../engine/HourlyYield';
import { calculateAuxPowerSizing } from '../engine/AuxPowerUpsEngine';
import { exportPanFile, exportOndFile } from '../engine/ComponentLibraryEngine';

import SunPathPanel from './SunPathPanel';
import EnergyCalculationPanel from './EnergyCalculationPanel';
import FinancialPanel from './FinancialPanel';
import ModuleSelectorModal from './ModuleSelectorModal';
import FillFaceSettingsModal from './FillFaceSettingsModal';

const TREE_MODELS: { type: TreeModelType; icon: string; label: string }[] = [
  { type: 'ficus', icon: '🌳', label: 'Ficus (Round)' },
  { type: 'pine', icon: '🌲', label: 'Pine (Conical)' },
  { type: 'acacia', icon: '🌿', label: 'Acacia (Wide)' },
  { type: 'oak', icon: '🌳', label: 'Oak (Irregular)' },
  { type: 'cherry', icon: '🌸', label: 'Cherry Blossom' },
];

export default function RightPanel() {
  const store = useDesignStore();
  const isMobile = useIsMobile();

  // Determine what to show
  const selectedId = store.selectedIds[0];
  const selectedType = store.selectedType;

  // On mobile, automatically reveal the properties drawer when the user selects
  // something on the canvas so the relevant controls are immediately visible.
  useEffect(() => {
    if (isMobile && selectedId && selectedType) {
      store.setMobileDrawer('properties');
    }
  }, [isMobile, selectedId, selectedType]);

  if (!selectedId || !selectedType) {
    return (
      <div className="studio-right-panel-wrapper">
        <button
          className="mobile-drawer-close"
          onClick={() => store.setMobileDrawer(null)}
          aria-label="Close panel"
        >
          &times;
        </button>
        <div className="studio-right-panel">
          <DesignSummary />
        </div>
      </div>
    );
  }

  let content = <DesignSummary />;

  switch (selectedType) {
    case 'roof': {
      const roof = store.roofs.find(r => r.id === selectedId);
      if (roof) content = <RoofPanel roof={roof} />;
      break;
    }
    case 'obstruction': {
      const obs = store.obstructions.find(o => o.id === selectedId);
      if (obs) {
        if (obs.type === 'tree') content = <TreePanel obs={obs} />;
        else content = <ObstructionPanel obs={obs} />;
      }
      break;
    }
    case 'module': {
      // Find which sub-array
      for (const sa of store.subArrays) {
        if (store.selectedIds.length === 1) {
          const mod = sa.modules.find(m => m.id === selectedId);
          if (mod) {
            content = <ModulePanel module={mod} subArray={sa} />;
            break;
          }
        } else {
          if (sa.modules.some(m => store.selectedIds.includes(m.id))) {
            content = <SubArrayPanel subArray={sa} />;
            break;
          }
        }
      }
      break;
    }
    case 'inverter': {
      const inv = store.inverters.find(i => i.id === selectedId);
      if (inv) content = <InverterPanel inverter={inv} />;
      break;
    }
    case 'dimension': {
      const dim = store.dimensions.find(d => d.id === selectedId);
      if (dim) content = <DimensionPanel dimId={dim.id} p1={dim.p1} p2={dim.p2} />;
      break;
    }
    case 'textBlock': {
      const tb = store.textBlocks.find(t => t.id === selectedId);
      if (tb) content = <TextBlockPanel tb={tb} />;
      break;
    }
  }

  return (
    <div className="studio-right-panel-wrapper">
      <div style={{ padding: '12px 16px', background: '#171717', borderBottom: '1px solid #262626', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 13, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.5px' }}>Properties</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button onClick={() => store.clearSelection()} title="Clear selection" style={{ background: 'transparent', border: 'none', color: '#f1f5f9', cursor: 'pointer', fontSize: 22, lineHeight: 1, padding: 0 }}>&times;</button>
          <button
            className="mobile-drawer-close-inline"
            onClick={() => store.setMobileDrawer(null)}
            aria-label="Close panel"
            title="Close panel"
          >
            ⌄
          </button>
        </div>
      </div>
      <div className="studio-right-panel">
        {content}
      </div>
    </div>
  );
}

// ─── Design Summary (default) ────────────────────────────────────────────────

function CollapsiblePanel({ title, isOpen, onToggle, children }: { title: string; isOpen: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="panel-section" style={{ padding: 0 }}>
      <div 
        style={{ padding: '12px 16px', borderBottom: isOpen ? '1px solid #262626' : 'none', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
        onClick={onToggle}
      >
        <div className="panel-section-title" style={{ margin: 0 }}>{title}</div>
        <span style={{ fontSize: 12, color: '#94a3b8' }}>{isOpen ? '▲' : '▼'}</span>
      </div>
      {isOpen && <div style={{ padding: '12px 16px' }}>{children}</div>}
    </div>
  );
}

function DesignSummary() {
  const store = useDesignStore();
  const totalModules = store.subArrays.reduce((s, sa) => s + sa.modules.length, 0);
  const totalKwp = useMemo(() => {
    let kw = 0;
    for (const sa of store.subArrays) {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (spec) kw += sa.modules.length * spec.wattage / 1000;
    }
    return kw;
  }, [store.subArrays]);

  const effectiveInverters = useMemo(() => getEffectiveInverters(store.inverters, store.subArrays, store.projectConfig), [store.inverters, store.subArrays, store.projectConfig]);
  const effectiveInverterCount = useMemo(() => getInverterUnitCount(effectiveInverters), [effectiveInverters]);
  const inverterCountForSizing = Math.max(1, effectiveInverterCount);

  const [showDocControl, setShowDocControl] = useState(false);
  const [showEarthing, setShowEarthing] = useState(false);
  const [showLightning, setShowLightning] = useState(false);
  const [showMv, setShowMv] = useState(false);
  const [showCivil, setShowCivil] = useState(false);

  // Dynamic calculations for site area and perimeter from canvas roofs
  const siteAreaM2 = useMemo(() => {
    const roofs = store.roofs || [];
    let area = 0;
    const px = store.pxPerMeter || 25;
    for (const roof of roofs) {
      if (roof.vertices && roof.vertices.length >= 3) {
        let areaPx = 0;
        const n = roof.vertices.length;
        for (let i = 0; i < n; i++) {
          const p1 = roof.vertices[i];
          const p2 = roof.vertices[(i + 1) % n];
          areaPx += p1.x * p2.y - p2.x * p1.y;
        }
        area += Math.abs(areaPx) / (2 * px * px);
      }
    }
    return area > 0 ? area : 2500;
  }, [store.roofs, store.pxPerMeter]);

  const sitePerimeterM = useMemo(() => {
    const roofs = store.roofs || [];
    let perim = 0;
    const px = store.pxPerMeter || 25;
    for (const roof of roofs) {
      if (roof.vertices && roof.vertices.length >= 3) {
        let perimPx = 0;
        const n = roof.vertices.length;
        for (let i = 0; i < n; i++) {
          const p1 = roof.vertices[i];
          const p2 = roof.vertices[(i + 1) % n];
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          perimPx += Math.sqrt(dx * dx + dy * dy);
        }
        perim += perimPx / px;
      }
    }
    return perim > 0 ? perim : 200;
  }, [store.roofs, store.pxPerMeter]);

  const rodCount = 4 + inverterCountForSizing * 2;

  const earthCalc = useMemo(() => {
    return calculateEarthingDesign(store.earthingConfig, siteAreaM2, sitePerimeterM, sitePerimeterM * 1.2, rodCount, store.mvConfig ? 1.0 : 5.0);
  }, [store.earthingConfig, store.mvConfig, siteAreaM2, sitePerimeterM, rodCount]);

  const lightningCalc = useMemo(() => {
    return calculateLightningProtection(store.lightningConfig, Math.sqrt(siteAreaM2), Math.sqrt(siteAreaM2), 8.0);
  }, [store.lightningConfig, siteAreaM2]);

  const mvCalc = useMemo(() => {
    return calculateMvHvDesign(store.mvConfig, totalKwp);
  }, [store.mvConfig, totalKwp]);

  const civilCalc = useMemo(() => {
    return calculateCivilSite(store.civilConfig, siteAreaM2, sitePerimeterM, inverterCountForSizing);
  }, [store.civilConfig, siteAreaM2, sitePerimeterM, inverterCountForSizing]);

  const auxCalc = useMemo(() => {
    const isTracker = store.subArrays[0]?.mountingConfig?.structureType === 'sat_single_axis';
    const trackerCount = isTracker ? store.subArrays.reduce((sum) => sum + 10, 0) : 0;
    return calculateAuxPowerSizing({
      systemKwp: totalKwp,
      trackerCount,
      autonomyHours: store.civilConfig?.upsAutonomyHours || 4.0,
      batteryVoltage: store.civilConfig?.upsBatteryVoltage || 48.0,
      litersPerModule: store.civilConfig?.waterLitersPerModule || 4.0,
      cleaningCyclesPerYear: store.civilConfig?.cleaningCyclesPerYear || 24,
      inverterCount: inverterCountForSizing,
      gridVoltageKv: store.mvConfig?.voltageGradeKv || 11.0,
      structureType: store.subArrays[0]?.mountingConfig?.structureType || 'fixed_tilt_double',
      moduleCount: totalModules || 100,
    });
  }, [store.civilConfig, totalKwp, store.subArrays, inverterCountForSizing, store.mvConfig, totalModules]);

  const yield_ = useMemo(() => {
    if (totalModules === 0) return null;

    const y = aggregateSystemYield({
      subArrays: store.subArrays,
      getModuleSpec: (id) => MODULE_DATABASE.find(m => m.id === id),
      latitude: store.latitude,
      monthlyClearness: store.weatherData.monthlyClearness,
      monthlyTempC: store.weatherData.monthlyTempC,
      albedo: store.weatherData.albedo,
      solarAccess: store.solarAccess,
      solarAccessRun: store.solarAccessRun,
      totalInverterAcKw: getTotalInverterCapacityKw(effectiveInverters) || null,
      measuredResource: store.weatherData.measuredResource,
      hourlyWeather: store.weatherData.hourly,
      ...energyOptionsToYield(store.energyOptions),
      ...(store.energyOptions.horizonElevationDeg === 0
        ? { horizonProfile: computeSiteHorizonProfile(store) }
        : {}),
    });

    if (y.annualKwh === 0) return null;

    return {
      annualKwh: y.annualKwh,
      monthlyKwh: y.monthlyKwh,
      year1Generation: y.annualKwh,
      lifetimeGeneration: y.lifetimeGeneration,
      specificYield: y.specificYield,
      exceedance: y.exceedance,
      performanceRatio: y.performanceRatio,
      clippingLossPct: y.clippingLossPct,
      totalKw: y.totalKw,
    };
  }, [totalModules, store.subArrays, effectiveInverters, store.latitude, store.solarAccess, store.solarAccessRun, store.weatherData.monthlyClearness, store.weatherData.monthlyTempC, store.weatherData.albedo, store.weatherData.measuredResource, store.weatherData.hourly, store.energyOptions, store.demSurface, store.obstructions]);

  const handlePrintDBR = () => {
    if (!yield_) return;
    const meta = {
      projectName: store.projectName || 'Solar Project',
      location: store.locationData?.address || 'Project Site',
      systemKwp: totalKwp,
      structureType: store.subArrays[0]?.mountingConfig?.structureType || 'fixed_tilt_double',
      engineer: store.docControl?.designedBy || 'Lead Engineer',
      date: new Date().toISOString().slice(0, 10),
      latitude: store.latitude,
      longitude: store.locationData?.lng ?? store.projectOrigin?.lng,
    };
    const markdown = generateDesignBasisReport(
      meta,
      yield_,
      store.earthingConfig,
      earthCalc,
      store.lightningConfig,
      lightningCalc,
      store.mvConfig,
      mvCalc,
      store.civilConfig,
      civilCalc,
      auxCalc
    );
    
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
        <head>
          <title>Design Basis Report - ${meta.projectName}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.6; color: #333; max-width: 900px; margin: 40px auto; padding: 0 20px; }
            h1 { font-size: 28px; color: #1e3a8a; border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; margin-top: 0; }
            h2 { font-size: 20px; color: #1e3a8a; border-bottom: 1px solid #e5e7eb; padding-bottom: 4px; margin-top: 30px; }
            h3 { font-size: 16px; color: #2563eb; margin-top: 20px; }
            table { width: 100%; border-collapse: collapse; margin: 16px 0; }
            th, td { border: 1px solid #cbd5e1; padding: 8px 12px; text-align: left; }
            th { background-color: #f1f5f9; font-weight: bold; }
            tr:nth-child(even) { background-color: #f8fafc; }
            hr { border: 0; border-top: 1px solid #cbd5e1; margin: 30px 0; }
            .no-print-btn { display: inline-block; background: #2563eb; color: #fff; padding: 10px 20px; text-decoration: none; border-radius: 6px; border: none; font-weight: bold; cursor: pointer; margin-bottom: 20px; }
            @media print {
              .no-print-btn { display: none; }
              body { margin: 20px; }
            }
          </style>
        </head>
        <body>
          <button class="no-print-btn" onclick="window.print()">Print / Save as PDF</button>
          <div id="content"></div>
          <script src="https://cdn.jsdelivr.net/npm/marked/marked.min.js"></script>
          <script>
            document.getElementById('content').innerHTML = marked.parse(${JSON.stringify(markdown).replace(/</g, '\\u003c')});
          </script>
        </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Design Summary</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#3b82f6', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportGlobalBOMCsv(store)}>
            Download Full Project BOM (CSV)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#5b21b6', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => {
              const records = generateCableSchedule(store);
              const csv = exportCableScheduleCsv(records);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'project-cable-schedule.csv';
              link.click();
              URL.revokeObjectURL(url);
            }}>
            📋 Download Cable Schedule (CSV)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#0e7490', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportLayoutDxfFile(store, false)}>
            Download Layout Plan (DXF)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#0369a1', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportLayoutDxfFile(store, true)}>
            Download Drawing Set — Plan + Elevation + Section (DXF)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#7c3aed', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => runProjectDRC(store)}>
            ✓ Run Design Rules Check (DRC)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#065f46', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportBimFile(store, 'ifc')}>
            Download 3D BIM Model (IFC4)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#0f766e', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportBimFile(store, 'dxf3d')}>
            Download 3D Structure Model (DXF)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#4338ca', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportAllFabricationSets(store, 'pdf')}>
            📐 Fabrication Drawing Set — All Arrays (PDF)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#0d9488', color: '#fff', border: 'none', marginBottom: 4 }}
            onClick={() => exportAllFabricationSets(store, 'cad')}>
            ✏️ Fabrication Set — All Arrays → CAD Editor (DXF)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#d97706', color: '#fff', border: 'none', marginBottom: 4 }}
            disabled={!yield_}
            onClick={handlePrintDBR}>
            📄 Print Design Basis Report (DBR)
          </button>
          <button className="panel-btn" style={{ gridColumn: 'span 2', background: '#059669', color: '#fff', border: 'none', marginBottom: 4 }}
            disabled={!store.weatherData.hourly || store.weatherData.hourly.length < 4000}
            onClick={() => {
              const csv = export8760HourlyCsv(store, store.weatherData.hourly || []);
              const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = 'project-8760-hourly-yield.csv';
              link.click();
              URL.revokeObjectURL(url);
            }}>
            📊 Download 8760 Hourly Yield (CSV)
          </button>
          {!store.weatherData.hourly && (
            <div style={{ gridColumn: 'span 2', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>
              The hourly yield needs an hourly weather file. Import one under Energy Calculation first.
            </div>
          )}
          <div className="stat-card">
            <div className="stat-value" style={{ color: '#f8fafc' }}>{totalModules}</div>
            <div className="stat-label">Modules</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: '#10b981' }}>{totalKwp.toFixed(1)}</div>
            <div className="stat-label">kWp</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: '#f59e0b' }}>{store.roofs.length}</div>
            <div className="stat-label">Roofs</div>
          </div>
          <div className="stat-card">
            <div className="stat-value" style={{ color: '#8b5cf6' }}>{effectiveInverterCount}</div>
            <div className="stat-label">{store.inverters.length > 0 ? 'Inverters' : 'Inverters suggested'}</div>
          </div>
        </div>
      </div>

      {yield_ && (
        <div className="panel-section">
          <div className="panel-section-title">Energy Yield</div>
          <div className="panel-field-row">
            <span className="panel-label">Annual Generation</span>
            <span style={{ color: '#10b981', fontWeight: 600 }}>{yield_.annualKwh.toLocaleString()} kWh</span>
          </div>
          <div className="panel-field-row">
            <span className="panel-label">Specific Yield</span>
            <span style={{ fontWeight: 600 }}>{yield_.specificYield} kWh/kWp</span>
          </div>
          <div className="panel-field-row">
            <span className="panel-label">25yr Generation</span>
            <span style={{ fontWeight: 600 }}>{(yield_.lifetimeGeneration / 1000).toFixed(0)} MWh</span>
          </div>
          <div className="panel-field-row" style={{ alignItems: 'center' }}>
            <span className="panel-label">Irradiance Data</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {store.weatherData.loading ? (
                <span style={{ color: '#f59e0b', fontSize: 11 }}>loading…</span>
              ) : store.weatherData.source ? (
                <span style={{ color: '#10b981', fontSize: 11 }} title={`Annual GHI: ${store.weatherData.annualGhi?.toFixed(2)} kWh/m²/day`}>
                  {store.weatherData.source === 'nasa-power' ? 'NASA POWER' : 'NREL NSRDB'}
                  {store.weatherData.annualGhi ? ` · ${store.weatherData.annualGhi.toFixed(1)} kWh/m²/d` : ''}
                </span>
              ) : (
                <span style={{ color: '#94a3b8', fontSize: 11 }}>default profile</span>
              )}
              <button
                className="panel-btn"
                style={{ padding: '2px 6px', fontSize: 10 }}
                disabled={store.weatherData.loading || !store.locationData}
                onClick={() => store.fetchSiteWeather({ forceRefresh: true })}
                title="Re-fetch site solar resource data"
              >
                ↻
              </button>
            </span>
          </div>
          {store.weatherData.albedo != null && (
            <div className="panel-field-row">
              <span className="panel-label">Ground Albedo</span>
              <span style={{ fontWeight: 600 }} title="Site surface reflectance from NASA POWER">
                {store.weatherData.albedo.toFixed(2)}
              </span>
            </div>
          )}
          {store.weatherData.windZone && (
            <div className="panel-field-row">
              <span className="panel-label">Wind Zone</span>
              <span style={{ fontWeight: 600 }} title={`IS 875 Part 3 · ${store.weatherData.windZoneReference ?? ''}`}>
                Zone {store.weatherData.windZone}
                {store.weatherData.basicWindSpeedMs ? ` · ${store.weatherData.basicWindSpeedMs} m/s` : ''}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="panel-section">
        <div className="panel-section-title">Layers</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
          {(Object.keys(store.layers) as Array<keyof typeof store.layers>).map(key => (
            <div key={key} className="layer-checkbox">
              <input
                type="checkbox"
                id={`layer-${key}`}
                checked={store.layers[key]}
                onChange={(e) => store.setLayerVisibility(key, e.target.checked)}
              />
              <label htmlFor={`layer-${key}`}>{key.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}</label>
            </div>
          ))}
        </div>
      </div>

      {/* Sun Path Simulation */}
      <SunPathPanel />

      {/* Energy Calculation */}
      <div className="panel-section" style={{ padding: 0 }}>
        <div style={{ padding: '12px 16px 0', borderBottom: 'none' }}>
          <div className="panel-section-title">Energy Calculation</div>
        </div>
        <EnergyCalculationPanel />
      </div>

      {/* Financial Analysis */}
      <div className="panel-section" style={{ padding: 0 }}>
        <div style={{ padding: '12px 16px 0', borderBottom: 'none' }}>
          <div className="panel-section-title">Financial Analysis</div>
        </div>
        <FinancialPanel />
      </div>

      {/* Document Control */}
      <CollapsiblePanel title="Document Control" isOpen={showDocControl} onToggle={() => setShowDocControl(!showDocControl)}>
        <div className="panel-field-row">
          <span className="panel-label">Designed By</span>
          <input className="panel-input-sm" style={{ width: 120, background: '#0a0a0a' }} value={store.docControl.designedBy} onChange={e => store.updateDocControl({ designedBy: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Checked By</span>
          <input className="panel-input-sm" style={{ width: 120, background: '#0a0a0a' }} value={store.docControl.checkedBy} onChange={e => store.updateDocControl({ checkedBy: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Approved By</span>
          <input className="panel-input-sm" style={{ width: 120, background: '#0a0a0a' }} value={store.docControl.approvedBy} onChange={e => store.updateDocControl({ approvedBy: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Project No</span>
          <input className="panel-input-sm" style={{ width: 120, background: '#0a0a0a' }} value={store.docControl.projectNumber} onChange={e => store.updateDocControl({ projectNumber: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">DWG Prefix</span>
          <input className="panel-input-sm" style={{ width: 120, background: '#0a0a0a' }} value={store.docControl.drawingPrefix} onChange={e => store.updateDocControl({ drawingPrefix: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Start Sheet No</span>
          <input type="number" className="panel-input-sm" style={{ width: 60, background: '#0a0a0a' }} value={store.docControl.startDrawingNo} onChange={e => store.updateDocControl({ startDrawingNo: Number(e.target.value) })} />
        </div>
      </CollapsiblePanel>

      {/* Earthing Grounding Design */}
      <CollapsiblePanel title="Earthing Design (IS 3043)" isOpen={showEarthing} onToggle={() => setShowEarthing(!showEarthing)}>
        <div style={{ background: '#0a0a0a', padding: 8, borderRadius: 4, marginBottom: 8, fontSize: 11 }}>
          <div>Resistance: <strong style={{ color: earthCalc.isResistanceCompliant ? '#10b981' : '#f59e0b' }}>{earthCalc.totalSystemResistanceOhms} &Omega;</strong></div>
          <div>Touch Safety: <strong style={{ color: earthCalc.isTouchSafe ? '#10b981' : '#ef4444' }}>{earthCalc.isTouchSafe ? 'SAFE' : 'UNSAFE'}</strong></div>
          <div>Step Safety: <strong style={{ color: earthCalc.isStepSafe ? '#10b981' : '#ef4444' }}>{earthCalc.isStepSafe ? 'SAFE' : 'UNSAFE'}</strong></div>
        </div>
        <NumberField label="Soil Resistivity (&Omega;&middot;m)" value={store.earthingConfig.soilResistivityOm} onChange={v => store.updateEarthingConfig({ soilResistivityOm: v })} />
        <NumberField label="Fault Current (kA)" value={store.earthingConfig.faultCurrentKa} onChange={v => store.updateEarthingConfig({ faultCurrentKa: v })} />
        <NumberField label="Fault Duration (s)" value={store.earthingConfig.faultDurationS} onChange={v => store.updateEarthingConfig({ faultDurationS: v })} />
        <div className="panel-field-row">
          <span className="panel-label">Conductor Type</span>
          <select className="panel-input-sm" style={{ width: 100, background: '#0a0a0a' }} value={store.earthingConfig.electrodeType} onChange={e => store.updateEarthingConfig({ electrodeType: e.target.value as any })}>
            <option value="gi">GI Steel</option>
            <option value="copper">Copper</option>
          </select>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Surface Layer</span>
          <select className="panel-input-sm" style={{ width: 100, background: '#0a0a0a' }} value={store.earthingConfig.surfaceLayerType} onChange={e => store.updateEarthingConfig({ surfaceLayerType: e.target.value as any })}>
            <option value="none">None</option>
            <option value="gravel">Gravel (2.5k &Omega;m)</option>
            <option value="concrete">Concrete (10k &Omega;m)</option>
          </select>
        </div>
        <button className="panel-btn" style={{ marginTop: 8, background: '#1e3a8a', color: '#fff', border: 'none' }} onClick={() => openPrintableReport(buildEarthingReportHtml(store, earthCalc))}>
          Print Earthing Report
        </button>
      </CollapsiblePanel>

      {/* Lightning Protection */}
      <CollapsiblePanel title="Lightning Protection (IS/IEC 62305)" isOpen={showLightning} onToggle={() => setShowLightning(!showLightning)}>
        <div style={{ background: '#0a0a0a', padding: 8, borderRadius: 4, marginBottom: 8, fontSize: 11 }}>
          <div>Risk R1: <strong>{lightningCalc.calculatedRiskR1.toExponential(2)}</strong></div>
          <div>LPS Required: <strong style={{ color: lightningCalc.isLpsRequired ? '#ef4444' : '#10b981' }}>{lightningCalc.isLpsRequired ? 'YES' : 'NO'}</strong></div>
          <div>Prot. Radius (panel): <strong>{lightningCalc.protectionRadiusAtHeightM} m</strong></div>
        </div>
        <NumberField label="Thunderstorm Days/Yr" value={store.lightningConfig.thunderstormDaysPerYear} onChange={v => store.updateLightningConfig({ thunderstormDaysPerYear: v })} />
        <div className="panel-field-row">
          <span className="panel-label">LPS Class</span>
          <select className="panel-input-sm" style={{ width: 80, background: '#0a0a0a' }} value={store.lightningConfig.lpsClass} onChange={e => store.updateLightningConfig({ lpsClass: e.target.value as any })}>
            <option value="I">Class I</option>
            <option value="II">Class II</option>
            <option value="III">Class III</option>
            <option value="IV">Class IV</option>
          </select>
        </div>
        <NumberField label="Mast Height (m)" value={store.lightningConfig.mastHeightM} onChange={v => store.updateLightningConfig({ mastHeightM: v })} />
        <button className="panel-btn" style={{ marginTop: 8, background: '#0d9488', color: '#fff', border: 'none' }} onClick={() => openPrintableReport(buildLightningReportHtml(store, lightningCalc))}>
          Print Lightning Report
        </button>
      </CollapsiblePanel>

      {/* MV/HV utility scale */}
      <CollapsiblePanel title="MV/HV Design & Grid Code" isOpen={showMv} onToggle={() => setShowMv(!showMv)}>
        <div style={{ background: '#0a0a0a', padding: 8, borderRadius: 4, marginBottom: 8, fontSize: 11 }}>
          <div>Transformer: <strong>{mvCalc.selectedTransformerKva} kVA</strong></div>
          <div>SC Fault current: <strong>{mvCalc.totalShortCircuitFaultCurrentKa} kA</strong></div>
          <div>OC Trip time: <strong>{mvCalc.relayTripTimeOcS} s</strong></div>
          <div>CEA Compliance: <strong style={{ color: mvCalc.isCeaCompliant ? '#10b981' : '#f59e0b' }}>{mvCalc.isCeaCompliant ? 'COMPLIANT' : 'REVIEW'}</strong></div>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Voltage Grade</span>
          <select className="panel-input-sm" style={{ width: 80, background: '#0a0a0a' }} value={store.mvConfig.voltageGradeKv} onChange={e => store.updateMvConfig({ voltageGradeKv: Number(e.target.value) as any })}>
            <option value="11">11 kV</option>
            <option value="33">33 kV</option>
          </select>
        </div>
        <NumberField label="Grid Fault Level (MVA)" value={store.mvConfig.gridFaultLevelMva} onChange={v => store.updateMvConfig({ gridFaultLevelMva: v })} />
        <NumberField label="Tx Overload Margin (%)" value={store.mvConfig.transformerOverloadMarginPct} onChange={v => store.updateMvConfig({ transformerOverloadMarginPct: v })} />
        <NumberField label="Transformer Z (%)" value={store.mvConfig.transformerZPct} onChange={v => store.updateMvConfig({ transformerZPct: v })} />
        <NumberField label="Relay TMS (Overcurrent)" value={store.mvConfig.relayTmsOc} step={0.01} onChange={v => store.updateMvConfig({ relayTmsOc: v })} />
        <NumberField label="Relay TMS (Earth Fault)" value={store.mvConfig.relayTmsEf} step={0.01} onChange={v => store.updateMvConfig({ relayTmsEf: v })} />
        <button className="panel-btn" style={{ marginTop: 8, background: '#4338ca', color: '#fff', border: 'none' }} onClick={() => openPrintableReport(buildMvHvReportHtml(store, mvCalc))}>
          Print MV/HV Substation Report
        </button>
      </CollapsiblePanel>

      {/* Civil site works */}
      <CollapsiblePanel title="Civil Site & drainage" isOpen={showCivil} onToggle={() => setShowCivil(!showCivil)}>
        <div style={{ background: '#0a0a0a', padding: 8, borderRadius: 4, marginBottom: 8, fontSize: 11 }}>
          <div>Rain Runoff: <strong>{civilCalc.peakRunoffFlowM3s} m³/s</strong></div>
          <div>Drain: <strong>{civilCalc.recommendedDrainWidthMm}x{civilCalc.recommendedDrainDepthMm} mm</strong></div>
          <div>Fence length: <strong>{civilCalc.calculatedFenceLengthM} m</strong></div>
          <div>Road length: <strong>{civilCalc.calculatedRoadLengthM} m</strong></div>
          <div style={{ borderTop: '1px solid #222', marginTop: 4, paddingTop: 4 }}>SCADA UPS Load: <strong>{auxCalc.upsContinuousLoadW} W</strong></div>
          <div>UPS Battery Capacity: <strong>{auxCalc.upsBatteryAh} Ah</strong></div>
          <div>Aux Transformer: <strong>{auxCalc.auxTransformerKva} kVA</strong></div>
          <div>Wash water demand: <strong>{auxCalc.waterPerWashL} L</strong></div>
          <div>Water Storage Tank: <strong>{auxCalc.waterTankL} L</strong></div>
        </div>
        <NumberField label="Rain Intensity (mm/hr)" value={store.civilConfig.rainfallIntensityMmHr} onChange={v => store.updateCivilConfig({ rainfallIntensityMmHr: v })} />
        <NumberField label="Access Road Width (m)" value={store.civilConfig.roadWidthM} onChange={v => store.updateCivilConfig({ roadWidthM: v })} />
        <NumberField label="Fence Height (m)" value={store.civilConfig.fenceHeightM} onChange={v => store.updateCivilConfig({ fenceHeightM: v })} />
        <NumberField label="Control Room Length (m)" value={store.civilConfig.controlRoomLength} onChange={v => store.updateCivilConfig({ controlRoomLength: v })} />
        <NumberField label="Control Room Width (m)" value={store.civilConfig.controlRoomWidth} onChange={v => store.updateCivilConfig({ controlRoomWidth: v })} />
        <NumberField label="Control Room X offset (m)" value={store.civilConfig.controlRoomX} onChange={v => store.updateCivilConfig({ controlRoomX: v })} />
        <NumberField label="Control Room Y offset (m)" value={store.civilConfig.controlRoomY} onChange={v => store.updateCivilConfig({ controlRoomY: v })} />
        
        <div style={{ borderTop: '1px solid #333', marginTop: 8, paddingTop: 8 }}>
          <NumberField label="UPS Autonomy Time (hr)" value={store.civilConfig.upsAutonomyHours ?? 4.0} step={0.5} onChange={v => store.updateCivilConfig({ upsAutonomyHours: v })} />
          <NumberField label="UPS Battery Voltage (V)" value={store.civilConfig.upsBatteryVoltage ?? 48} onChange={v => store.updateCivilConfig({ upsBatteryVoltage: v })} />
          <NumberField label="Water Wash Usage (L/mod)" value={store.civilConfig.waterLitersPerModule ?? 4.0} step={0.5} onChange={v => store.updateCivilConfig({ waterLitersPerModule: v })} />
          <NumberField label="Cleaning Cycles/Year" value={store.civilConfig.cleaningCyclesPerYear ?? 24} onChange={v => store.updateCivilConfig({ cleaningCyclesPerYear: v })} />
        </div>

        <button className="panel-btn" style={{ marginTop: 8, background: '#0d9488', color: '#fff', border: 'none' }} onClick={() => openPrintableReport(buildCivilReportHtml(store, civilCalc))}>
          Print Drainage & Civil Report
        </button>
      </CollapsiblePanel>

      {store.diagnosticPoint && <DiagnosticSummary pt={store.diagnosticPoint} />}
    </div>
  );
}

function DiagnosticSummary({ pt }: { pt: any }) {
  const store = useDesignStore();
  const pointData = useMemo(() => {
    const lat = store.locationData?.lat || 28.6139;
    const lng = store.locationData?.lng || 77.2090;
    
    // Find closest grid point in roof heatmap
    const heatmaps = store.roofHeatmaps?.[pt.roofId];
    let closestGridData: any = null;
    let minDiff = Infinity;
    
    if (heatmaps) {
      Object.values(heatmaps).forEach((data: any) => {
        const dx = data.x - pt.x;
        const dy = data.y - pt.z;
        const dist = Math.sqrt(dx*dx + dy*dy);
        if (dist < minDiff) {
          minDiff = dist;
          closestGridData = data;
        }
      });
    }

    const roof = store.roofs.find(r => r.id === pt.roofId);
    
    return {
      lat, 
      lng,
      x: pt.x.toFixed(2),
      z: pt.z.toFixed(2),
      roofTilt: roof?.tilt || 0,
      roofAzimuth: roof?.azimuth || 180,
      solarAccess: closestGridData ? (closestGridData.solarAccess * 100).toFixed(1) + '%' : 'N/A',
      relIrradiance: closestGridData ? closestGridData.relativeIrradiance.toFixed(1) + '%' : 'N/A',
      sunAz: store.sunSimulation.sunAzimuth.toFixed(1),
      sunEl: store.sunSimulation.sunElevation.toFixed(1),
      distM: minDiff < Infinity ? minDiff.toFixed(2) : 'N/A',
      hasRun: !!store.solarAccessRun
    };
  }, [pt, store.roofHeatmaps, store.locationData, store.roofs, store.sunSimulation, store.solarAccessRun]);

  return (
    <div className="panel-section">
      <div className="panel-section-title" style={{ color: '#f8fafc' }}>Diagnostic Point</div>
      <div className="panel-field-row">
        <span className="panel-label">Lat/Lng</span>
        <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{pointData.lat.toFixed(4)}, {pointData.lng.toFixed(4)}</span>
      </div>
      <div className="panel-field-row">
        <span className="panel-label">Coord (X,Z)</span>
        <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{pointData.x}, {pointData.z}</span>
      </div>
      <div className="panel-field-row">
        <span className="panel-label">Roof Tilt/Az</span>
        <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{pointData.roofTilt}°, {pointData.roofAzimuth}°</span>
      </div>
      
      {pointData.hasRun ? (
        <>
          <div className="panel-field-row">
            <span className="panel-label">Solar Access</span>
            <span style={{ color: '#fbbf24', fontWeight: 600, fontSize: 11, fontFamily: 'monospace' }}>{pointData.solarAccess}</span>
          </div>
          <div className="panel-field-row">
            <span className="panel-label">Rel Irradiance</span>
            <span style={{ color: '#f87171', fontWeight: 600, fontSize: 11, fontFamily: 'monospace' }}>{pointData.relIrradiance}</span>
          </div>
        </>
      ) : (
        <div style={{ color: '#fbbf24', fontStyle: 'italic', textAlign: 'center', fontSize: 11, margin: '8px 0' }}>
          Click '☀ Solar Access' to calculate
        </div>
      )}
      
      <div className="panel-field-row">
        <span className="panel-label">Sun Az/El</span>
        <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{pointData.sunAz}°, {pointData.sunEl}°</span>
      </div>
      <div className="panel-field-row">
        <span className="panel-label">Nearest Grid</span>
        <span style={{ fontSize: 11, fontFamily: 'monospace' }}>{pointData.distM}m</span>
      </div>
    </div>
  );
}

// ─── Roof Panel ──────────────────────────────────────────────────────────────

function RoofPanel({ roof }: { roof: DesignRoof }) {
  const store = useDesignStore();
  const [showFillModal, setShowFillModal] = useState(false);

  const areaSqM = polygonArea(roof.vertices) / (store.pxPerMeter * store.pxPerMeter);

  const moduleAreaSqM = store.subArrays
    .filter(sa => sa.roofId === roof.id)
    .reduce((sum, sa) => {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      return sum + (spec ? sa.modules.length * spec.widthMm * spec.lengthMm / 1e6 : 0);
    }, 0);

  const handleUpdate = (updates: Partial<DesignRoof>) => {
    store.updateRoof(roof.id, updates);
  };

  const handleFillFace = (settings?: any) => {
    const specId = settings?.moduleId || store.projectConfig?.defaultModuleId || MODULE_DATABASE[0].id;
    const spec = MODULE_DATABASE.find(m => m.id === specId) || MODULE_DATABASE[0];
    const mw = spec.widthMm / 1000 * store.pxPerMeter;
    const mh = spec.lengthMm / 1000 * store.pxPerMeter;
    
    // Calculate inset polygon based on setbacks
    let insetRoof: Point2D[] = [];
    if (roof.templateType === 'tilted_mount') {
      const pThick = roof.parapetThickness ?? 0.3;
      const pOut = roof.setbackOutside ?? 0.1;
      const pIn = roof.setbackInside ?? 0.1;
      const setbackPx = (pOut + pThick + pIn) * store.pxPerMeter;
      insetRoof = insetPolygon(roof.vertices, setbackPx);
    } else {
      // Use per-edge setbacks
      const setbacksPx = {
        n: roof.setbacks.n * store.pxPerMeter,
        e: roof.setbacks.e * store.pxPerMeter,
        s: roof.setbacks.s * store.pxPerMeter,
        w: roof.setbacks.w * store.pxPerMeter
      };
      insetRoof = insetPolygonPerEdge(roof.vertices, setbacksPx);
    }

    const obsPolygons: Point2D[][] = [];
    for (const o of store.obstructions.filter((o: DesignObstruction) => o.roofId === roof.id)) {
      if (o.vertices.length >= 3) {
        // Polygon-based obstructions (rectangle, polygon, building, elevated, etc.)
        obsPolygons.push(o.vertices);
      } else if (o.center && o.radius) {
        // Center+radius obstructions (tank, cylinder, dish, chimney, windmill)
        obsPolygons.push(obstructionToPolygon(o.center, o.radius + 5)); // +5px safety
      } else if (o.center) {
        // Center-only obstructions (default 20px radius)
        obsPolygons.push(obstructionToPolygon(o.center, 20));
      }
    }

    const rowSpPx = settings?.rowSpacingMode === 'manual' 
      ? settings.rowSpacing * store.pxPerMeter 
      : autoRowSpacingPx(spec.lengthMm / 1000, roof.tilt, store.latitude, store.pxPerMeter);

    const result = runPlacement({
      roofPolygon: insetRoof,
      obstructions: obsPolygons,
      moduleWidthPx: mw, moduleHeightPx: mh,
      orientation: settings?.orientation || 'portrait', 
      tiltDeg: settings?.tilt ?? roof.tilt, 
      azimuthDeg: settings?.azimuth ?? roof.azimuth,
      rowSpacingPx: settings?.rowSpacingMode === 'manual' ? rowSpPx : autoTableGapPx(
        spec, settings?.orientation || 'portrait', settings?.arrayRows ?? 2, settings?.tilt ?? roof.tilt, store.latitude, store.pxPerMeter,
      ),
      colSpacingPx: (settings?.horizontalModuleSpacing ?? 0.02) * store.pxPerMeter,
      vSpacingPx: (settings?.verticalModuleSpacing ?? 0.02) * store.pxPerMeter,
      tableRows: settings?.arrayRows ?? 2,
      tableCols: settings?.arrayColumns ?? 3, 
      tableSpacingPx: (settings?.tableSpacing ?? 0.5) * store.pxPerMeter,
      obstructionBufferPx: 0.1 * store.pxPerMeter,
    });

    if (result.modules.length > 0) {
      // Clear existing sub-arrays on this roof
      store.subArrays
        .filter(sa => sa.roofId === roof.id)
        .forEach(sa => store.deleteSubArray(sa.id));

      const saId = uid();
      const mods = result.modules.map(m => ({ ...m, subArrayId: saId }));
      store.addSubArray({
        id: saId, roofId: roof.id, moduleSpecId: spec.id,
        modules: mods, 
        tilt: settings?.tilt ?? roof.tilt, 
        azimuth: settings?.azimuth ?? roof.azimuth,
        mountHeight: settings?.mountHeight ?? 0.15, 
        rowSpacing: rowSpPx / store.pxPerMeter,
        rowSpacingMode: settings?.rowSpacingMode || 'auto', 
        orientation: settings?.orientation || 'portrait',
        tableRows: settings?.arrayRows ?? 2, 
        tableCols: settings?.arrayColumns ?? 3, 
        vSpacing: settings?.verticalModuleSpacing ?? 0.02, 
        hSpacing: settings?.horizontalModuleSpacing ?? 0.02,
        tableSpacing: settings?.tableSpacing ?? 0.5,
        templateType: roof.templateType,
        structureType: roof.structureType,
        autoFilled: true,
      });
    }
  };

  if (roof.templateType === 'tilted_mount') {
    return (
      <div className="studio-right-panel">
        {showFillModal && (
          <FillFaceSettingsModal 
            roof={roof} 
            onClose={() => setShowFillModal(false)} 
            onFill={(s) => { handleFillFace(s); setShowFillModal(false); }} 
          />
        )}
        <div className="panel-section" style={{ borderBottom: '1px solid #171717' }}>
          <div className="panel-section-title">Summary</div>
          <div className="panel-field-row" style={{ marginBottom: 6 }}>
            <span className="panel-label">Model Number</span>
            <span style={{ fontWeight: 600 }}>1</span>
          </div>
          <div className="panel-field-row" style={{ marginBottom: 6 }}>
            <span className="panel-label">Model Area</span>
            <span style={{ fontWeight: 600 }}>{areaSqM.toFixed(3)}</span>
          </div>
          <div className="panel-field-row" style={{ marginBottom: 6 }}>
            <span className="panel-label">Module Coverage Area</span>
            <span style={{ fontWeight: 600 }}>{(areaSqM > 0 ? (moduleAreaSqM / areaSqM) * 100 : 0).toFixed(1)} %</span>
          </div>
        </div>

        <div className="panel-section" style={{ padding: '16px', borderBottom: '1px solid #171717' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, marginBottom: 8 }}>
            <button className="panel-btn" style={{ background: '#171717', border: '1px solid #262626' }} onClick={() => store.deleteRoof(roof.id)}>Delete</button>
            <button className="panel-btn" style={{ background: '#171717', border: '1px solid #262626' }} onClick={handleFillFace}>Fill Face</button>
            <button className="panel-btn" style={{ background: '#171717', border: '1px solid #262626', padding: '4px 10px' }} onClick={() => setShowFillModal(true)}>⚙</button>
          </div>
          <button className="panel-btn" style={{ background: '#171717', border: '1px solid #262626' }} onClick={() => store.setActiveTool('add_table')}>Add Table</button>
        </div>

        <div className="panel-section" style={{ paddingTop: 20 }}>
          <div className="panel-section-title" style={{ textTransform: 'uppercase', letterSpacing: '0.5px' }}>Model Properties</div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Base Height</span>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button className="auto-btn">Auto</button>
              <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={roof.baseHeight ?? 3.0} onChange={e => handleUpdate({ baseHeight: Number(e.target.value) })} />
            </div>
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Top Height</span>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button className="auto-btn">Auto</button>
              <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={(roof.baseHeight ?? 0) + (roof.height ?? 3)} onChange={e => handleUpdate({ height: Number(e.target.value) - (roof.baseHeight ?? 0) })} />
            </div>
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Tilt</span>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button className="auto-btn">Auto</button>
              <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={1} value={roof.tilt} onChange={e => handleUpdate({ tilt: Number(e.target.value) })} />
            </div>
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Azimuth</span>
            <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} value={roof.azimuth} onChange={e => handleUpdate({ azimuth: Number(e.target.value) })} />
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Parapet Height</span>
            <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={roof.parapetHeight ?? 0} onChange={e => handleUpdate({ parapetHeight: Number(e.target.value) })} />
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Parapet Thickness</span>
            <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={roof.parapetThickness ?? 0.3} onChange={e => handleUpdate({ parapetThickness: Number(e.target.value) })} />
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 12 }}>
            <span className="panel-label">Setback Inside</span>
            <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={roof.setbackInside ?? 0.1} onChange={e => handleUpdate({ setbackInside: Number(e.target.value) })} />
          </div>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Setback Outside</span>
            <input type="number" className="panel-input" style={{ width: 70, textAlign: 'right', background: '#0a0a0a' }} step={0.1} value={roof.setbackOutside ?? 0.1} onChange={e => handleUpdate({ setbackOutside: Number(e.target.value) })} />
          </div>
          
          <div className="switch-container">
            <span className="panel-label">Irradiance Map</span>
            <label className="switch">
              <input type="checkbox" checked={roof.irradianceMap ?? true} onChange={e => handleUpdate({ irradianceMap: e.target.checked })} />
              <span className="slider"></span>
            </label>
          </div>
          
          <div className="switch-container">
            <span className="panel-label">Ignored</span>
            <label className="switch">
              <input type="checkbox" checked={roof.ignored ?? false} onChange={e => handleUpdate({ ignored: e.target.checked })} />
              <span className="slider"></span>
            </label>
          </div>

        </div>
      </div>
    );
  }

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Roof Properties</div>
        <div className="panel-field">
          <span className="panel-label">Name</span>
          <input className="panel-input" value={roof.name}
            onChange={e => handleUpdate({ name: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Area</span>
          <span style={{ fontWeight: 600 }}>{areaSqM.toFixed(1)} m²</span>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Configuration</div>
        <div className="panel-field">
          <span className="panel-label">Template</span>
          {roof.roofShape === 'gable' ? (
            <span style={{
              fontSize: 11, padding: '3px 8px', borderRadius: 4,
              background: '#1d4ed822', color: '#404040',
              border: '1px solid #1d4ed840', fontWeight: 600,
            }}>📐 Pitched Roof (auto-detected)</span>
          ) : (
            <select className="panel-select" value={roof.templateType}
              onChange={e => handleUpdate({ templateType: e.target.value as any })}>
              <option value="tilted_mount">Flat Roof</option>
              <option value="roof_mount">Pitched Roof</option>
              <option value="ew_tracking">E-W Tracking</option>
              <option value="ground_mount">Ground Mount</option>
            </select>
          )}
        </div>

        <div className="panel-field">
          <span className="panel-label">Structure Type</span>
          <select className="panel-select" value={roof.structureType}
            onChange={e => {
              const val = e.target.value as any;
              const updates: any = { structureType: val };
              if (val === 'carport' || val === 'bike_shelter') {
                updates.tilt = 0;
              }
              handleUpdate(updates);
            }}>
            <option value="default">Default Roof</option>
            <option value="carport">Carport Canopy (3.0m)</option>
            <option value="bike_shelter">Bike Shelter (2.3m)</option>
            <option value="pergola">Pergola</option>
            <option value="tata_power">Tata Power</option>
            <option value="relay_rack">Relay Rack</option>
            <option value="textile_2500">Textile 2500</option>
          </select>
        </div>

        <div className="panel-field-row">
          <span className="panel-label">Tilt (°)</span>
          <input type="number" className="panel-input-sm" min={0} max={90} value={roof.tilt}
            disabled={roof.templateType === 'ground_mount'}
            onChange={e => handleUpdate({ tilt: Number(e.target.value) })} />
        </div>

        <div className="panel-field">
          <span className="panel-label">Azimuth</span>
          <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
            {[{ label: 'N', deg: 0 }, { label: 'E', deg: 90 }, { label: 'S', deg: 180 }, { label: 'W', deg: 270 }].map(a => (
              <button key={a.label}
                className={`quick-az-btn ${roof.azimuth === a.deg ? 'active' : ''}`}
                disabled={roof.templateType === 'ground_mount'}
                onClick={() => handleUpdate({ azimuth: a.deg })}>{a.label}</button>
            ))}
          </div>
          <input type="number" className="panel-input-sm" min={0} max={360} value={roof.azimuth}
            disabled={roof.templateType === 'ground_mount'}
            onChange={e => handleUpdate({ azimuth: Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Setbacks (m)</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          {(['n', 'e', 's', 'w'] as const).map(dir => (
            <div key={dir} className="panel-field-row" style={{ marginBottom: 0 }}>
              <span className="panel-label">{dir.toUpperCase()}</span>
              <input type="number" className="panel-input-sm" step={0.1} min={0}
                value={roof.setbacks[dir]}
                onChange={e => handleUpdate({ setbacks: { ...roof.setbacks, [dir]: Number(e.target.value) } })} />
            </div>
          ))}
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Height</div>
        <div className="panel-field-row">
          <span className="panel-label">Base Height (m)</span>
          <input type="number" className="panel-input-sm" step={0.5} value={roof.baseHeight}
            onChange={e => handleUpdate({ baseHeight: Number(e.target.value) })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Parapet (m)</span>
          <input type="number" className="panel-input-sm" step={0.1} value={roof.parapetHeight}
            disabled={roof.templateType === 'ground_mount'}
            onChange={e => handleUpdate({ parapetHeight: Number(e.target.value) })} />
        </div>
        <div className="layer-checkbox">
          <input type="checkbox" checked={roof.flashType}
            onChange={e => handleUpdate({ flashType: e.target.checked })} />
          <label>Flash type</label>
        </div>
      </div>

      <div className="panel-section">
        <button className="panel-btn panel-btn-primary" onClick={handleFillFace}>
          ◫ Fill Face
        </button>
        <button className="panel-btn" onClick={() => setShowFillModal(true)} style={{ marginTop: 8 }}>
          ⚙ Fill Face Settings
        </button>
        <button className="panel-btn" onClick={() => store.setActiveTool('add_table')} style={{ marginTop: 8 }}>
          + Add Table
        </button>
      </div>

      <div className="panel-section">
        <button className="panel-btn panel-btn-danger" onClick={() => {
          if (window.confirm('Are you sure you want to delete this roof? All associated sub-arrays, obstructions, and annotations on it will also be deleted.')) {
            store.deleteRoof(roof.id);
          }
        }}>
          🗑 Delete Roof
        </button>
      </div>
    </div>
  );
}

// ─── Obstruction Panel ───────────────────────────────────────────────────────

function ObstructionPanel({ obs }: { obs: DesignObstruction }) {
  const store = useDesignStore();

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Obstruction — {obs.type}</div>
        <div className="panel-field-row">
          <span className="panel-label">Height (m)</span>
          <input type="number" className="panel-input-sm" step={0.1} value={obs.height ?? ''}
            onChange={e => {
              const val = parseFloat(e.target.value);
              if (!isNaN(val) && val >= 0) store.updateObstruction(obs.id, { height: val });
            }} />
        </div>
        {(obs.type === 'car' || obs.type === 'motorcycle') && (
          <>
            <div className="panel-field-row">
              <span className="panel-label">Width (m)</span>
              <input type="number" className="panel-input-sm" step={0.1} value={obs.width ?? (obs.type === 'motorcycle' ? 0.8 : 2.0)}
                onChange={e => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val) && val > 0) store.updateObstruction(obs.id, { width: val });
                }} />
            </div>
            <div className="panel-field-row">
              <span className="panel-label">Length (m)</span>
              <input type="number" className="panel-input-sm" step={0.1} value={obs.length ?? obs.radius ?? (obs.type === 'motorcycle' ? 2.0 : 4.5)}
                onChange={e => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val) && val > 0) store.updateObstruction(obs.id, { length: val });
                }} />
            </div>
          </>
        )}
        {obs.radius !== undefined && obs.type !== 'car' && obs.type !== 'motorcycle' && obs.type !== 'tree' && (
          <div className="panel-field-row">
            <span className="panel-label">Radius (px)</span>
            <input type="number" className="panel-input-sm" step={1} value={obs.radius}
              onChange={e => {
                const val = parseFloat(e.target.value);
                if (!isNaN(val) && val > 0) store.updateObstruction(obs.id, { radius: val });
              }} />
          </div>
        )}
        {['dish', 'windmill', 'chimney', 'tank', 'cylinder', 'ladder', 'car', 'motorcycle', 'road', 'gate', 'window', 'door', 'light', 'building', 'rectangle', 'elevated', 'other', 'solar_wh'].includes(obs.type) && (
          <div className="panel-field-row">
            <span className="panel-label">Direction (deg)</span>
            <input type="number" className="panel-input-sm" value={obs.azimuth ?? 0}
              onChange={e => {
                const val = parseFloat(e.target.value);
                if (!isNaN(val)) {
                  if (obs.vertices && obs.vertices.length === 4) {
                    const v = obs.vertices;
                    const minX = Math.min(...v.map((p: any) => p.x));
                    const maxX = Math.max(...v.map((p: any) => p.x));
                    const minY = Math.min(...v.map((p: any) => p.y));
                    const maxY = Math.max(...v.map((p: any) => p.y));
                    const w = obs.width || ((maxX - minX) / store.pxPerMeter);
                    const l = obs.length || ((maxY - minY) / store.pxPerMeter);
                    const cx = (minX + maxX) / 2;
                    const cy = (minY + maxY) / 2;
                    const hw = (w * store.pxPerMeter) / 2;
                    const hl = (l * store.pxPerMeter) / 2;
                    const rad = (val * Math.PI) / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);
                    const rotatePt = (dx: number, dy: number) => ({
                      x: cx + (dx * cos - dy * sin),
                      y: cy + (dx * sin + dy * cos)
                    });
                    store.updateObstruction(obs.id, {
                      azimuth: val,
                      width: w,
                      length: l,
                      vertices: [
                        rotatePt(-hw, -hl),
                        rotatePt(hw, -hl),
                        rotatePt(hw, hl),
                        rotatePt(-hw, hl)
                      ]
                    });
                  } else {
                    store.updateObstruction(obs.id, { azimuth: val });
                  }
                }
              }} />
          </div>
        )}
        {obs.type === 'ladder' && (
          <div className="panel-field-row">
            <span className="panel-label">Flip Direction</span>
            <button className="panel-btn panel-btn-primary" style={{ padding: '4px 8px', fontSize: '12px' }}
              onClick={() => {
                const newVertices = [...obs.vertices].reverse();
                store.updateObstruction(obs.id, { vertices: newVertices });
              }}>Flip</button>
          </div>
        )}
        {obs.type === 'light' && (
          <>
            <div className="panel-field-row">
              <span className="panel-label">Light Style</span>
              <select className="panel-input-sm" value={obs.lightType || 'solar_led'} style={{ width: 145 }}
                onChange={e => store.updateObstruction(obs.id, { lightType: e.target.value })}>
                <option value="classic">Classic Lamp Post</option>
                <option value="solar_led">LED Solar Street Light</option>
                <option value="modern_curved">Modern Curved Arm</option>
              </select>
            </div>
            <div className="panel-field-row">
              <span className="panel-label">Height (m)</span>
              <input type="number" className="panel-input-sm" step={0.5} value={Number((obs.height || 4.5).toFixed(1))}
                onChange={e => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val) && val > 0) store.updateObstruction(obs.id, { height: val });
                }} />
            </div>
            <div className="panel-field-row">
              <span className="panel-label">Night Glow</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input type="checkbox" checked={obs.lightOn !== false}
                  onChange={e => store.updateObstruction(obs.id, { lightOn: e.target.checked })} />
                <span style={{ fontSize: '12px', color: '#cbd5e1' }}>{obs.lightOn !== false ? 'Light ON (Glows at Night)' : 'Light OFF'}</span>
              </div>
            </div>
          </>
        )}
        {(() => {
          const isRectObs = ['rectangle', 'elevated', 'building', 'solar_wh', 'other', 'road', 'gate', 'window', 'door'].includes(obs.type) && obs.vertices?.length === 4;
          if (!isRectObs) return null;
          
          const v = obs.vertices;
          const minX = Math.min(...v.map((p: any) => p.x));
          const maxX = Math.max(...v.map((p: any) => p.x));
          const minY = Math.min(...v.map((p: any) => p.y));
          const maxY = Math.max(...v.map((p: any) => p.y));
          const currentWidth = obs.width || ((maxX - minX) / store.pxPerMeter);
          const currentLength = obs.length || ((maxY - minY) / store.pxPerMeter);
          const cx = (minX + maxX) / 2;
          const cy = (minY + maxY) / 2;

          const handleResize = (w: number, l: number) => {
            if (w <= 0 || l <= 0 || isNaN(w) || isNaN(l)) return;
            const hw = (w * store.pxPerMeter) / 2;
            const hl = (l * store.pxPerMeter) / 2;
            const rad = ((obs.azimuth || 0) * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);
            const rotatePt = (dx: number, dy: number) => ({
              x: cx + (dx * cos - dy * sin),
              y: cy + (dx * sin + dy * cos)
            });
            store.updateObstruction(obs.id, {
              vertices: [
                rotatePt(-hw, -hl),
                rotatePt(hw, -hl),
                rotatePt(hw, hl),
                rotatePt(-hw, hl)
              ],
              width: w,
              length: l
            });
          };

          return (
            <>
              <div className="panel-field-row">
                <span className="panel-label">Width (m)</span>
                <input type="number" className="panel-input-sm" step={0.1} value={Number(currentWidth.toFixed(2))}
                  onChange={e => {
                    const val = parseFloat(e.target.value);
                    if (!isNaN(val) && val > 0) handleResize(val, currentLength);
                  }} />
              </div>
              <div className="panel-field-row">
                <span className="panel-label">Length (m)</span>
                <input type="number" className="panel-input-sm" step={0.1} value={Number(currentLength.toFixed(2))}
                  onChange={e => {
                    const val = parseFloat(e.target.value);
                    if (!isNaN(val) && val > 0) handleResize(currentWidth, val);
                  }} />
              </div>
              <div className="panel-field-row">
                <span className="panel-label">Height (m)</span>
                <input type="number" className="panel-input-sm" step={0.1} value={Number((obs.height || 0.6).toFixed(2))}
                  onChange={e => {
                    const val = parseFloat(e.target.value);
                    if (!isNaN(val) && val >= 0) store.updateObstruction(obs.id, { height: val });
                  }} />
              </div>
              {obs.type === 'window' && (
                <div className="panel-field-row">
                  <span className="panel-label">Sill Elevation (m)</span>
                  <input type="number" className="panel-input-sm" step={0.1} value={Number((obs.elevation || 1.0).toFixed(2))}
                    onChange={e => {
                      const val = parseFloat(e.target.value);
                      if (!isNaN(val) && val >= 0) store.updateObstruction(obs.id, { elevation: val });
                    }} />
                </div>
              )}
              {(obs.type === 'gate' || obs.type === 'door') && (
                <div className="panel-field-row">
                  <span className="panel-label">Style / Type</span>
                  <select className="panel-input-sm" value={obs.gateType || (obs.type === 'door' ? 'panel_door' : 'swing')} style={{ width: 130 }}
                    onChange={e => store.updateObstruction(obs.id, { gateType: e.target.value })}>
                    <option value="panel_door">Modern Panel Door</option>
                    <option value="glass_door">Glass Entrance</option>
                    <option value="swing">Swing Fence</option>
                    <option value="sliding">Sliding Fence</option>
                    <option value="barrier">Boom Barrier</option>
                    <option value="industrial">Industrial Fence</option>
                  </select>
                </div>
              )}
              {obs.type === 'road' && (
                <div className="panel-field-row">
                  <span className="panel-label">Road Lanes</span>
                  <select className="panel-input-sm" value={obs.roadLanes || 2} style={{ width: 110 }}
                    onChange={e => store.updateObstruction(obs.id, { roadLanes: Number(e.target.value) })}>
                    <option value={1}>1 Lane (Driveway)</option>
                    <option value={2}>2 Lanes (Standard)</option>
                    <option value={4}>4 Lanes (Highway)</option>
                  </select>
                </div>
              )}
            </>
          );
        })()}
      </div>
      <div className="panel-section">
        <button className="panel-btn panel-btn-primary"
          onClick={() => store.updateObstruction(obs.id, {})} >Update</button>
        <button className="panel-btn panel-btn-danger" style={{ marginTop: 8 }}
          onClick={() => store.deleteObstruction(obs.id)}>🗑 Delete</button>
      </div>
    </div>
  );
}

// ─── Tree Panel ──────────────────────────────────────────────────────────────

function TreePanel({ obs }: { obs: DesignObstruction }) {
  const store = useDesignStore();

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Tree</div>
        <div className="panel-field-row">
          <span className="panel-label">Type</span>
          <select 
            className="panel-input-sm" 
            style={{ width: 120 }}
            value={obs.treeModel || 'ficus'} 
            onChange={e => store.updateObstruction(obs.id, { treeModel: e.target.value as any })}
          >
            {TREE_MODELS.map(m => (
              <option key={m.type} value={m.type}>{m.icon} {m.label}</option>
            ))}
          </select>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Trunk Height (m)</span>
          <input type="number" className="panel-input-sm" step={0.5} value={obs.trunkHeight || 3}
            onChange={e => {
              const val = parseFloat(e.target.value);
              if (!isNaN(val) && val >= 0) store.updateObstruction(obs.id, { trunkHeight: val });
            }} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Crown Height (m)</span>
          <input type="number" className="panel-input-sm" step={0.5} value={obs.crownHeight || 4}
            onChange={e => {
              const val = parseFloat(e.target.value);
              if (!isNaN(val) && val >= 0) store.updateObstruction(obs.id, { crownHeight: val });
            }} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Crown Radius (m)</span>
          <input type="number" className="panel-input-sm" step={0.5} value={obs.crownRadius || 2.5}
            onChange={e => {
              const val = parseFloat(e.target.value);
              if (!isNaN(val) && val > 0) store.updateObstruction(obs.id, { crownRadius: val });
            }} />
        </div>
      </div>

      <div className="panel-section">
        <button className="panel-btn panel-btn-primary"
          onClick={() => store.updateObstruction(obs.id, {})}>Update</button>
        <button className="panel-btn panel-btn-danger" style={{ marginTop: 8 }}
          onClick={() => store.deleteObstruction(obs.id)}>🗑 Delete</button>
      </div>
    </div>
  );
}

// ─── Sub-Array Panel ─────────────────────────────────────────────────────────

function SubArrayPanel({ subArray }: { subArray: DesignSubArray }) {
  const store = useDesignStore();
  const spec = MODULE_DATABASE.find(m => m.id === subArray.moduleSpecId);
  const [moduleSelectorOpen, setModuleSelectorOpen] = useState(false);

  const handleUpdate = (updates: Partial<DesignSubArray>) => {
    store.updateSubArray(subArray.id, updates);
  };

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Sub-Array — {subArray.modules.length} modules</div>

        <div className="panel-field">
          <span className="panel-label">Module</span>
          <button className="module-select-trigger" onClick={() => setModuleSelectorOpen(true)}>
            <span className="module-select-trigger-text">
              {spec ? `${spec.brand} ${spec.model}` : 'Select a module'}
            </span>
            <span className="module-select-trigger-watt">{spec ? `${spec.wattage} W` : ''}</span>
          </button>
        </div>

        {spec && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, fontSize: 11, color: '#64748b', marginBottom: 6 }}>
              <div>{spec.wattage}W</div>
              <div>{spec.lengthMm}×{spec.widthMm}</div>
              <div>{(spec.efficiency * 100).toFixed(1)}%</div>
            </div>
            {(spec.cellType || spec.datasheetUrl) && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: '#64748b', marginBottom: 12 }}>
                <span>{spec.cellType || ''}</span>
                {spec.datasheetUrl && (
                  <a href={spec.datasheetUrl} target="_blank" rel="noopener noreferrer"
                    style={{ color: '#f8fafc', textDecoration: 'none' }}>Datasheet</a>
                )}
              </div>
            )}
            <button className="panel-btn" style={{ background: '#374151', color: '#fff', border: 'none', width: '100%', marginBottom: 12 }}
              onClick={() => {
                const pmod = {
                  id: spec.id,
                  manufacturer: spec.brand || 'Generic',
                  model: spec.model || 'Module',
                  technology: 'mono-Si' as any,
                  cellsCount: 72,
                  pmpStcW: spec.wattage,
                  vocStcV: spec.voc || 48.5,
                  iscStcA: spec.isc || 13.2,
                  vmpStcV: spec.vmpp || 40.2,
                  impStcA: spec.impp || 12.4,
                  tempCoeffPmpPctPerC: (spec.tempCoeffPmax ?? -0.0035) * 100,
                  tempCoeffVocPctPerC: (spec.tempCoeffVoc ?? -0.0028) * 100,
                  tempCoeffIscPctPerC: 0.048,
                  lengthMm: spec.lengthMm || 2094,
                  widthMm: spec.widthMm || 1038,
                  weightKg: spec.weightKg || 24.5,
                  bifacialityFactor: spec.bifacialityFactor || 0.70,
                };
                const fileText = exportPanFile(pmod);
                const blob = new Blob([fileText], { type: 'text/plain;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = `${spec.model.replace(/\s+/g, '_')}.PAN`;
                link.click();
                URL.revokeObjectURL(url);
              }}>
              📥 Download PVsyst .PAN File
            </button>
          </>
        )}
      </div>

      {moduleSelectorOpen && (
        <ModuleSelectorModal
          currentId={subArray.moduleSpecId}
          category={store.projectConfig?.type}
          onSelect={id => handleUpdate({ moduleSpecId: id })}
          onClose={() => setModuleSelectorOpen(false)}
        />
      )}

      <div className="panel-section">
        <div className="panel-section-title">Configuration</div>
        <div className="panel-field">
          <span className="panel-label">Template</span>
          <select className="panel-select" value={subArray.templateType}
            onChange={e => handleUpdate({ templateType: e.target.value as any })}>
            <option value="tilted_mount">Flat Roof</option>
            <option value="roof_mount">Pitched Roof</option>
            <option value="ew_tracking">E-W Tracking</option>
            <option value="ground_mount">Ground Mount</option>
          </select>
        </div>

        <div className="panel-field-row">
          <span className="panel-label">Tilt (°)</span>
          <input type="number" className="panel-input-sm" min={0} max={90} value={subArray.tilt}
            onChange={e => handleUpdate({ tilt: Number(e.target.value) })} />
        </div>

        <div className="panel-field">
          <span className="panel-label">Azimuth</span>
          <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
            {[{ label: 'N', deg: 0 }, { label: 'E', deg: 90 }, { label: 'S', deg: 180 }, { label: 'W', deg: 270 }].map(a => (
              <button key={a.label} className={`quick-az-btn ${subArray.azimuth === a.deg ? 'active' : ''}`}
                onClick={() => handleUpdate({ azimuth: a.deg })}>{a.label}</button>
            ))}
          </div>
          <input type="number" className="panel-input-sm" value={subArray.azimuth} min={0} max={360}
            onChange={e => handleUpdate({ azimuth: Number(e.target.value) })} style={{ width: '100%' }} />
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Table</div>
        <div className="panel-field-row">
          <span className="panel-label">Rows × Cols</span>
          <div style={{ display: 'flex', gap: 4 }}>
            <input type="number" className="panel-input-sm" style={{ width: 45 }} min={1} max={10}
              value={subArray.tableRows} onChange={e => handleUpdate({ tableRows: Number(e.target.value) })} />
            <span style={{ color: '#64748b' }}>×</span>
            <input type="number" className="panel-input-sm" style={{ width: 45 }} min={1} max={20}
              value={subArray.tableCols} onChange={e => handleUpdate({ tableCols: Number(e.target.value) })} />
          </div>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Table Spacing (m)</span>
          <input type="number" className="panel-input-sm" step={0.1} value={subArray.tableSpacing}
            onChange={e => handleUpdate({ tableSpacing: Number(e.target.value) })} />
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Spacing</div>
        <div className="panel-field-row">
          <span className="panel-label">Orientation</span>
          <div style={{ display: 'flex', gap: 4 }}>
            {(['portrait', 'landscape'] as const).map(o => (
              <button key={o} className={`quick-az-btn ${subArray.orientation === o ? 'active' : ''}`}
                onClick={() => handleUpdate({ orientation: o })}>{o === 'portrait' ? '▯' : '▭'}</button>
            ))}
          </div>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Mount Height (m)</span>
          <input type="number" className="panel-input-sm" step={0.05} value={subArray.mountHeight}
            onChange={e => handleUpdate({ mountHeight: Number(e.target.value) })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">V-Spacing (m)</span>
          <input type="number" className="panel-input-sm" step={0.01} value={subArray.vSpacing}
            onChange={e => handleUpdate({ vSpacing: Number(e.target.value) })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">H-Spacing (m)</span>
          <input type="number" className="panel-input-sm" step={0.01} value={subArray.hSpacing}
            onChange={e => handleUpdate({ hSpacing: Number(e.target.value) })} />
        </div>

        <div className="panel-field">
          <div className="panel-field-row" style={{ marginBottom: 4 }}>
            <span className="panel-label">Row Spacing</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {(['auto', 'manual'] as const).map(mode => (
                <button key={mode} className={`quick-az-btn ${subArray.rowSpacingMode === mode ? 'active' : ''}`}
                  onClick={() => handleUpdate({ rowSpacingMode: mode })}>{mode}</button>
              ))}
            </div>
          </div>
          {subArray.rowSpacingMode === 'auto' ? (
            <div style={{ fontSize: 11, color: '#64748b' }}>
              Auto: {shadowFreeRowSpacing(spec ? spec.lengthMm / 1000 : 2.27, subArray.tilt, store.latitude).toFixed(2)}m
            </div>
          ) : (
            <input type="number" className="panel-input" step={0.1} value={subArray.rowSpacing}
              onChange={e => handleUpdate({ rowSpacing: Number(e.target.value) })} />
          )}
        </div>
      </div>

      <MountingStructurePanel subArray={subArray} />

      <div className="panel-section">
        <button className="panel-btn panel-btn-primary" onClick={() => handleUpdate({})}>Update</button>
        {store.solarAccessRun && (
          <button className="panel-btn panel-btn-success" style={{ marginTop: 8 }}>
            ⚡ Optimize
          </button>
        )}
        <button className="panel-btn panel-btn-danger" style={{ marginTop: 8 }}
          onClick={() => store.deleteSubArray(subArray.id)}>🗑 Delete Sub-Array</button>
      </div>
    </div>
  );
}

// ─── Module Panel (Single Panel Selected) ────────────────────────────────────

function ModulePanel({ module, subArray }: { module: DesignModule, subArray: DesignSubArray }) {
  const store = useDesignStore();
  const defaultSpecId = store.projectConfig?.defaultModuleId || MODULE_DATABASE[0].id;
  const spec = MODULE_DATABASE.find(m => m.id === subArray.moduleSpecId) || MODULE_DATABASE.find(m => m.id === defaultSpecId) || MODULE_DATABASE[0];
  
  const estimatedGen = spec.wattage * 1.35 * (module.solarAccess !== undefined ? module.solarAccess : 1); // rough estimate per year
  
  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Single Panel Details</div>
        <div className="panel-field-row">
          <span className="panel-label">Model</span>
          <span style={{ fontWeight: 600, fontSize: 12 }}>{spec.brand} {spec.model}</span>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Wattage</span>
          <span style={{ fontWeight: 600 }}>{spec.wattage} Wp</span>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Position</span>
          <span>Row {module.row}, Col {module.col}</span>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Performance</div>
        <div className="panel-field-row">
          <span className="panel-label">Solar Access</span>
          {module.solarAccess !== undefined ? (
            <span style={{ fontWeight: 600, color: module.solarAccess > 0.8 ? '#10b981' : '#ef4444' }}>
              {(module.solarAccess * 100).toFixed(1)}%
            </span>
          ) : (
            <span style={{ color: '#94a3b8' }}>Not Computed</span>
          )}
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Est. Generation</span>
          <span>{(estimatedGen).toFixed(1)} kWh/yr</span>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Diagnostics</div>
        <div className="panel-field-row">
          <span className="panel-label">Panel ID</span>
          <span style={{ fontSize: 11, fontFamily: 'monospace', color: '#64748b' }}>{module.id.slice(0, 8)}</span>
        </div>
        <div className="panel-field-row">
          <span className="panel-label">State</span>
          <span style={{ fontSize: 11, color: module.active !== false ? '#10b981' : '#ef4444' }}>{module.active !== false ? 'Active' : 'Disabled'}</span>
        </div>
      </div>

      <div className="panel-section">
        <button className="panel-btn" style={{ background: '#3b82f6', border: 'none', color: '#fff' }}
          onClick={() => store.selectObjects(subArray.modules.map(m => m.id), 'module')}>
          View Sub-Array BOM
        </button>
        <button className="panel-btn panel-btn-danger" style={{ marginTop: 8 }}
          onClick={() => store.deleteModules([module.id])}>
          🗑 Delete Panel
        </button>
      </div>
    </div>
  );
}

function MountingStructurePanel({ subArray }: { subArray: DesignSubArray }) {
  const store = useDesignStore();
  const spec = MODULE_DATABASE.find(m => m.id === subArray.moduleSpecId);
  const siteLat = store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude;
  const siteLng = store.locationData?.lng ?? store.projectOrigin?.lng;
  // Pass the parent roof so the displayed config matches what the BOM engine
  // resolves (carport/bike-shelter roofs force the flush_roof structure type).
  const parentRoof = store.roofs.find((r: any) => r.id === subArray.roofId);
  const config = resolveMountingConfig(subArray, { lat: siteLat, lng: siteLng }, parentRoof);
  const assembly = useMemo(() => {
    const roof = store.roofs.find(r => r.id === subArray.roofId);
    if (!spec) return null;
    const baseElevationM = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : 0;
    const terrain = store.siteTerrain?.slopePercent > 0 ? store.siteTerrain : undefined;
    const terrainSampler = store.demSurface ? (x: number, z: number) => store.demSurface.elevationAt(x, z) : undefined;
    return generateStructure({ subArray, moduleSpec: spec, pxPerMeter: store.pxPerMeter, baseElevationM, siteLat, siteLng, roof, terrain, terrainSampler });
  }, [spec, store.roofs, store.pxPerMeter, subArray, siteLat, siteLng, store.siteTerrain, store.demSurface]);
  const bom = store.bomResults[subArray.id] || assembly?.bom || [];
  const structReport = assembly?.structuralReport;

  const updateConfig = (updates: Partial<MountingConfig>) => {
    store.setSubArrayMounting(subArray.id, updates);
  };

  const updateStructureType = (structureType: MountingStructureType) => {
    const defaults = DEFAULT_MOUNTING_CONFIGS[structureType];
    const newTilt = (structureType === 'flush_roof' || structureType === 'east_west' || structureType === 'sat_single_axis') ? 0 : (subArray.tilt === 0 ? 15 : subArray.tilt);
    store.updateSubArray(subArray.id, {
      tilt: newTilt,
      mountHeight: defaults.groundClearanceM,
      mountingConfig: { ...config, ...defaults, structureType }
    });
  };

  const groupedBOM = groupBOM(bom);

  // Derive the effective "surface type" from the roof:
  //   - roofShape === 'gable' OR templateType === 'roof_mount'  → pitched
  //   - templateType === 'ground_mount'                         → ground
  //   - everything else (tilted_mount, ew_tracking, flat)       → flat
  const surfaceType: 'flat' | 'pitched' | 'ground' = useMemo(() => {
    if (subArray.templateType === 'ground_mount') return 'ground';
    if (parentRoof?.roofShape === 'gable' || subArray.templateType === 'roof_mount') return 'pitched';
    return 'flat';
  }, [subArray.templateType, parentRoof?.roofShape]);

  const allowedMountingTypes = useMemo(() => {
    switch (surfaceType) {
      case 'pitched':
        // Flush ✅  |  Elevated ✅ (if design allows)  |  rest ❌
        return ['flush_roof', 'elevated_roof'];
      case 'ground':
        // Fixed Tilt Single ✅ | Fixed Tilt Double ✅ | Tracker ✅ | E-W sometimes ✅ | Ballasted (rare)
        return ['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'ballasted_roof', 'sat_single_axis'];
      case 'flat':
      default:
        // Elevated ✅ | E-W ✅ | Ballasted ✅
        return ['elevated_roof', 'east_west', 'ballasted_roof'];
    }
  }, [surfaceType]);

  // Auto-correct structureType if it's now incompatible
  useEffect(() => {
    if (config.structureType && !allowedMountingTypes.includes(config.structureType)) {
      updateStructureType(allowedMountingTypes[0] as MountingStructureType);
    }
  }, [allowedMountingTypes]);
  const filteredMountingTypes = MOUNTING_TYPES.filter(t => allowedMountingTypes.includes(t.value));

  const surfaceLabel: Record<typeof surfaceType, string> = {
    flat: 'Flat Roof',
    pitched: 'Pitched Roof',
    ground: 'Ground Mount',
  };

  return (
    <>
      <div className="panel-section">
        <div className="panel-section-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          Mounting Structure
          <span style={{
            fontSize: 10, padding: '2px 7px', borderRadius: 4,
            background: surfaceType === 'pitched' ? '#1d4ed822' : surfaceType === 'ground' ? '#14532d22' : '#78350f22',
            color: surfaceType === 'pitched' ? '#404040' : surfaceType === 'ground' ? '#4ade80' : '#fbbf24',
            border: `1px solid ${surfaceType === 'pitched' ? '#1d4ed840' : surfaceType === 'ground' ? '#14532d40' : '#92400e40'}`,
            fontWeight: 600, letterSpacing: '0.02em',
          }}>{surfaceLabel[surfaceType]}</span>
        </div>
        <div className="panel-field">
          <span className="panel-label">Type</span>
          <select className="panel-select" value={config.structureType}
            onChange={e => updateStructureType(e.target.value as MountingStructureType)}>
            {filteredMountingTypes.map(type => (
              <option key={type.value} value={type.value}>{type.icon} {type.label}</option>
            ))}
          </select>
        </div>
        {surfaceType === 'pitched' && config.structureType === 'elevated_roof' && (
          <div style={{ fontSize: 11, color: '#f59e0b', marginTop: 2, paddingLeft: 2 }}>
            ⚠ Elevated on pitched — verify clearance with structural designer
          </div>
        )}

        <div className="panel-section-title" style={{ marginTop: 12 }}>Wind Load (IS 875 Part 3)</div>
        <div className="panel-field-row">
          <span className="panel-label">Wind Zone</span>
          <span style={{ fontSize: 11, color: '#e5e5e5', fontWeight: 600 }}>
            Zone {config.windZone}
            {config.basicWindSpeedMs ? ` · ${config.basicWindSpeedMs} m/s` : ''}
          </span>
        </div>
        {store.weatherData.windZoneReference && (
          <div style={{ fontSize: 10, color: '#737373', paddingLeft: 2, marginTop: -2 }}>
            from {store.weatherData.windZoneReference} (site location)
          </div>
        )}
        {structReport && (
          <>
            <div className="panel-field-row">
              <span className="panel-label">Design Vz / pz</span>
              <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                {structReport.designWindSpeedMs} m/s · {(structReport.designWindPressurePa / 1000).toFixed(2)} kPa
              </span>
            </div>
            <div style={{ fontSize: 10, color: '#737373', paddingLeft: 2 }}>
              k1={structReport.k1} · k2={structReport.k2.toFixed(2)} · k3={structReport.k3} · Cp={structReport.cpNet}
            </div>
            <div className="panel-field-row">
              <span className="panel-label">Uplift / support</span>
              <span style={{ fontSize: 11, color: '#e5e5e5' }}>{structReport.upliftPerSupportKN} kN</span>
            </div>
            {structReport.seismic && (
              <>
                <div className="panel-field-row">
                  <span className="panel-label">Seismic (IS 1893)</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                    Zone {structReport.seismic.zone} · Ah={structReport.seismic.Ah}
                  </span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Governing lateral</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: structReport.seismic.governs === 'seismic' ? '#f59e0b' : '#4ade80' }}>
                    {structReport.seismic.governs.toUpperCase()}
                  </span>
                </div>
              </>
            )}

            <div
              style={{
                marginTop: 10,
                background: '#131824',
                border: '1px solid #3b82f666',
                borderRadius: 8,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: '#60a5fa' }}>⛈️ Thunderstorm & Aero-Uplift Lab</span>
                <span style={{ fontSize: 10, color: '#94a3b8' }}>IS 875-3 Simulation</span>
              </div>
              <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.4 }}>
                Simulate extreme wind & rainfall to calculate critical lift-off speed (V<sub>crit</sub>) where array detaches from roof.
              </div>
              <button
                onClick={() => {
                  store.setViewMode('3d');
                  store.setThunderstormSim({ enabled: true, autoSurge: false });
                }}
                style={{
                  background: '#2563eb',
                  border: 'none',
                  borderRadius: 6,
                  padding: '6px 10px',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  marginTop: 4,
                }}
              >
                Launch 3D Thunderstorm Animation →
              </button>
            </div>

            <div className="panel-section-title" style={{ marginTop: 12 }}>Member Checks (IS 800)</div>
            {structReport.checks.map((c, i) => (
              <div key={i} className="panel-field-row" style={{ alignItems: 'center' }}>
                <span className="panel-label" style={{ textTransform: 'capitalize' }}>
                  {c.role} · {c.check}{c.upsized ? ' ↑' : ''}
                </span>
                <span style={{
                  fontSize: 11, fontWeight: 600,
                  color: c.status === 'PASS' ? '#4ade80' : '#ef4444',
                }}>
                  {Math.round(c.utilization * 100)}% {c.status}
                </span>
              </div>
            ))}
            {structReport.snowCases && structReport.snowCases.some(c => c.pressurePa > 0) && (
              <>
                <div className="panel-section-title" style={{ marginTop: 12 }}>Snow Load Cases</div>
                {structReport.snowCases.map(c => (
                  <div key={c.name} className="panel-field-row">
                    <span className="panel-label" style={{ textTransform: 'capitalize' }}>{c.name.replaceAll('_', ' ')}</span>
                    <span style={{ fontSize: 11, color: c.governing ? '#f59e0b' : '#e5e5e5' }}>
                      {(c.pressurePa / 1000).toFixed(2)} kPa{c.governing ? ' GOV' : ''}
                    </span>
                  </div>
                ))}
              </>
            )}
            {structReport.thermalExpansion && (
              <div className="panel-field-row">
                <span className="panel-label">Thermal joints / movement</span>
                <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                  {structReport.thermalExpansion.expansionJointCount} / {structReport.thermalExpansion.movementMm}mm
                </span>
              </div>
            )}
            {structReport.terrain && (
              <>
                <div className="panel-section-title" style={{ marginTop: 12 }}>Terrain (Pile Schedule)</div>
                <div className="panel-field-row">
                  <span className="panel-label">Slope</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>{structReport.terrain.slopePercent}% @ {structReport.terrain.slopeAzimuthDeg}°</span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Pile length</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>{structReport.terrain.minPileLengthM}–{structReport.terrain.maxPileLengthM}m (avg {structReport.terrain.avgPileLengthM})</span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Cut/fill est.</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>{structReport.terrain.cutFillVolumeM3} m³</span>
                </div>
              </>
            )}
            {structReport.geotechnical && (
              <>
                <div className="panel-section-title" style={{ marginTop: 12 }}>Geotechnical</div>
                <div className="panel-field-row">
                  <span className="panel-label">Capacity status</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: structReport.geotechnical.status === 'PASS' ? '#4ade80' : '#ef4444' }}>
                    {structReport.geotechnical.governing.toUpperCase()} {structReport.geotechnical.status}
                  </span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Allow. uplift / lateral</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                    {structReport.geotechnical.allowableUpliftKN} / {structReport.geotechnical.allowableLateralKN} kN
                  </span>
                </div>
                {structReport.geotechnical.settlementMm !== undefined && (
                  <div className="panel-field-row">
                    <span className="panel-label">Settlement</span>
                    <span style={{ fontSize: 11, color: '#e5e5e5' }}>{structReport.geotechnical.settlementMm} mm</span>
                  </div>
                )}
              </>
            )}
            {structReport.trackerDynamics && (
              <>
                <div className="panel-section-title" style={{ marginTop: 12 }}>Tracker Dynamics</div>
                <div className="panel-field-row">
                  <span className="panel-label">Bending / torsion</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                    {structReport.trackerDynamics.bendingFrequencyHz} / {structReport.trackerDynamics.torsionalFrequencyHz} Hz
                  </span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Aeroelastic status</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: structReport.trackerDynamics.status === 'PASS' ? '#4ade80' : '#ef4444' }}>
                    {structReport.trackerDynamics.governing.replace('_', ' ').toUpperCase()} {structReport.trackerDynamics.status}
                  </span>
                </div>
                <div className="panel-field-row">
                  <span className="panel-label">Bearing / drive fatigue</span>
                  <span style={{ fontSize: 11, color: '#e5e5e5' }}>
                    {Math.round(structReport.trackerDynamics.bearingFatigueUtilization * 100)}% / {Math.round(structReport.trackerDynamics.driveFatigueUtilization * 100)}%
                  </span>
                </div>
              </>
            )}
            {structReport.notes.map((n, i) => (
              <div key={i} style={{ fontSize: 10, color: '#f59e0b', paddingLeft: 2, marginTop: 4 }}>⚠ {n}</div>
            ))}
            <button className="panel-btn" style={{ width: '100%', marginTop: 10, background: '#0e7490', color: '#fff', border: 'none' }}
              onClick={() => openPrintableReport(buildCalcReportHtml(structReport, {
                projectName: (store.projectConfig as any)?.name,
                location: store.weatherData.windZoneReference || undefined,
                structureType: config.structureType,
              }))}>
              🖨 Print Calculation Report (PDF)
            </button>
          </>
        )}

        {assembly && spec && (
          <>
            <button className="panel-btn" style={{ width: '100%', marginTop: 8, background: '#4338ca', color: '#fff', border: 'none' }}
              onClick={() => openPrintableReport(buildFabricationDrawingSetHtml(assembly, config, spec, subArray, {
                projectName: (store.projectConfig as any)?.name,
                location: store.weatherData.windZoneReference || undefined,
              }))}>
              📐 Fabrication Drawing Set (PDF)
            </button>
            <button className="panel-btn" style={{ width: '100%', marginTop: 6, background: '#0d9488', color: '#fff', border: 'none' }}
              onClick={() => store.openInCadEditor(
                exportFabricationDrawingSetDxf(assembly, config, spec, subArray, { projectName: (store.projectConfig as any)?.name }),
                `${spec.model || 'mms'}-fabrication.dxf`,
              )}>
              ✏️ Edit Fabrication Set in CAD Editor (DXF)
            </button>
            <button className="panel-btn" style={{ width: '100%', marginTop: 6, background: '#334155', color: '#fff', border: 'none' }}
              onClick={() => downloadDxf(
                exportFabricationDrawingSetDxf(assembly, config, spec, subArray, { projectName: (store.projectConfig as any)?.name }),
                `fabrication-${config.structureType}.dxf`,
              )}>
              ⬇ Download Fabrication Set (DXF)
            </button>
          </>
        )}

        <div className="panel-section-title" style={{ marginTop: 12 }}>Geometry</div>
        <NumberField label="Tilt (deg)" value={config.tilt} min={0} max={90} step={1}
          onChange={tilt => updateConfig({ tilt })} />
        <NumberField label="Azimuth" value={config.azimuth} min={0} max={360} step={1}
          onChange={azimuth => updateConfig({ azimuth })} />
        <NumberField label="Ground clear. (m)" value={config.groundClearanceM} min={0} step={0.05}
          onChange={groundClearanceM => updateConfig({ groundClearanceM })} />
        <NumberField label="Leg spacing (m)" value={config.legSpacingM} min={0.5} step={0.1}
          onChange={legSpacingM => updateConfig({ legSpacingM })} />
        <div className="panel-section-title" style={{ marginTop: 12 }}>Snow &amp; Thermal</div>
        <NumberField label="Snow load (kPa)" value={config.snowLoadKPa} min={0} step={0.1}
          onChange={snowLoadKPa => updateConfig({ snowLoadKPa })} />
        <NumberField label="Drift factor" value={config.snowDriftFactor ?? 2} min={1} max={5} step={0.1}
          onChange={snowDriftFactor => updateConfig({ snowDriftFactor })} />
        <NumberField label="Snow imbalance" value={config.unbalancedSnowFactor ?? 0.5} min={0} max={0.9} step={0.1}
          onChange={unbalancedSnowFactor => updateConfig({ unbalancedSnowFactor })} />
        <NumberField label="Temperature range (C)" value={config.temperatureRangeC ?? 60} min={0} max={120} step={5}
          onChange={temperatureRangeC => updateConfig({ temperatureRangeC })} />
        <NumberField label="Max rail segment (m)" value={config.maxExpansionLengthM ?? (config.material === 'aluminum' ? 24 : 30)} min={5} max={60} step={1}
          onChange={maxExpansionLengthM => updateConfig({ maxExpansionLengthM })} />
        {config.structureType === 'east_west' && (
          <NumberField label="E-W tilt (deg)" value={config.ewTiltDeg ?? 10} min={0} max={30} step={1}
            onChange={ewTiltDeg => updateConfig({ ewTiltDeg })} />
        )}
        {config.structureType === 'sat_single_axis' && (
          <>
            <NumberField label="Drive aisle (m)" value={config.driveAisleWidthM ?? 1} min={0} step={0.1}
              onChange={driveAisleWidthM => updateConfig({ driveAisleWidthM })} />
            <div className="panel-section-title" style={{ marginTop: 12 }}>Tracker Stow &amp; Fatigue</div>
            <NumberField label="Tracker angle (deg)" value={config.trackerRotationDeg ?? 0} min={-60} max={60} step={1}
              onChange={trackerRotationDeg => updateConfig({ trackerRotationDeg })} />
            <NumberField label="Stow angle (deg)" value={config.trackerStowAngleDeg ?? 0} min={-60} max={60} step={1}
              onChange={trackerStowAngleDeg => updateConfig({ trackerStowAngleDeg })} />
            <NumberField label="Damping ratio" value={config.trackerDampingRatio ?? 0.02} min={0.005} max={0.2} step={0.005}
              onChange={trackerDampingRatio => updateConfig({ trackerDampingRatio })} />
            <NumberField label="Cycles / day" value={config.trackerFatigueCyclesPerDay ?? 2} min={0.1} max={20} step={0.5}
              onChange={trackerFatigueCyclesPerDay => updateConfig({ trackerFatigueCyclesPerDay })} />
            <NumberField label="Bearing rating (kNm)" value={config.bearingRatedTorqueKNm ?? 12} min={0.1} step={1}
              onChange={bearingRatedTorqueKNm => updateConfig({ bearingRatedTorqueKNm })} />
            <NumberField label="Drive rating (kNm)" value={config.driveRatedTorqueKNm ?? 35} min={0.1} step={1}
              onChange={driveRatedTorqueKNm => updateConfig({ driveRatedTorqueKNm })} />
          </>
        )}

        <div className="panel-section-title" style={{ marginTop: 12 }}>Foundation</div>
        <div className="panel-field-row">
          <span className="panel-label">Type</span>
          <select className="panel-select" style={{ width: 135 }} value={config.foundationType}
            onChange={e => updateConfig({ foundationType: e.target.value as FoundationType })}>
            {FOUNDATION_TYPES.map(type => <option key={type} value={type}>{labelize(type)}</option>)}
          </select>
        </div>
        <NumberField label="Depth (m)" value={config.foundationDepthM} min={0} step={0.1}
          onChange={foundationDepthM => updateConfig({ foundationDepthM })} />
        {['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis'].includes(config.structureType) && (
          <SoilProfileEditor
            profile={config.soilProfile}
            onChange={soilProfile => updateConfig({ soilProfile })}
          />
        )}
        {['fixed_tilt_single', 'fixed_tilt_double', 'east_west', 'sat_single_axis'].includes(config.structureType) && (
          <>
            {store.demInfo ? (
              <div className="panel-field-row" style={{ alignItems: 'center' }}>
                <span className="panel-label">DEM surface</span>
                <span style={{ fontSize: 11, color: '#4ade80' }}>
                  {store.demInfo.sampleCount} pts · {store.demInfo.reliefM}m
                  <button onClick={() => store.clearDEM()} style={{ marginLeft: 6, background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: 11 }}>✕</button>
                </span>
              </div>
            ) : (
              <>
                <NumberField label="Site slope (%)" value={store.siteTerrain.slopePercent} min={0} max={40} step={0.5}
                  onChange={slopePercent => store.setSiteTerrain({ slopePercent })} />
                {store.siteTerrain.slopePercent > 0 && (
                  <NumberField label="Slope dir (°)" value={store.siteTerrain.slopeAzimuthDeg} min={0} max={360} step={5}
                    onChange={slopeAzimuthDeg => store.setSiteTerrain({ slopeAzimuthDeg })} />
                )}
              </>
            )}
            <label className="panel-btn" style={{ display: 'block', textAlign: 'center', cursor: 'pointer', marginTop: 6, fontSize: 11 }}>
              {store.demInfo ? 'Replace' : 'Import'} DEM / elevation CSV
              <input type="file" accept=".csv,.txt,.xyz" style={{ display: 'none' }}
                onChange={async e => {
                  const f = e.target.files?.[0];
                  if (f) { const r = store.importDEM(await f.text(), f.name); if (!r.ok) alert(r.message); }
                  e.target.value = '';
                }} />
            </label>
          </>
        )}

        <div className="panel-section-title" style={{ marginTop: 12 }}>Profiles & Components</div>
        {Object.entries(DEFAULT_COMPONENT_CONFIG[config.structureType] || {}).map(([role, defaultConf]) => {
          const conf = config.components?.[role] || defaultConf;
          const isOverridden = !!config.components?.[role];
          const presetList = defaultConf.profile === 'c_channel' ? C_CHANNEL_PRESETS 
            : defaultConf.profile === 'hat_channel' ? HAT_CHANNEL_PRESETS
            : defaultConf.profile === 'shs' ? SHS_PRESETS
            : defaultConf.profile === 'chs' ? CHS_PRESETS
            : L_ANGLE_PRESETS;
            
          return (
            <div key={role} style={{ marginBottom: 12, padding: 8, background: '#1e293b', borderRadius: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: '#e2e8f0', textTransform: 'capitalize' }}>{role.replace('_', ' ')}</span>
                {isOverridden && <span style={{ fontSize: 9, background: '#3b82f6', color: '#fff', padding: '2px 4px', borderRadius: 2 }}>{conf.source}</span>}
              </div>
              
              <div className="panel-field-row">
                <select className="panel-select" style={{ width: '100%', marginBottom: 4 }} value={isOverridden ? conf.source === 'manufacturer_override' ? 'manufacturer_override' : conf.source === 'custom' ? 'custom' : (conf as any).label : (defaultConf as any).label}
                  onChange={e => {
                    const val = e.target.value;
                    const newComps = { ...(config.components || {}) };
                    if (val === 'custom') {
                      newComps[role] = { ...conf, source: 'custom' };
                    } else if (val === 'manufacturer_override') {
                      newComps[role] = { ...conf, source: 'manufacturer_override', manufacturerKgPerM: conf.manufacturerKgPerM || 1.0 };
                    } else if (val === 'default') {
                      delete newComps[role];
                    } else {
                      const found = presetList.find(p => p.label === val);
                      if (found) newComps[role] = { ...found, source: 'preset' };
                    }
                    updateConfig({ components: newComps });
                  }}>
                  <option value="default">Default ({ (defaultConf as any).label.split(' — ')[0] })</option>
                  <optgroup label="Presets">
                    {presetList.filter(p => p.source === 'preset').map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
                  </optgroup>
                  <option value="custom">Custom Dimensions...</option>
                  <option value="manufacturer_override">Manufacturer Datasheet (kg/m)...</option>
                </select>
              </div>
              
              {conf.source === 'manufacturer_override' && (
                <div className="panel-field-row">
                  <span className="panel-label">Weight (kg/m)</span>
                  <input type="number" className="panel-input" value={conf.manufacturerKgPerM || 0} step={0.1}
                    onChange={e => updateConfig({ components: { ...(config.components || {}), [role]: { ...conf, manufacturerKgPerM: Number(e.target.value) } } })} />
                </div>
              )}
              
              {conf.source === 'custom' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, marginTop: 4 }}>
                  {Object.keys(conf.dimensionsMm || {}).map(dim => (
                    <div key={dim} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 10, color: '#94a3b8', width: 30 }}>{dim.substring(0, 3)}</span>
                      <input type="number" className="panel-input-sm" style={{ width: 40 }} value={(conf.dimensionsMm as any)[dim]}
                        onChange={e => updateConfig({ components: { ...(config.components || {}), [role]: { ...conf, dimensionsMm: { ...conf.dimensionsMm, [dim]: Number(e.target.value) } } } })} />
                    </div>
                  ))}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ fontSize: 10, color: '#94a3b8', width: 30 }}>thk</span>
                    <input type="number" className="panel-input-sm" style={{ width: 40 }} value={conf.thicknessMm} step={0.1}
                      onChange={e => updateConfig({ components: { ...(config.components || {}), [role]: { ...conf, thicknessMm: Number(e.target.value) } } })} />
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className="layer-checkbox">
          <input id={`bracing-${subArray.id}`} type="checkbox" checked={config.bracingEnabled}
            onChange={e => updateConfig({ bracingEnabled: e.target.checked })} />
          <label htmlFor={`bracing-${subArray.id}`}>Bracing enabled</label>
        </div>
      </div>

      <div className="panel-section">
        <div className="panel-section-title">Live BOM</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {Object.entries(groupedBOM).map(([category, items]) => (
            <div key={category}>
              <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>
                {category}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 54px 38px', gap: 6, fontSize: 11, color: '#cbd5e1' }}>
                {items.map((item, index) => (
                  <div key={`${item.description}-${index}`} style={{ display: 'contents' }}>
                    <span title={item.notes}>{item.description}</span>
                    <span style={{ textAlign: 'right', fontWeight: 600 }}>{item.quantity.toFixed(item.unit === 'pcs' ? 0 : 1)}</span>
                    <span style={{ color: '#64748b' }}>{item.unit}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <button className="panel-btn" style={{ marginTop: 12 }} onClick={() => exportBOMCsv(subArray.id, bom)}>
          Export CSV
        </button>
      </div>
    </>
  );
}

function NumberField({ label, value, onChange, min, max, step }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number }) {
  return (
    <div className="panel-field-row">
      <span className="panel-label">{label}</span>
      <input type="number" className="panel-input-sm" min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))} />
    </div>
  );
}

function SoilProfileEditor({ profile, onChange }: { profile?: SoilProfile; onChange: (profile?: SoilProfile) => void }) {
  if (!profile) {
    return (
      <button
        className="panel-btn"
        style={{ width: '100%', marginTop: 8, fontSize: 11 }}
        onClick={() => onChange({ ...DEFAULT_SOIL_PROFILE, layers: DEFAULT_SOIL_PROFILE.layers.map(l => ({ ...l })) })}
      >
        Add Soil Profile
      </button>
    );
  }

  const updateLayer = (index: number, updates: Partial<SoilProfile['layers'][number]>) => {
    onChange({ ...profile, layers: profile.layers.map((layer, i) => i === index ? { ...layer, ...updates } : layer) });
  };
  const removeLayer = (index: number) => {
    const layers = profile.layers.filter((_, i) => i !== index);
    if (layers.length) onChange({ ...profile, layers });
  };

  return (
    <div style={{ marginTop: 10, padding: 8, border: '1px solid #334155', borderRadius: 5, background: '#0f172a' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontSize: 11, color: '#e2e8f0', fontWeight: 700 }}>Soil Profile</span>
        <button onClick={() => onChange(undefined)} style={{ background: 'none', border: 0, color: '#ef4444', cursor: 'pointer', fontSize: 10 }}>Remove</button>
      </div>
      <NumberField label="Water table (m)" value={profile.waterTableDepthM ?? 10} min={0} step={0.25}
        onChange={waterTableDepthM => onChange({ ...profile, waterTableDepthM })} />
      <NumberField label="Capacity FOS" value={profile.factorOfSafety ?? 2.5} min={1.5} max={5} step={0.1}
        onChange={factorOfSafety => onChange({ ...profile, factorOfSafety })} />

      {profile.layers.map((layer, index) => (
        <div key={layer.id} style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid #334155' }}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginBottom: 5 }}>
            <span style={{ color: '#94a3b8', fontSize: 10, width: 48 }}>Layer {index + 1}</span>
            <select className="panel-select" style={{ flex: 1 }} value={layer.type}
              onChange={e => updateLayer(index, { type: e.target.value as SoilType })}>
              {(['sand', 'clay', 'silt', 'gravel', 'fill', 'rock'] as SoilType[]).map(type => (
                <option key={type} value={type}>{labelize(type)}</option>
              ))}
            </select>
            {profile.layers.length > 1 && (
              <button onClick={() => removeLayer(index)} style={{ background: 'none', border: 0, color: '#ef4444', cursor: 'pointer' }}>x</button>
            )}
          </div>
          <NumberField label="Thickness (m)" value={layer.thicknessM} min={0.1} step={0.25}
            onChange={thicknessM => updateLayer(index, { thicknessM })} />
          <NumberField label="Unit wt. (kN/m3)" value={layer.unitWeightKNm3} min={10} max={28} step={0.5}
            onChange={unitWeightKNm3 => updateLayer(index, { unitWeightKNm3 })} />
          <NumberField label="SPT-N" value={layer.sptN ?? 10} min={0} max={100} step={1}
            onChange={sptN => updateLayer(index, { sptN })} />
          {(layer.type === 'clay' || layer.type === 'silt' || layer.type === 'fill') ? (
            <NumberField label="Cohesion cu (kPa)" value={layer.cohesionKPa ?? 25} min={0} step={5}
              onChange={cohesionKPa => updateLayer(index, { cohesionKPa })} />
          ) : (
            <NumberField label="Friction angle (deg)" value={layer.frictionAngleDeg ?? 30} min={15} max={45} step={1}
              onChange={frictionAngleDeg => updateLayer(index, { frictionAngleDeg })} />
          )}
        </div>
      ))}

      <button className="panel-btn" style={{ width: '100%', marginTop: 8, fontSize: 10 }} onClick={() => onChange({
        ...profile,
        layers: [...profile.layers, {
          id: `soil-${Date.now()}`, type: 'sand', thicknessM: 2,
          unitWeightKNm3: 18, sptN: 15, cohesionKPa: 0, frictionAngleDeg: 30,
        }],
      })}>+ Add Layer</button>
      <div style={{ marginTop: 6, fontSize: 9, color: '#64748b' }}>
        Preliminary alpha/beta pile and Terzaghi pad design. Verify with a site investigation.
      </div>
    </div>
  );
}

const MOUNTING_TYPES: { value: MountingStructureType; icon: string; label: string }[] = [
  { value: 'flush_roof', icon: 'FR', label: 'Flush rooftop' },
  { value: 'elevated_roof', icon: 'ER', label: 'Elevated rooftop' },
  { value: 'fixed_tilt_single', icon: 'S1', label: 'Fixed tilt single' },
  { value: 'fixed_tilt_double', icon: 'S2', label: 'Fixed tilt double' },
  { value: 'east_west', icon: 'EW', label: 'East-west' },
  { value: 'ballasted_roof', icon: 'BL', label: 'Ballasted' },
  { value: 'sat_single_axis', icon: 'SAT', label: 'Single-axis tracker' },
];

const FOUNDATION_TYPES: FoundationType[] = ['rcc_footing', 'pile', 'screw_pile', 'ballast', 'rock_anchor', 'l_foot', 'roof_hook'];

function groupBOM(bom: BOMItem[]): Record<string, BOMItem[]> {
  return bom.reduce<Record<string, BOMItem[]>>((groups, item) => {
    groups[item.category] = [...(groups[item.category] || []), item];
    return groups;
  }, {});
}

function labelize(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function exportBOMCsv(subArrayId: string, bom: BOMItem[]) {
  const header = ['Category', 'Description', 'Unit', 'Quantity', 'Unit Weight Kg', 'Total Weight Kg', 'Notes'];
  const rows = bom.map(item => [
    item.category,
    item.description,
    item.unit,
    String(item.quantity),
    item.unitWeightKg?.toString() || '',
    item.totalWeightKg?.toString() || '',
    item.notes || '',
  ]);
  const csv = [header, ...rows].map(row => row.map(csvEscape).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `bom-${subArrayId}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Export the whole project's structure as a 3D BIM model (IFC4 or 3D DXF). */
function exportBimFile(store: any, format: 'ifc' | 'dxf3d') {
  try {
    const siteLat = store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude;
    const siteLng = store.locationData?.lng ?? store.projectOrigin?.lng;
    // Merge every sub-array's structure into one world-coordinate assembly.
    const merged = { members: [] as any[], foundations: [] as any[], bom: [] };
    let text: string;

    for (const sa of store.subArrays) {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (!spec) continue;
      const roof = store.roofs.find((r: any) => r.id === sa.roofId);
      const baseElevationM = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : 0;
      const assembly = generateStructure({
        subArray: sa, moduleSpec: spec, pxPerMeter: store.pxPerMeter,
        baseElevationM, siteLat, siteLng, roof,
      });
      merged.members.push(...assembly.members);
      merged.foundations.push(...assembly.foundations);
    }

    if (merged.members.length === 0) { alert('Add panels before exporting a 3D model.'); return; }

    if (format === 'ifc') {
      text = exportStructureIfc(merged as any, {
        projectName: store.projectConfig?.name || 'Solar PV Project',
        siteName: store.weatherData?.windZoneReference || 'Site',
      });
    } else {
      text = exportStructure3DDxf({ assembly: merged as any });
    }

    const ext = format === 'ifc' ? 'ifc' : 'dxf';
    const mime = format === 'ifc' ? 'application/x-step' : 'application/dxf';
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = format === 'ifc' ? 'solar-structure-BIM.ifc' : 'solar-structure-3D.dxf';
    link.click();
    URL.revokeObjectURL(url);
  } catch (e: any) {
    alert('Error generating 3D model: ' + e.message);
    console.error(e);
  }
}

/** Assemble a DRCInput from the live design and show the rule-check report. */
function runProjectDRC(store: any) {
  const sa = store.subArrays[0];
  const spec = sa ? MODULE_DATABASE.find(m => m.id === sa.moduleSpecId) : null;
  if (!spec) { alert('Add panels before running the Design Rules Check.'); return; }

  const effectiveInverters = getEffectiveInverters(store.inverters || [], store.subArrays || [], store.projectConfig);
  const inv = effectiveInverters[0];
  const invSpec = (inv && INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId))
    || INVERTER_DATABASE[0];

  // Representative string length: longest configured string, else the
  // inverter's max-string count.
  const stringLens = effectiveInverters.flatMap((i: any) => (i.strings || []).map((s: any) => s.moduleIds?.length || 0));
  const nString = Math.max(...stringLens, 0) || invSpec.maxString || 14;

  const systemKw = store.subArrays.reduce((s: number, x: any) => {
    const m = MODULE_DATABASE.find(mm => mm.id === x.moduleSpecId);
    return m ? s + (x.modules.length * m.wattage) / 1000 : s;
  }, 0);
  const totalInvKw = getTotalInverterCapacityKw(effectiveInverters) || invSpec.capacityKw;

  // Cold-weather Voc (−10°C margin via temp coefficient) and hot-weather Vmp (+40°C).
  const vocCold = spec.voc * (1 + Math.abs(spec.tempCoeffVoc) * 35);
  const vmpHot = spec.vmpp * (1 - Math.abs(spec.tempCoeffVoc) * 40);

  const report = runDesignRulesCheck({
    systemVoltageDC: dcSystemVoltage(invSpec.maxInputVoltage),
    inverterMaxInputVoltageV: invSpec.maxInputVoltage,
    inverterMpptMinV: invSpec.minMpptVoltage ?? 200,
    inverterMpptMaxV: invSpec.maxMpptVoltage ?? invSpec.maxInputVoltage * 0.95,
    stringVocMaxV: nString * vocCold,
    stringVmpMinV: nString * vmpHot,
    stringVmpMaxV: nString * spec.vmpp,
    dcAcRatio: totalInvKw > 0 ? systemKw / totalInvKw : 1,
    maxVoltageDropPct: 2,
  });

  const lines = report.items.map(i => `${i.severity === 'error' ? '✗' : i.severity === 'warning' ? '⚠' : 'ℹ'} [${i.category}] ${i.message}${i.recommendation ? `\n   → ${i.recommendation}` : ''}`);
  alert(
    `DESIGN RULES CHECK — ${report.isValid ? 'PASS' : 'FAIL'}\n`
    + `${report.errorsCount} error(s), ${report.warningsCount} warning(s), ${report.infoCount} info\n`
    + `String: ${nString} × ${spec.model} on ${invSpec.model}\n\n`
    + (lines.length ? lines.join('\n') : 'All design rules satisfied.'),
  );
}

function downloadDxf(text: string, filename: string) {
  const blob = new Blob([text], { type: 'application/dxf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Collect the plain-data inputs the batch worker needs, one per sub-array. */
function collectFabricationItems(store: any): FabricationBatchItem[] {
  const items: FabricationBatchItem[] = [];
  for (const sa of store.subArrays) {
    const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
    if (!spec || !sa.modules?.length) continue;
    const roof = store.roofs.find((r: any) => r.id === sa.roofId);
    const siteLat = store.locationData?.lat ?? store.projectOrigin?.lat ?? store.latitude;
    const siteLng = store.locationData?.lng ?? store.projectOrigin?.lng;
    const baseElevationM = roof ? (roof.baseHeight || 0) + (roof.height ?? 3) + 0.2 : 0;
    items.push({ subArray: sa, moduleSpec: spec, roof, baseElevationM, siteLat, siteLng, pxPerMeter: store.pxPerMeter });
  }
  return items;
}

async function exportAllFabricationSets(store: any, format: 'pdf' | 'cad') {
  // The structural solve for every sub-array is CPU-bound, so it runs in a Web
  // Worker (FabricationBatch) — the click handler only gathers plain data.
  const items = collectFabricationItems(store);
  if (items.length === 0) { alert('No mounting sub-arrays to draw. Place some modules first.'); return; }
  const meta = { projectName: (store.projectConfig as any)?.name, location: store.weatherData?.windZoneReference || undefined };

  // For PDF the window must open synchronously inside the click gesture or
  // popup blockers will eat it — open a placeholder now, fill it when ready.
  let printWin: Window | null = null;
  if (format === 'pdf') {
    printWin = window.open('', '_blank');
    if (!printWin) { alert('Popup blocked — allow popups to print the drawing set.'); return; }
    printWin.document.write('<title>Fabrication Drawing Set</title><p style="font-family:sans-serif;padding:24px">Generating fabrication drawing set…</p>');
  }

  try {
    const result = await generateFabricationBatch({ items, meta, format });
    if (format === 'pdf' && printWin) {
      if (printWin.closed) return; // user gave up while generating
      printWin.document.open();
      printWin.document.write(result);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => { try { printWin!.print(); } catch { /* user can print manually */ } }, 400);
    } else {
      store.openInCadEditor(result, `${(store.projectConfig as any)?.name || 'project'}-fabrication.dxf`);
    }
  } catch (e: any) {
    printWin?.close();
    alert('Error generating fabrication drawings: ' + e.message);
    console.error(e);
  }
}

function exportLayoutDxfFile(store: any, fullSet: boolean) {
  try {
    const systemKwp = store.subArrays.reduce((sum: number, sa: any) => {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      return spec ? sum + (sa.modules.length * spec.wattage) / 1000 : sum;
    }, 0);
    const baseOpts = {
      pxPerMeter: store.pxPerMeter || 25,
      projectName: (store.projectConfig as any)?.name,
      systemKwp,
      getModuleSpec: (id: string) => MODULE_DATABASE.find(m => m.id === id),
    };

    let dxf: string;
    if (fullSet) {
      // Derive representative mounting geometry from the first subarray.
      const sa = store.subArrays[0];
      const spec = sa ? MODULE_DATABASE.find(m => m.id === sa.moduleSpecId) : null;
      const cfg = sa ? resolveMountingConfig(sa, { lat: store.latitude }, store.roofs.find((r: any) => r.id === sa.roofId)) : null;
      const modLenM = spec ? spec.lengthMm / 1000 : 2.278;
      const rows = sa?.tableRows || 2;
      dxf = exportDrawingSetDxf(store, {
        ...baseOpts,
        tiltDeg: cfg?.tilt ?? sa?.tilt ?? 15,
        groundClearanceM: cfg?.groundClearanceM ?? 0.8,
        moduleLengthM: modLenM,
        tableDepthM: rows * (modLenM + 0.02),
        structureType: cfg?.structureType ?? 'fixed_tilt_double',
        embedmentM: cfg?.foundationDepthM,
      });
    } else {
      dxf = exportLayoutDxf(store, baseOpts);
    }

    const blob = new Blob([dxf], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fullSet ? 'solar-drawing-set.dxf' : 'solar-layout-GA.dxf';
    link.click();
    URL.revokeObjectURL(url);
  } catch (e: any) {
    alert('Error generating DXF: ' + e.message);
    console.error(e);
  }
}

function exportGlobalBOMCsv(store: any) {
  try {
    const mergedBom = generateUnifiedProjectBOM(store);

    const header = ['Category', 'Description', 'Make / Brand', 'Unit', 'Quantity', 'Unit Weight Kg', 'Total Weight Kg', 'Engineering Notes'];
    const rows = mergedBom.map(item => [
      item.category,
      item.description,
      item.make || '',
      item.unit,
      typeof item.quantity === 'number' ? String(item.quantity.toFixed(1)) : String(item.quantity),
      item.unitWeightKg?.toString() || '',
      item.totalWeightKg?.toString() || '',
      item.notes || '',
    ]);
    const csv = [header, ...rows].map(row => row.map(csvEscape).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bom-global-project.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } catch(e: any) {
    alert("Error generating CSV: " + e.message + "\n" + e.stack);
    console.error(e);
  }
}


// ─── Inverter Panel ──────────────────────────────────────────────────────────

function InverterPanel({ inverter }: { inverter: DesignInverter }) {
  const store = useDesignStore();
  const invSpec = INVERTER_DATABASE.find(s => s.id === inverter.inverterSpecId);
  const [showWireCalc, setShowWireCalc] = useState(false);

  const defaultLen = useMemo(() => {
     if (inverter.strings && inverter.strings.length > 0) {
        return calculateStringWireLength3D(store, inverter, inverter.strings[0]) || 25;
     }
     return 25;
  }, [inverter, store]);

  const [wireLen, setWireLen] = useState(defaultLen);
  const [cableType, setCableType] = useState<'copper' | 'aluminium'>('copper');

  useEffect(() => {
    setWireLen(defaultLen);
  }, [defaultLen]);

  const handleAddString = (mpptIdx: number) => {
    const newStr = {
      id: uid(),
      inverterPlacementId: inverter.id,
      mpptIndex: mpptIdx,
      moduleIds: [],
    };
    store.addStringToInverter(inverter.id, newStr);
  };

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Inverter</div>
        <div className="panel-field">
          <span className="panel-label">Model</span>
          <select className="panel-select" value={inverter.inverterSpecId}
            onChange={e => store.updateInverter(inverter.id, { inverterSpecId: e.target.value })}>
            {INVERTER_DATABASE
              .filter(i => matchesProjectType(i, store.projectConfig?.type))
              .map(i => (
                <option key={i.id} value={i.id}>{i.brand} {i.model} ({i.capacityKw}kW)</option>
              ))}
          </select>
        </div>

        {invSpec?.datasheetUrl && (
          <div style={{ textAlign: 'right', marginTop: 4 }}>
            <a href={invSpec.datasheetUrl} target="_blank" rel="noopener noreferrer"
              style={{ color: '#3b82f6', textDecoration: 'none', fontSize: 11 }}>Datasheet</a>
          </div>
        )}
        {invSpec && (
          <button className="panel-btn" style={{ background: '#374151', color: '#fff', border: 'none', width: '100%', marginTop: 8 }}
            onClick={() => {
              const pinv = {
                id: invSpec.id,
                manufacturer: invSpec.brand || 'Generic',
                model: invSpec.model || 'Inverter',
                nominalAcPowerKw: invSpec.capacityKw,
                maxAcPowerKw: invSpec.capacityKw * 1.1,
                maxAcCurrentA: Math.round((invSpec.capacityKw * 1000) / (Math.sqrt(3) * 400) * 1.1),
                maxDcPowerKw: invSpec.capacityKw * 1.3,
                maxDcVoltageV: invSpec.maxInputVoltage || 1000,
                mpptMinVoltageV: invSpec.minMpptVoltage || 200,
                mpptMaxVoltageV: invSpec.maxMpptVoltage || 850,
                mptTrackersCount: invSpec.mpptCount || 4,
                maxInputCurrentPerMpptA: invSpec.maxCurrentPerMppt || 30,
                nominalEfficiencyPct: (invSpec.efficiency || 0.985) * 100,
                euroEfficiencyPct: (invSpec.efficiency || 0.985) * 100 - 0.4,
                cecEfficiencyPct: (invSpec.efficiency || 0.985) * 100 - 0.3,
              };
              const fileText = exportOndFile(pinv);
              const blob = new Blob([fileText], { type: 'text/plain;charset=utf-8;' });
              const url = URL.createObjectURL(blob);
              const link = document.createElement('a');
              link.href = url;
              link.download = `${invSpec.model.replace(/\s+/g, '_')}.OND`;
              link.click();
              URL.revokeObjectURL(url);
            }}>
            📥 Download PVsyst .OND File
          </button>
        )}

        <div className="panel-field-row" style={{ marginTop: 12 }}>
          <span className="panel-label">Elevation (m)</span>
          <input type="number" step="0.1" className="panel-input-sm" 
            value={inverter.elevation ?? ''}
            placeholder="Auto"
            onChange={e => store.updateInverter(inverter.id, { elevation: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Rotation (deg)</span>
          <input type="number" className="panel-input-sm" 
            value={inverter.rotation ?? 0}
            onChange={e => store.updateInverter(inverter.id, { rotation: Number(e.target.value) })} />
        </div>

        {invSpec && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4, fontSize: 11, color: '#64748b' }}>
            <div>Capacity: {invSpec.capacityKw}kW</div>
            <div>MPPT: {invSpec.mpptCount}</div>
            <div>Max V: {invSpec.maxInputVoltage}V</div>
            <div>String: {invSpec.minString}–{invSpec.maxString}</div>
          </div>
        )}
      </div>

      <div className="panel-section">
        <div className="panel-section-title">MPPT Configuration</div>
        {invSpec && Array.from({ length: invSpec.mpptCount }, (_, i) => {
          const mpptStrings = inverter.strings.filter(s => s.mpptIndex === i);
          return (
            <div key={i} className="mppt-accordion">
              <div className="mppt-header">
                <span>MPPT {i + 1}</span>
                <span>{mpptStrings.length} strings</span>
              </div>
              <div className="mppt-body">
                {mpptStrings.map((str, si) => {
                  const count = str.moduleIds.length;
                  const isValid = count >= invSpec.minString && count <= invSpec.maxString;
                  return (
                    <div key={str.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                      <span>String {si + 1}: {count} modules</span>
                      <span className={`string-badge ${isValid ? 'string-valid' : 'string-invalid'}`}>
                        {isValid ? '✓' : '✗'} {count}/{invSpec.minString}–{invSpec.maxString}
                      </span>
                    </div>
                  );
                })}
                <button className="panel-btn" style={{ marginTop: 4, fontSize: 11 }}
                  onClick={() => handleAddString(i)}>+ Add String</button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="panel-section">
        <button className={`panel-btn ${showWireCalc ? 'active' : ''}`} onClick={() => setShowWireCalc(!showWireCalc)}>
          🔌 Wire Size Calculator
        </button>

        {showWireCalc && invSpec && (
          <div style={{ marginTop: 12, padding: 12, background: '#13151d', borderRadius: 8, border: '1px solid #2a2d3a' }}>
            <div className="panel-field-row">
              <span className="panel-label">Wire Length (m)</span>
              <input type="number" className="panel-input-sm" value={wireLen}
                onChange={e => setWireLen(Number(e.target.value))} />
            </div>
            <div className="panel-field-row">
              <span className="panel-label">Cable Type</span>
              <select className="panel-select" value={cableType} onChange={e => setCableType(e.target.value as any)}
                style={{ width: 'auto' }}>
                <option value="copper">Copper</option>
                <option value="aluminium">Aluminium</option>
              </select>
            </div>
            {(() => {
              // Use first string for calculation
              const firstStr = inverter.strings[0];
              const modCount = firstStr?.moduleIds.length || 10;
              const spec0 = MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) || MODULE_DATABASE[0];
              const result = calculateWireSize({
                stringVoltageVoc: spec0.voc * modCount,
                stringCurrentIsc: spec0.isc,
                // Use actual module Impp for voltage-drop calculation (IEC 60364-7-712).
                stringCurrentImpp: spec0.impp,
                wireLengthM: wireLen,
                cableType,
              });
              return (
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 8 }}>
                  <div className="panel-field-row">
                    <span>Min Area (for VD)</span>
                    <span style={{ fontWeight: 600 }}>{result.minCrossSectionMm2} mm²</span>
                  </div>
                  <div className="panel-field-row">
                    <span>Req. Ampacity</span>
                    <span style={{ fontWeight: 600 }}>{result.requiredAmpacityA} A (Derate: {result.deratingFactor})</span>
                  </div>
                  <div className="panel-field-row">
                    <span>Recommended</span>
                    <span style={{ fontWeight: 600, color: '#10b981' }}>{result.recommendedSizeMm2} mm²</span>
                  </div>
                  <div className="panel-field-row">
                    <span>Voltage Drop</span>
                    <span>{result.voltageDrop}V ({result.voltageDropPercent}%)</span>
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      <div className="panel-section">
        <button className="panel-btn panel-btn-danger"
          onClick={() => store.deleteInverter(inverter.id)}>🗑 Delete Inverter</button>
      </div>
    </div>
  );
}

// ─── Dimension Panel ─────────────────────────────────────────────────────────

function DimensionPanel({ dimId, p1, p2 }: { dimId: string; p1: any; p2: any }) {
  const store = useDesignStore();
  const d = Math.hypot(p2.x - p1.x, p2.y - p1.y) / store.pxPerMeter;

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Dimension</div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: '#f59e0b' }}>{d.toFixed(2)} m</div>
          <div className="stat-label">Measured Distance</div>
        </div>
      </div>
      <div className="panel-section">
        <button className="panel-btn panel-btn-danger"
          onClick={() => store.deleteDimension(dimId)}>🗑 Delete</button>
      </div>
    </div>
  );
}

// ─── Text Block Panel ────────────────────────────────────────────────────────

function TextBlockPanel({ tb }: { tb: any }) {
  const store = useDesignStore();

  return (
    <div className="studio-right-panel">
      <div className="panel-section">
        <div className="panel-section-title">Text Block</div>
        <div className="panel-field">
          <span className="panel-label">Content</span>
          <textarea className="panel-input" rows={3} value={tb.text}
            onChange={e => store.updateTextBlock(tb.id, { text: e.target.value })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Font Size</span>
          <input type="number" className="panel-input-sm" min={8} max={72} value={tb.fontSize}
            onChange={e => store.updateTextBlock(tb.id, { fontSize: Number(e.target.value) })} />
        </div>
        <div className="panel-field-row">
          <span className="panel-label">Color</span>
          <input type="color" value={tb.color}
            onChange={e => store.updateTextBlock(tb.id, { color: e.target.value })}
            style={{ width: 40, height: 28, border: 'none', background: 'transparent', cursor: 'pointer' }} />
        </div>
      </div>
      <div className="panel-section">
        <button className="panel-btn panel-btn-primary"
          onClick={() => store.updateTextBlock(tb.id, {})}>Update</button>
        <button className="panel-btn panel-btn-danger" style={{ marginTop: 8 }}
          onClick={() => store.deleteTextBlock(tb.id)}>🗑 Delete</button>
      </div>
    </div>
  );
}

// ─── HTML Report Builders ──────────────────────────────────────────────────

function buildEarthingReportHtml(store: any, calc: any): string {
  return `
    <html>
    <head>
      <title>Earthing Design Calculation Report</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 40px; color: #333; line-height: 1.6; background-color: #fcfcfc; }
        h1, h2 { color: #1e3a8a; border-bottom: 2px solid #1e3a8a; padding-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background-color: #f3f4f6; font-weight: 600; }
        .summary-card { background-color: #eff6ff; border-left: 6px solid #3b82f6; padding: 15px; margin: 20px 0; border-radius: 4px; }
        .formula { font-family: 'Courier New', Courier, monospace; background: #f8fafc; padding: 12px; border-radius: 4px; border: 1px solid #e2e8f0; font-weight: bold; }
        ul { padding-left: 20px; }
        li { margin-bottom: 8px; }
      </style>
    </head>
    <body>
      <h1>Earthing System Design Report (IS 3043 / IEEE 80)</h1>
      <p><strong>Project Name:</strong> ${store.projectName || (store.projectConfig as any)?.name || 'Solar PV Installation'}</p>
      <p><strong>Date:</strong> ${new Date().toISOString().slice(0, 10)}</p>
      
      <div class="summary-card">
        <h3>Calculated Results Summary</h3>
        <p><strong>System Earth Resistance:</strong> ${calc.totalSystemResistanceOhms} &Omega; (${calc.isResistanceCompliant ? 'COMPLIANT' : 'NON-COMPLIANT'})</p>
        <p><strong>Sized Ground Conductor:</strong> ${calc.selectedConductorLabel} (Minimum Required: ${calc.conductorMinAreaMm2} mm²)</p>
        <p><strong>Safety Check:</strong> Touch Voltage: ${calc.calculatedMeshVoltageV}V (Tolerable: ${calc.tolerableTouchVoltageV}V) - <strong>${calc.isTouchSafe ? 'SAFE' : 'WARNING: UNSAFE'}</strong></p>
        <p><strong>Safety Check:</strong> Step Voltage: ${calc.calculatedStepVoltageV}V (Tolerable: ${calc.tolerableStepVoltageV}V) - <strong>${calc.isStepSafe ? 'SAFE' : 'WARNING: UNSAFE'}</strong></p>
      </div>

      <h2>1. Input Parameters</h2>
      <table>
        <tr><th>Parameter</th><th>Value</th></tr>
        <tr><td>Soil Resistivity (&rho;)</td><td>${store.earthingConfig?.soilResistivityOm} &Omega;&middot;m</td></tr>
        <tr><td>Design Fault Current (I_f)</td><td>${store.earthingConfig?.faultCurrentKa} kA</td></tr>
        <tr><td>Fault Clearing Time (t)</td><td>${store.earthingConfig?.faultDurationS} s</td></tr>
        <tr><td>Electrode Conductor Material</td><td>${store.earthingConfig?.electrodeType?.toUpperCase()}</td></tr>
        <tr><td>Vertical Electrode Length</td><td>${store.earthingConfig?.electrodeLengthM} m</td></tr>
        <tr><td>Vertical Electrode Diameter</td><td>${store.earthingConfig?.electrodeDiameterMm} mm</td></tr>
        <tr><td>Surface Layer Type</td><td>${store.earthingConfig?.surfaceLayerType?.toUpperCase()}</td></tr>
        <tr><td>Surface Layer Resistivity</td><td>${store.earthingConfig?.surfaceLayerResistivityOm} &Omega;&middot;m</td></tr>
      </table>

      <h2>2. Design Calculations</h2>
      <h3>2.1 Conductor Sizing</h3>
      <p>The ground conductor cross-section area is sized per IEEE 80 Clause 11.3 using the thermal capacity equation:</p>
      <div class="formula">
        A = I_f / &radic;[ (TCAP * 10^4) / (t * &alpha;_r * &rho;_r) * ln((K_0 + T_m)/(K_0 + T_a)) ]
      </div>
      <br/>
      <p>Calculated Minimum Conductor Area: <strong>${calc.conductorMinAreaMm2} mm²</strong></p>

      <h3>2.2 System Resistance</h3>
      <p>Single Vertical Electrode Resistance (IS 3043): <strong>${calc.singleElectrodeResistanceOhms} &Omega;</strong></p>
      <p>Earth Grid-only Resistance: <strong>${calc.gridOnlyResistanceOhms} &Omega;</strong></p>
      <p>Combined Ground Grid + Electrodes System Resistance: <strong>${calc.totalSystemResistanceOhms} &Omega;</strong> (Target: &le; 1.0 &Omega; for switchyards, &le; 5.0 &Omega; for standard yards)</p>

      <h3>2.3 Safety Assessment (Touch & Step Voltages)</h3>
      <p>The tolerable voltages are computed for a 50 kg body weight with surface layer derating factor C_s:</p>
      <p>Tolerable Touch Voltage: <strong>${calc.tolerableTouchVoltageV} V</strong> vs Calculated Actual Mesh Voltage: <strong>${calc.calculatedMeshVoltageV} V</strong></p>
      <p>Tolerable Step Voltage: <strong>${calc.tolerableStepVoltageV} V</strong> vs Calculated Actual Step Voltage: <strong>${calc.calculatedStepVoltageV} V</strong></p>

      <h2>3. Compliance Comments</h2>
      <ul>
        ${calc.complianceNotes.map((note: string) => `<li>${note}</li>`).join('')}
      </ul>
    </body>
    </html>
  `;
}

function buildLightningReportHtml(store: any, calc: any): string {
  return `
    <html>
    <head>
      <title>Lightning Protection Risk Assessment Report</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 40px; color: #333; line-height: 1.6; background-color: #fcfcfc; }
        h1, h2 { color: #0d9488; border-bottom: 2px solid #0d9488; padding-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background-color: #f3f4f6; font-weight: 600; }
        .summary-card { background-color: #f0fdfa; border-left: 6px solid #0d9488; padding: 15px; margin: 20px 0; border-radius: 4px; }
        ul { padding-left: 20px; }
        li { margin-bottom: 8px; }
      </style>
    </head>
    <body>
      <h1>Lightning Risk Assessment Report (IS/IEC 62305)</h1>
      <p><strong>Project Name:</strong> ${store.projectName || (store.projectConfig as any)?.name || 'Solar PV Installation'}</p>
      <p><strong>Date:</strong> ${new Date().toISOString().slice(0, 10)}</p>
      
      <div class="summary-card">
        <h3>Calculated Risk Summary</h3>
        <p><strong>Calculated Life Risk (R1):</strong> ${calc.calculatedRiskR1.toExponential(3)} (Tolerable Limit: ${calc.tolerableRiskR1.toExponential(1)})</p>
        <p><strong>LPS Sizing Requirement:</strong> ${calc.isLpsRequired ? 'REQUIRED' : 'OPTIONAL (R1 is below limit)'}</p>
        <p><strong>LPS Design Class:</strong> Class ${store.lightningConfig?.lpsClass || 'III'}</p>
        <p><strong>Protection Radius per Mast:</strong> ${calc.protectionRadiusAtGroundM} m at ground, ${calc.protectionRadiusAtHeightM} m at module height</p>
      </div>

      <h2>1. Input Parameters</h2>
      <table>
        <tr><th>Parameter</th><th>Value</th></tr>
        <tr><td>Thunderstorm Days/Year</td><td>${store.lightningConfig?.thunderstormDaysPerYear} days</td></tr>
        <tr><td>Class of LPS Protection</td><td>Class ${store.lightningConfig?.lpsClass}</td></tr>
        <tr><td>Air Terminal Mast Height</td><td>${store.lightningConfig?.mastHeightM} m</td></tr>
      </table>

      <h2>2. Risk Analysis (IEC 62305-2)</h2>
      <p>Ground flash density (Ng): <strong>${calc.groundFlashDensityNg} flashes/km²/year</strong></p>
      <p>Equivalent collection area (Ad): <strong>${calc.collectionAreaAdM2} m²</strong></p>
      <p>Annual structure strikes (Nd): <strong>${calc.annualFlashesNd} strikes/year</strong></p>
      
      <h2>3. Shield Sizing (Rolling Sphere Method)</h2>
      <p>For Class ${store.lightningConfig?.lpsClass} protection, the rolling sphere radius is <strong>${calc.rollingSphereRadiusM} m</strong>.</p>
      <p>Calculated protection radius at ground level: <strong>${calc.protectionRadiusAtGroundM} m</strong></p>
      <p>Calculated protection radius at module level (height = 2.5m): <strong>${calc.protectionRadiusAtHeightM} m</strong></p>

      <h2>4. Compliance Comments</h2>
      <ul>
        ${calc.complianceNotes.map((note: string) => `<li>${note}</li>`).join('')}
      </ul>
    </body>
    </html>
  `;
}

function buildMvHvReportHtml(store: any, calc: any): string {
  return `
    <html>
    <head>
      <title>MV/HV Substation & Interconnection Report</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 40px; color: #333; line-height: 1.6; background-color: #fcfcfc; }
        h1, h2 { color: #4f46e5; border-bottom: 2px solid #4f46e5; padding-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background-color: #f3f4f6; font-weight: 600; }
        .summary-card { background-color: #f5f3ff; border-left: 6px solid #4f46e5; padding: 15px; margin: 20px 0; border-radius: 4px; }
        ul { padding-left: 20px; }
        li { margin-bottom: 8px; }
      </style>
    </head>
    <body>
      <h1>MV/HV Substation & Grid Compliance Report</h1>
      <p><strong>Project Name:</strong> ${store.projectName || (store.projectConfig as any)?.name || 'Solar PV Installation'}</p>
      <p><strong>Date:</strong> ${new Date().toISOString().slice(0, 10)}</p>
      
      <div class="summary-card">
        <h3>Substation Electrical Summary</h3>
        <p><strong>Inverter Duty Transformer:</strong> Sized at ${calc.selectedTransformerKva} kVA (Required: ${calc.requiredTransformerKva} kVA)</p>
        <p><strong>MV Bus Short-Circuit Fault:</strong> ${calc.totalShortCircuitFaultCurrentKa} kA (Grid: ${calc.shortCircuitGridContributionKa} kA, PV: ${calc.shortCircuitSolarContributionKa} kA)</p>
        <p><strong>Overcurrent Relay (50/51) Trip:</strong> ${calc.relayTripTimeOcS} s (TMS = ${store.mvConfig?.relayTmsOc})</p>
        <p><strong>Earth Fault Relay (50N/51N) Trip:</strong> ${calc.relayTripTimeEfS} s (TMS = ${store.mvConfig?.relayTmsEf})</p>
        <p><strong>CEA Connectivity compliance:</strong> ${calc.isCeaCompliant ? 'COMPLIANT' : 'WARNING: REVIEW POWER FACTOR'}</p>
      </div>

      <h2>1. Input Parameters</h2>
      <table>
        <tr><th>Parameter</th><th>Value</th></tr>
        <tr><td>Voltage Grade</td><td>${store.mvConfig?.voltageGradeKv} kV</td></tr>
        <tr><td>Grid Fault Level (MVA)</td><td>${store.mvConfig?.gridFaultLevelMva} MVA</td></tr>
        <tr><td>Transformer Z%</td><td>${store.mvConfig?.transformerZPct} %</td></tr>
        <tr><td>Transformer Overload Margin</td><td>${store.mvConfig?.transformerOverloadMarginPct} %</td></tr>
      </table>

      <h2>2. Short Circuit Analysis</h2>
      <p>Transformer Impedance referred to MV side: <strong>${calc.transformerImpedanceOhmsMv} &Omega;</strong></p>
      <p>Total short circuit current contribution: <strong>${calc.totalShortCircuitFaultCurrentKa} kA</strong></p>

      <h2>3. CEA Compliance Checks</h2>
      <ul>
        ${calc.complianceNotes.map((note: string) => `<li>${note}</li>`).join('')}
      </ul>
    </body>
    </html>
  `;
}

function buildCivilReportHtml(store: any, calc: any): string {
  return `
    <html>
    <head>
      <title>Civil works & Drainage Design Report</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 40px; color: #333; line-height: 1.6; background-color: #fcfcfc; }
        h1, h2 { color: #0891b2; border-bottom: 2px solid #0891b2; padding-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; margin: 20px 0; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        th, td { border: 1px solid #ddd; padding: 12px; text-align: left; }
        th { background-color: #f3f4f6; font-weight: 600; }
        .summary-card { background-color: #ecfeff; border-left: 6px solid #0891b2; padding: 15px; margin: 20px 0; border-radius: 4px; }
        ul { padding-left: 20px; }
        li { margin-bottom: 8px; }
      </style>
    </head>
    <body>
      <h1>Civil Works & Stormwater Drainage Report</h1>
      <p><strong>Project Name:</strong> ${store.projectName || (store.projectConfig as any)?.name || 'Solar PV Installation'}</p>
      <p><strong>Date:</strong> ${new Date().toISOString().slice(0, 10)}</p>
      
      <div class="summary-card">
        <h3>Civil & Site Summary</h3>
        <p><strong>Peak Stormwater Runoff Flow (Q):</strong> ${calc.peakRunoffFlowM3s} m³/s</p>
        <p><strong>Sized Concrete Open Channel:</strong> Width = ${calc.recommendedDrainWidthMm} mm, Depth = ${calc.recommendedDrainDepthMm} mm (Capacity: ${calc.drainCapacityM3s} m³/s) - <strong>${calc.isDrainAdequate ? 'ADEQUATE' : 'INSUFFICIENT'}</strong></p>
        <p><strong>Internal perimeter Road:</strong> Sized at ${calc.calculatedRoadLengthM} m length, ${store.civilConfig?.roadWidthM} m width</p>
        <p><strong>Perimeter Fencing:</strong> Sized at ${calc.calculatedFenceLengthM} m length, ${store.civilConfig?.fenceHeightM} m height</p>
        <p><strong>Control Room Floor Footprint:</strong> ${calc.controlRoomFoundationAreaM2} m²</p>
      </div>

      <h2>1. Input Parameters</h2>
      <table>
        <tr><th>Parameter</th><th>Value</th></tr>
        <tr><td>Rainfall Intensity</td><td>${store.civilConfig?.rainfallIntensityMmHr} mm/hr</td></tr>
        <tr><td>Road Width</td><td>${store.civilConfig?.roadWidthM} m</td></tr>
        <tr><td>Fence Height</td><td>${store.civilConfig?.fenceHeightM} m</td></tr>
        <tr><td>Control Room Dimensions</td><td>${store.civilConfig?.controlRoomLength}m x ${store.civilConfig?.controlRoomWidth}m</td></tr>
      </table>

      <h2>2. Stormwater Sizing Calculations</h2>
      <p>The stormwater runoff flow rate is computed via the Rational Method:</p>
      <p>Q = C * I * A / 360 = <strong>${calc.peakRunoffFlowM3s} m³/s</strong></p>
      <p>Discharge capacity is sized using Manning's open gravity channel flow equation: <strong>${calc.drainCapacityM3s} m³/s</strong></p>

      <h2>3. Civil Details & Compliance Comments</h2>
      <ul>
        ${calc.complianceNotes.map((note: string) => `<li>${note}</li>`).join('')}
      </ul>
    </body>
    </html>
  `;
}
