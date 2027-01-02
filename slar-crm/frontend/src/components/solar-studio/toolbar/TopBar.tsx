// =============================================================================
// Top Bar — View Toggle, Solar Access, Save
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { MODULE_DATABASE } from '../store/designStore';
import type { ViewMode } from '../store/types';
import { useMemo } from 'react';
import { Pause, ArrowLeft, Sun, SunDim, MapPin, Save, Undo2, Redo2 } from 'lucide-react';

const VIEWS: { mode: ViewMode; label: string; help: string }[] = [
  { mode: '2d', label: '2D Layout', help: 'Draw the roof and place panels (press 2 twice)' },
  { mode: '3d', label: '3D View', help: 'See the finished system and its shadows (press 3 twice)' },
  { mode: 'sld', label: 'Wiring', help: 'The single line diagram (press 4 twice)' },
  { mode: 'cad', label: 'CAD', help: 'Edit technical drawings (press 5 twice)' },
];

interface TopBarProps {
  onOpenLocationSelector?: () => void;
  onBack?: () => void;
  onUseInProposal?: () => void;
}

export default function TopBar({ onOpenLocationSelector, onBack, onUseInProposal }: TopBarProps) {
  const store = useStudioStore();
  // The panels come first. The roof's sun map follows on its own
  const computing = store.solarAnalysisComputing && (store.solarAccessStale || Object.keys(store.solarAccess).length === 0);
  const totalModules = store.subArrays.reduce((s, sa) => s + sa.modules.length, 0);
  const totalKwp = useMemo(() => {
    let kw = 0;
    for (const sa of store.subArrays) {
      const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
      if (spec) kw += sa.modules.length * spec.wattage / 1000;
    }
    return kw;
  }, [store.subArrays]);

  const handleSolarAccess = () => {
    store.setSolarAccessRun(true);
    void store.runSolarAnalysis();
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

  const nothingDrawn = store.roofs.length === 0 && totalModules === 0;
  const saveText = store.saveFailed ? 'Not saved' : store.isDirty ? 'Changes not saved yet' : store.projectId ? 'Saved' : '';

  return (
    <div className="studio-topbar">
      <div className="studio-topbar-left">
        <button className="topbar-icon-btn" onClick={onBack} title="Back" aria-label="Back">
          <ArrowLeft size={18} />
        </button>
        <div className="studio-topbar-name">
          <strong>{store.projectName || 'New design'}</strong>
          <span>
            {totalModules > 0 ? `${totalModules} panels · ${totalKwp.toFixed(1)} kWp` : 'No panels yet'}
            {saveText && <em className={store.saveFailed ? 'bad' : store.isDirty ? 'waiting' : ''}> · {saveText}</em>}
          </span>
        </div>
      </div>

      <div className="studio-topbar-center">
        {VIEWS.map(v => (
          <button
            key={v.mode}
            className={`view-btn ${store.viewMode === v.mode ? 'active' : ''}`}
            aria-pressed={store.viewMode === v.mode}
            onClick={() => store.setViewMode(v.mode)}
            title={v.help}
          >
            {v.label}
          </button>
        ))}
      </div>

      <div className="studio-topbar-right">
        <button className="topbar-icon-btn" onClick={() => store.undo()} disabled={store.history.length === 0} title="Undo (Ctrl+Z)" aria-label="Undo">
          <Undo2 size={17} />
        </button>
        <button className="topbar-icon-btn" onClick={() => store.redo()} disabled={store.future.length === 0} title="Redo (Ctrl+Y)" aria-label="Redo">
          <Redo2 size={17} />
        </button>

        <button className="topbar-action-btn" onClick={onOpenLocationSelector} title="Choose the site on the map">
          <MapPin size={14} /> Location
        </button>

        <button className="topbar-action-btn" onClick={handleSolarAccess} disabled={computing || nothingDrawn}
          title="Work out how much sun each panel gets through the year">
          <SunDim size={14} /> {computing ? 'Checking…' : 'Check shading'}
        </button>

        <button
          className={`topbar-action-btn ${isSimRunning ? 'active' : ''}`}
          onClick={handleSolarSimulation}
          disabled={nothingDrawn}
          title="Watch the shadows move through a day in 3D"
        >
          {isSimRunning ? <Pause size={14} /> : <Sun size={14} />}
          {isSimRunning
            ? `${String(store.sunSimulation.hour).padStart(2, '0')}:${String(store.sunSimulation.minute).padStart(2, '0')}`
            : 'Play a day'}
        </button>

        <button className="topbar-action-btn save-btn" onClick={() => store.saveDesign()} title="Save (Ctrl+S)">
          <Save size={14} /> Save
        </button>

        {onUseInProposal && totalModules > 0 && (
          <button className="topbar-action-btn proposal-btn" onClick={onUseInProposal} title="Save, then make the proposal from this design">
            Use in Proposal
          </button>
        )}
      </div>
    </div>
  );
}
