// =============================================================================
// Thunderstorm & Aerodynamic Uplift Simulation Modal & HUD Overlay
// Interactive storm controls, IS 875 Part 3 wind/rain calculations, critical
// lift-off threshold analysis, and 3D detachment surge trigger.
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import React, { useEffect, useMemo, useState } from 'react';
import { MODULE_DATABASE } from '../store/designStore';
import { calculateThunderstormUplift, type ThunderstormSimulationResult } from '../engine/ThunderstormAeroEngine';
import { resolveMountingConfig } from '../engine/MountingStructureEngine';
import { Wind, CloudRain, AlertTriangle, ShieldCheck, Zap, RefreshCw, Play, Pause, Anchor } from 'lucide-react';

/** Module rows up the slope of one table, by structure type — sets slope length. */
const SLOPE_ROWS_BY_TYPE: Record<string, number> = {
  fixed_tilt_double: 2, east_west: 2, sat_single_axis: 2,
  fixed_tilt_single: 1, flush_roof: 1, elevated_roof: 1, ballasted_roof: 1,
};

interface ThunderstormSimulationModalProps {
  onClose: () => void;
}

export const ThunderstormSimulationModal: React.FC<ThunderstormSimulationModalProps> = ({ onClose }) => {
  const store = useStudioStore();
  const sim = store.thunderstormSim;

  // Derive representative array properties from store using the canonical config resolver
  const arrayStats = useMemo(() => {
    const subArray = store.subArrays[0];
    const roof = store.roofs.find((r: any) => r.id === subArray?.roofId) || store.roofs[0];
    const mc = subArray ? resolveMountingConfig(subArray, store.locationData ?? undefined, roof) : null;
    const structureType = mc?.structureType || 'fixed_tilt_double';
    const tilt = mc?.tilt ?? subArray?.tilt ?? 15;
    const terrainCategory = mc?.terrainCategory || 2;
    const modulesCount = store.subArrays.reduce((acc, s) => acc + (s.modules?.length || 10), 0);
    const tableAreaM2 = Math.max(12, modulesCount * 2.2);
    const deadWeightKN = Math.max(2.5, modulesCount * 0.25);
    const heightM = (roof?.baseHeight || 0) + (roof?.height ?? 3) + (mc?.groundClearanceM || 0.2);

    // Slope length of the panel plane: module rows up the slope x module height.
    const spec = MODULE_DATABASE.find(m => m.id === subArray?.moduleSpecId) || MODULE_DATABASE[0];
    const modSlopeM = (subArray?.orientation === 'landscape' ? spec?.widthMm : spec?.lengthMm) ?? 2100;
    const slopeLengthM = (SLOPE_ROWS_BY_TYPE[structureType] ?? 1) * (modSlopeM / 1000);

    // Anchorage must scale with the array it holds down, otherwise V_crit
    // collapses as modules are added. Legs sit on frames spaced legSpacingM
    // along the table width, with a front and rear leg per frame.
    const legSpacingM = mc?.legSpacingM || 2;
    const tableWidthM = tableAreaM2 / Math.max(0.5, slopeLengthM);
    const frames = Math.ceil(tableWidthM / legSpacingM) + 1;
    const derivedAnchors = Math.max(4, 2 * frames);

    return {
      structureType,
      tilt,
      tableAreaM2,
      deadWeightKN,
      heightM,
      slopeLengthM,
      derivedAnchors,
      terrainCategory: terrainCategory as 1 | 2 | 3 | 4,
    };
  }, [store.subArrays, store.roofs, store.locationData]);

  // Anchor count/capacity are overridable for experimentation, but they start
  // from the array's own derived anchorage rather than a fixed guess.
  const [anchorOverride, setAnchorOverride] = useState<number | null>(null);
  const [pulloutKN, setPulloutKN] = useState<number>(4.5);
  const numAnchors = anchorOverride ?? arrayStats.derivedAnchors;
  const setNumAnchors = setAnchorOverride;

  // Perform full calculations
  const result: ThunderstormSimulationResult = useMemo(() => {
    return calculateThunderstormUplift({
      basicWindSpeedMs: sim.windSpeedMs,
      rainfallRateMmHr: sim.rainfallRateMmHr,
      structureType: arrayStats.structureType,
      tiltDeg: arrayStats.tilt,
      tableAreaM2: arrayStats.tableAreaM2,
      deadWeightKN: arrayStats.deadWeightKN,
      numAnchors,
      anchorPulloutCapacityKN: pulloutKN,
      heightAboveGroundM: arrayStats.heightM,
      terrainCategory: arrayStats.terrainCategory,
      panelSlopeLengthM: arrayStats.slopeLengthM,
    });
  }, [sim.windSpeedMs, sim.rainfallRateMmHr, arrayStats, numAnchors, pulloutKN]);

  const { setThunderstormSim } = store;
  useEffect(() => {
    setThunderstormSim({ criticalWindSpeedMs: result.criticalWindSpeedMs });
  }, [result.criticalWindSpeedMs, setThunderstormSim]);

  // Auto storm surge simulation interval
  useEffect(() => {
    if (!sim.autoSurge) return;
    const interval = setInterval(() => {
      const nextV = sim.windSpeedMs + 1.2;
      if (nextV > result.criticalWindSpeedMs + 10) {
        // Pause auto surge once detachment animation fully runs
        store.setThunderstormSim({ windSpeedMs: Math.round(result.criticalWindSpeedMs + 8), autoSurge: false });
      } else {
        store.setThunderstormSim({ windSpeedMs: Number(nextV.toFixed(1)) });
      }
    }, 150);
    return () => clearInterval(interval);
  }, [sim.autoSurge, sim.windSpeedMs, result.criticalWindSpeedMs, store]);

  const handlePreset = (vMs: number) => {
    store.setThunderstormSim({
      windSpeedMs: vMs,
      autoSurge: false,
      enabled: true,
    });
  };

  const handleTriggerStormSurge = () => {
    store.setThunderstormSim({
      windSpeedMs: 15,
      autoSurge: true,
      enabled: true,
    });
  };

  const handleResetToRoof = () => {
    store.setThunderstormSim({
      windSpeedMs: 25,
      autoSurge: false,
      detachmentTriggered: false,
    });
  };

  const isDetached = result.status === 'CRITICAL_DETACHED';
  const isWarning = result.status === 'WARNING_VIBRATION';

  return (
    <div style={{
      position: 'fixed',
      top: 70,
      right: 20,
      width: 'min(440px, calc(100vw - 40px))',
      boxSizing: 'border-box',
      maxHeight: 'calc(100vh - 100px)',
      overflowY: 'auto',
      background: 'linear-gradient(145deg, #131722f8 0%, #1e2436f8 100%)',
      backdropFilter: 'blur(16px)',
      border: isDetached ? '2px solid #ef4444' : isWarning ? '2px solid #f59e0b' : '1px solid #3b82f644',
      borderRadius: 16,
      boxShadow: isDetached 
        ? '0 0 35px rgba(239, 68, 68, 0.45)' 
        : '0 20px 40px rgba(0, 0, 0, 0.6)',
      color: '#f8fafc',
      zIndex: 1000,
      fontFamily: 'system-ui, -apple-system, sans-serif',
      padding: 20,
      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{
            width: 38,
            height: 38,
            borderRadius: 10,
            background: isDetached ? '#ef444422' : '#3b82f622',
            border: `1px solid ${isDetached ? '#ef4444' : '#3b82f6'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            {isDetached ? <AlertTriangle color="#ef4444" size={20} /> : <Zap color="#60a5fa" size={20} />}
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.3px', color: '#ffffff' }}>
              Thunderstorm & Aero-Uplift Lab
            </div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              IS 875 Part 3 · Dynamic Suction & Lift-off Analysis
            </div>
          </div>
        </div>
        <button
          onClick={onClose}
          style={{
            background: '#2a324b',
            border: 'none',
            color: '#94a3b8',
            borderRadius: 8,
            width: 28,
            height: 28,
            cursor: 'pointer',
            fontSize: 16,
            fontWeight: 600,
          }}
        >
          ×
        </button>
      </div>

      {/* Critical Lift-off Banner */}
      <div style={{
        background: isDetached
          ? 'linear-gradient(90deg, #7f1d1d 0%, #991b1b 100%)'
          : isWarning
          ? 'linear-gradient(90deg, #78350f 0%, #92400e 100%)'
          : 'linear-gradient(90deg, #1e3a8a 0%, #1e40af 100%)',
        borderRadius: 12,
        padding: '12px 14px',
        marginBottom: 16,
        border: `1px solid ${isDetached ? '#f87171' : isWarning ? '#fbbf24' : '#60a5fa'}`,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px', color: '#f8fafc' }}>
            {isDetached ? 'CRITICAL STRUCTURAL FAILURE — BROKEN & BUCKLED' : isWarning ? 'HIGH UPLIFT VIBRATION WARNING' : 'STRUCTURE SAFE & ANCHORED'}
          </span>
          <span style={{
            fontSize: 11,
            fontWeight: 700,
            background: 'rgba(0,0,0,0.35)',
            padding: '2px 8px',
            borderRadius: 6
          }}>
            SF: {result.safetyFactorUplift > 20 ? '>20.0' : result.safetyFactorUplift.toFixed(2)}x
          </span>
        </div>
        <div style={{ fontSize: 12, marginTop: 6, lineHeight: 1.4, color: '#e2e8f0' }}>
          {result.statusMessage}
        </div>
      </div>

      {/* Threshold Highlight Box */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gap: 10,
        marginBottom: 16,
      }}>
        <div style={{
          background: '#0f1420',
          border: '1px solid #2a344d',
          borderRadius: 10,
          padding: 10,
        }}>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>Critical Lift-Off Wind</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#f59e0b', marginTop: 2 }}>
            {result.criticalWindSpeedMs.toFixed(1)} <span style={{ fontSize: 12, fontWeight: 500 }}>m/s</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748b' }}>
            ({result.criticalWindSpeedKmh.toFixed(0)} km/h)
          </div>
        </div>

        <div style={{
          background: '#0f1420',
          border: '1px solid #2a344d',
          borderRadius: 10,
          padding: 10,
        }}>
          <div style={{ fontSize: 11, color: '#94a3b8' }}>Hold-Down vs Uplift (0.9·DL − 1.5·WL↑)</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: isDetached ? '#ef4444' : '#4ade80', marginTop: 2 }}>
            {result.totalHoldDownResistanceKN.toFixed(1)} / {result.designUpliftKN.toFixed(1)} <span style={{ fontSize: 12, fontWeight: 500 }}>kN</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748b' }}>
            Margin: {result.remainingCapacityKN.toFixed(1)} kN
          </div>
        </div>
      </div>

      {/* Live Sliders */}
      <div style={{ background: '#0f1420', borderRadius: 12, padding: 14, border: '1px solid #2a344d', marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Wind size={15} color="#60a5fa" />
            Simulated Wind Speed (Vb)
          </label>
          <span style={{ fontSize: 13, fontWeight: 700, color: isDetached ? '#ef4444' : '#60a5fa' }}>
            {sim.windSpeedMs} m/s · {(sim.windSpeedMs * 3.6).toFixed(0)} km/h
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={80}
          step={0.5}
          value={sim.windSpeedMs}
          onChange={(e) => store.setThunderstormSim({ windSpeedMs: Number(e.target.value), autoSurge: false, enabled: true })}
          style={{ width: '100%', accentColor: isDetached ? '#ef4444' : '#3b82f6', cursor: 'pointer' }}
        />

        {/* Quick Presets */}
        <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
          <button
            onClick={() => handlePreset(15)}
            style={{
              flex: 1,
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '6px 4px',
              color: '#cbd5e1',
              fontSize: 10,
              cursor: 'pointer',
            }}
          >
            🍃 15 m/s (Breeze)
          </button>
          <button
            onClick={() => handlePreset(47)}
            style={{
              flex: 1,
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 6,
              padding: '6px 4px',
              color: '#cbd5e1',
              fontSize: 10,
              cursor: 'pointer',
            }}
          >
            💨 47 m/s (IS 875)
          </button>
          <button
            onClick={() => handlePreset(Number((result.criticalWindSpeedMs + 4).toFixed(1)))}
            style={{
              flex: 1.2,
              background: '#7f1d1d',
              border: '1px solid #ef4444',
              borderRadius: 6,
              padding: '6px 4px',
              color: '#fef2f2',
              fontWeight: 600,
              fontSize: 10,
              cursor: 'pointer',
            }}
          >
            🌪️ Detach ({Number((result.criticalWindSpeedMs + 4).toFixed(0))} m/s)
          </button>
        </div>

        {/* Rain slider */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 16, marginBottom: 6 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', display: 'flex', alignItems: 'center', gap: 6 }}>
            <CloudRain size={15} color="#38bdf8" />
            Rainstorm Intensity
          </label>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#38bdf8' }}>
            {sim.rainfallRateMmHr} mm/hr
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={150}
          step={5}
          value={sim.rainfallRateMmHr}
          onChange={(e) => store.setThunderstormSim({ rainfallRateMmHr: Number(e.target.value), enabled: true })}
          style={{ width: '100%', accentColor: '#0284c7', cursor: 'pointer' }}
        />
      </div>

      {/* Anchor & Hold-Down Customizer */}
      <div style={{ background: '#0f1420', borderRadius: 12, padding: 14, border: '1px solid #2a344d', marginBottom: 16 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: '#e2e8f0', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Anchor size={15} color="#a855f7" />
          Structural Hold-Down Anchoring
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Anchors / Footings</div>
            <input
              type="number"
              min={2}
              max={500}
              value={numAnchors}
              onChange={(e) => setNumAnchors(Math.max(2, Number(e.target.value)))}
              style={{
                width: '100%',
                background: '#1e293b',
                border: '1px solid #334155',
                color: '#ffffff',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12,
              }}
            />
          </div>
          <div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 4 }}>Pullout Capacity (kN/ea)</div>
            <input
              type="number"
              min={1}
              max={25}
              step={0.5}
              value={pulloutKN}
              onChange={(e) => setPulloutKN(Math.max(0.5, Number(e.target.value)))}
              style={{
                width: '100%',
                background: '#1e293b',
                border: '1px solid #334155',
                color: '#ffffff',
                borderRadius: 6,
                padding: '6px 8px',
                fontSize: 12,
              }}
            />
          </div>
        </div>
      </div>

      {/* Detailed Formulas Breakdown Table */}
      <div style={{ background: '#0f1420', borderRadius: 12, padding: 12, border: '1px solid #2a344d', marginBottom: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#94a3b8', marginBottom: 8 }}>
          Aerodynamic & Gravity Balance (IS 875-3)
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Design Wind Pressure (pz = 0.6 Vz²)</span>
          <span style={{ color: '#e2e8f0', fontWeight: 600 }}>{result.designPressureKPa.toFixed(2)} kPa ({result.designPressurePzPa.toFixed(0)} Pa)</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Net Uplift Suction (Cp={result.netPressureCoeffCp.toFixed(2)}, ⊥ panel)</span>
          <span style={{ color: '#ef4444', fontWeight: 600 }}>{result.upliftForceKN.toFixed(2)} kN</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Factored Vertical Uplift (1.5 × WL↑ · cos θ)</span>
          <span style={{ color: '#ef4444', fontWeight: 600 }}>−{result.designUpliftKN.toFixed(2)} kN</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Downwind Drag Shear</span>
          <span style={{ color: '#f59e0b', fontWeight: 600 }}>{result.lateralDragForceKN.toFixed(2)} kN</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Factored Dead Load (0.9 DL)</span>
          <span style={{ color: '#4ade80', fontWeight: 600 }}>+{result.factoredDeadLoadKN.toFixed(2)} kN</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', borderBottom: '1px solid #1e293b' }}>
          <span style={{ color: '#94a3b8' }}>Hold-Down Anchor Bolts</span>
          <span style={{ color: '#4ade80', fontWeight: 600 }}>+{result.totalAnchorCapacityKN.toFixed(2)} kN</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}>
          <span style={{ color: '#38bdf8' }}>Rain Runoff Film (gravity case only)</span>
          <span style={{ color: '#38bdf8', fontWeight: 600 }}>{result.rainWaterLoadKN.toFixed(2)} kN ({result.rainAccumulationMm.toFixed(2)} mm)</span>
        </div>
        <div style={{ fontSize: 10, color: '#64748b', paddingTop: 6, lineHeight: 1.5 }}>
          Runoff is a transient live load — the storm sheds and strips it — so it is
          excluded from uplift resistance and does not raise V<sub>crit</sub>.
        </div>
      </div>

      {/* Animation Controls */}
      <div style={{ display: 'flex', gap: 10 }}>
        <button
          onClick={sim.autoSurge ? () => store.setThunderstormSim({ autoSurge: false }) : handleTriggerStormSurge}
          style={{
            flex: 1,
            background: sim.autoSurge ? '#f59e0b' : '#2563eb',
            border: 'none',
            borderRadius: 10,
            padding: '10px 14px',
            color: '#ffffff',
            fontWeight: 700,
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
          }}
        >
          {sim.autoSurge ? <Pause size={16} /> : <Play size={16} />}
          {sim.autoSurge ? 'Pause Storm Surge' : 'Auto Storm Surge Animation'}
        </button>

        <button
          onClick={handleResetToRoof}
          style={{
            background: '#1e293b',
            border: '1px solid #334155',
            borderRadius: 10,
            padding: '10px 14px',
            color: '#e2e8f0',
            fontWeight: 600,
            fontSize: 13,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <RefreshCw size={15} />
          Reset Roof
        </button>
      </div>
    </div>
  );
};
