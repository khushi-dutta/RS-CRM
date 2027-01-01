// =============================================================================
// Top Bar — View Toggle, Solar Access, Save
// =============================================================================

import { useDesignStore, MODULE_DATABASE } from '../store/designStore';
import type { MountingConfig, MountingStructureType, ViewMode } from '../store/types';
import { DEFAULT_MOUNTING_CONFIGS } from '../store/types';
import { resolveMountingConfig } from '../engine/MountingStructureEngine';
import { useMemo, useState } from 'react';
import { Pause, ArrowLeft, Sun } from 'lucide-react';

const MOUNTING_TYPES: { value: MountingStructureType; label: string }[] = [
  { value: 'flush_roof', label: 'Flush Roof' },
  { value: 'elevated_roof', label: 'Elevated Roof' },
  { value: 'fixed_tilt_single', label: 'Fixed Tilt Single' },
  { value: 'fixed_tilt_double', label: 'Fixed Tilt Double' },
  { value: 'east_west', label: 'East-West' },
  { value: 'ballasted_roof', label: 'Ballasted' },
  { value: 'sat_single_axis', label: 'Single Axis Tracker' },
];

interface TopBarProps {
  onOpenLocationSelector?: () => void;
  onBack?: () => void;
  onUseInProposal?: () => void;
}

export default function TopBar({ onOpenLocationSelector, onBack, onUseInProposal }: TopBarProps) {
  const store = useDesignStore();
  const [computing, setComputing] = useState(false);

  const views: { mode: ViewMode; label: string; shortcut: string }[] = [
    { mode: '2d', label: '2D', shortcut: '22' },
    { mode: '3d', label: '3D', shortcut: '33' },
    { mode: 'sld', label: 'SLD', shortcut: '44' },
    { mode: 'cad', label: 'CAD', shortcut: '55' },
  ];

  const totalModules = store.subArrays.reduce((s, sa) => s + sa.modules.length, 0);
  const selectedSubArray = useMemo(() => {
    if (store.selectedType !== 'module') return null;
    const selectedId = store.selectedIds[0];
    return store.subArrays.find(sa => sa.modules.some(module => module.id === selectedId)) || null;
  }, [store.selectedIds, store.selectedType, store.subArrays]);

  const structureSelectValue = useMemo(() => {
    if (selectedSubArray) return resolveMountingConfig(selectedSubArray).structureType;
    if (store.subArrays.length === 0) return 'flush_roof';
    const first = resolveMountingConfig(store.subArrays[0]).structureType;
    const allSame = store.subArrays.every(sa => resolveMountingConfig(sa).structureType === first);
    return allSame ? first : 'mixed';
  }, [selectedSubArray, store.subArrays]);

  const totalKwp = useMemo(() => {
    let kw = 0;
    for (const sa of store.subArrays) {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (spec) kw += sa.modules.length * spec.wattage / 1000;
    }
    return kw;
  }, [store.subArrays]);

  const handleSolarAccess = async () => {
    setComputing(true);
    try {
      store.setSolarAccessRun(true);
      await store.runSolarAnalysis();
    } finally {
      setComputing(false);
    }
  };

  const handleStructureChange = (structureType: MountingStructureType) => {
    const targets = selectedSubArray ? [selectedSubArray] : store.subArrays;
    const defaults = DEFAULT_MOUNTING_CONFIGS[structureType];
    for (const subArray of targets) {
      const newTilt = (structureType === 'flush_roof' || structureType === 'east_west' || structureType === 'sat_single_axis') ? 0 : (subArray.tilt === 0 ? 15 : subArray.tilt);
      store.updateSubArray(subArray.id, {
        tilt: newTilt,
        mountHeight: defaults.groundClearanceM,
        mountingConfig: { ...subArray.mountingConfig, ...defaults, structureType } as MountingConfig
      });
    }
  };

  // Full-day shading simulation: jump to 3D, enable the sun, rewind to sunrise
  // and play the day through so shadows sweep across the scene. Pressing again
  // pauses/resumes.
  const isSimRunning = store.sunSimulation.enabled && store.sunSimulation.isPlaying && store.sunSimulation.playMode === 'hour';
  const handleSolarSimulation = () => {
    if (isSimRunning) {
      store.setSunSimulation({ isPlaying: false });
      return;
    }
    if (store.viewMode !== '3d') store.setViewMode('3d');
    // If the day has already finished (or it's the first run), start at sunrise.
    const atEnd = store.sunSimulation.hour >= 18;
    store.setSunSimulation({
      enabled: true,
      playMode: 'hour',
      isPlaying: true,
      hour: atEnd ? 6 : Math.max(6, Math.min(store.sunSimulation.hour, 18)),
      minute: 0,
    });
  };

  return (
    <div className="studio-topbar">
      <div className="studio-topbar-left">
        <button className="toolbar-btn" onClick={onBack} title="Back" aria-label="Back" style={{ padding: '4px', border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }}>
          <ArrowLeft size={18} />
        </button>
        {totalModules > 0 && (
          <>
            <span style={{ color: '#f8fafc', fontSize: 12, fontWeight: 600 }}>
              {totalModules} panels
            </span>
            <span style={{ color: '#10b981', fontSize: 12, fontWeight: 600 }}>
              {totalKwp.toFixed(1)} kWp
            </span>
          </>
        )}
        {/* Always takes its space, so the view buttons stay where they are while a design saves itself */}
        <span style={{
          color: store.saveFailed ? '#f87171' : '#f59e0b', fontSize: 10, minWidth: 54, visibility: store.isDirty ? 'visible' : 'hidden',
        }}>
          ● {store.saveFailed ? 'not saved' : 'unsaved'}
        </span>
      </div>

      <div className="studio-topbar-center">
        {views.map(v => (
          <button
            key={v.mode}
            className={`view-btn ${store.viewMode === v.mode ? 'active' : ''}`}
            onClick={() => store.setViewMode(v.mode)}
            title={`Press ${v.shortcut} for ${v.label}`}
          >
            {v.label}
          </button>
        ))}
      </div>

      <div className="studio-topbar-right">
        {store.subArrays.length > 0 && (
          <select
            className="topbar-action-btn"
            value={structureSelectValue}
            onChange={e => handleStructureChange(e.target.value as MountingStructureType)}
            title={selectedSubArray ? 'Structure type for selected sub-array' : 'Structure type for all sub-arrays'}
            style={{ width: 170, background: 'rgba(0, 0, 0, 0.2)', color: '#f8fafc', border: 'none' }}
          >
            {structureSelectValue === 'mixed' && <option value="mixed" disabled>Mixed Structures</option>}
            {MOUNTING_TYPES.map(type => (
              <option key={type.value} value={type.value}>{type.label}</option>
            ))}
          </select>
        )}

        <button
          className="topbar-action-btn"
          onClick={onOpenLocationSelector}
          title="Select Location from Map"
          style={{ background: '#171717', color: 'white', border: 'none' }}
        >
          📍 Location
        </button>
        
        <button
          className="topbar-action-btn solar-access-btn"
          onClick={handleSolarAccess}
          disabled={computing || (store.roofs.length === 0 && totalModules === 0)}
          title="Run Solar Access Analysis"
        >
          {computing ? '⏳ Computing...' : '☀ Solar Access'}
        </button>

        <button
          className="topbar-action-btn"
          onClick={handleSolarSimulation}
          disabled={store.roofs.length === 0 && totalModules === 0}
          title="Play full-day shading simulation in 3D"
          style={{
            background: isSimRunning ? 'rgba(245, 158, 11, 0.2)' : 'rgba(0, 0, 0, 0.2)',
            color: isSimRunning ? '#fcd34d' : '#cbd5e1',
            borderColor: isSimRunning ? 'rgba(245, 158, 11, 0.4)' : 'rgba(255, 255, 255, 0.1)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          {isSimRunning ? <Pause size={14} /> : <Sun size={14} />}
          {isSimRunning
            ? `${String(store.sunSimulation.hour).padStart(2, '0')}:${String(store.sunSimulation.minute).padStart(2, '0')}`
            : 'Solar Simulation'}
        </button>

        <button
          className="topbar-action-btn save-btn"
          onClick={() => store.saveDesign()}
          title="Save Design (Ctrl+S)"
        >
          💾 Save
        </button>

        {onUseInProposal && totalModules > 0 && (
          <button
            className="topbar-action-btn proposal-btn"
            onClick={onUseInProposal}
            title="Save, then make the proposal from this design"
            style={{ background: '#2563eb', color: 'white', border: 'none' }}
          >
            Use in Proposal
          </button>
        )}

        <button
          className="topbar-action-btn"
          onClick={() => store.undo()}
          title="Undo (Ctrl+Z)"
        >
          ↩
        </button>
        <button
          className="topbar-action-btn"
          onClick={() => store.redo()}
          title="Redo (Ctrl+Y)"
        >
          ↪
        </button>
      </div>
    </div>
  );
}
