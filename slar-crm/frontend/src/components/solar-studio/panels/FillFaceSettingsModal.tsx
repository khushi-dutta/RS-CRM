import { useStudioStore } from '../hooks/useStudioStore';
import { useState } from 'react';
import { X, Info } from 'lucide-react';
import { MODULE_DATABASE, matchesProjectType } from '../store/designStore';
import type { DesignRoof } from '../store/types';
import ModuleSelectorModal from './ModuleSelectorModal';

interface FillFaceSettingsModalProps {
  roof: DesignRoof;
  onClose: () => void;
  onFill: (settings: any) => void;
}

export default function FillFaceSettingsModal({ roof, onClose, onFill }: FillFaceSettingsModalProps) {
  const store = useStudioStore();

  // Default to a module matching the project category.
  const projectType = store.projectConfig?.type;
  const categoryDefault =
    MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) ||
    MODULE_DATABASE.find(m => matchesProjectType(m, projectType)) ||
    MODULE_DATABASE[0];

  // Local state for the settings form
  const [moduleId, setModuleId] = useState<string>(categoryDefault.id);
  const [showModuleSelector, setShowModuleSelector] = useState(false);
  
  const [bifacial, setBifacial] = useState(false);
  const [rackingType, setRackingType] = useState('Fixed tilt Mount');
  const [structureType, setStructureType] = useState('Default Fixed Tilt');
  
  const [tilt, setTilt] = useState(roof.tilt || 20);
  const [azimuth, setAzimuth] = useState(roof.azimuth || 180);
  const [tableSpacing, setTableSpacing] = useState(0.025);
  
  const [arrayRows, setArrayRows] = useState(1);
  const [arrayColumns, setArrayColumns] = useState(1);
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('portrait');
  const [mountHeight, setMountHeight] = useState(1.000);
  
  const [verticalModuleSpacing, setVerticalModuleSpacing] = useState(0.025);
  const [horizontalModuleSpacing, setHorizontalModuleSpacing] = useState(0.025);
  
  const [rowSpacingMode, setRowSpacingMode] = useState<'auto' | 'manual'>('auto');
  const [rowSpacing, setRowSpacing] = useState(1.473);

  const selectedModule = MODULE_DATABASE.find(m => m.id === moduleId) || MODULE_DATABASE[0];

  const handleFill = () => {
    onFill({
      moduleId,
      bifacial,
      rackingType,
      structureType,
      tilt,
      azimuth,
      tableSpacing,
      arrayRows,
      arrayColumns,
      orientation,
      mountHeight,
      verticalModuleSpacing,
      horizontalModuleSpacing,
      rowSpacingMode,
      rowSpacing
    });
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content" style={{ width: 'min(380px, calc(100vw - 24px))', padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', height: '90vh', maxHeight: 800 }}>
        
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid #262626', background: '#0a0a0a' }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Fill Face Settings</h2>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#a3a3a3', cursor: 'pointer' }}>
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px', overflowY: 'auto', flex: 1, background: '#000000' }}>
          
          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label" style={{ width: 120 }}>Module Selection</span>
            <button 
              style={{ flex: 1, textAlign: 'left', padding: '6px 10px', background: '#0a0a0a', border: '1px solid #262626', color: '#fff', borderRadius: 4, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              onClick={() => setShowModuleSelector(true)}
            >
              {selectedModule.brand} {selectedModule.model} - {selectedModule.wattage}W
            </button>
          </div>

          <div className="switch-container" style={{ marginBottom: 16 }}>
            <span className="panel-label">Bifacial</span>
            <label className="switch">
              <input type="checkbox" checked={bifacial} onChange={e => setBifacial(e.target.checked)} />
              <span className="slider"></span>
            </label>
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              Racking Type <Info size={14} color="#737373" />
            </span>
            <select className="panel-input" style={{ flex: 1, background: '#0a0a0a', textAlign: 'right' }} value={rackingType} onChange={e => setRackingType(e.target.value)}>
              <option>Fixed tilt Mount</option>
              <option>Flush Mount</option>
            </select>
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Structure Type</span>
            <select className="panel-input" style={{ flex: 1, background: '#0a0a0a', textAlign: 'right' }} value={structureType} onChange={e => setStructureType(e.target.value)}>
              <option>Default Fixed Tilt</option>
            </select>
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Tilt</span>
            <input type="number" className="panel-input" style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={tilt} onChange={e => setTilt(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Azimuth</span>
            <input type="number" className="panel-input" style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={azimuth} onChange={e => setAzimuth(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 24 }}>
            <span className="panel-label">Table Spacing</span>
            <input type="number" className="panel-input" step={0.001} style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={tableSpacing} onChange={e => setTableSpacing(Number(e.target.value))} />
          </div>

          <div className="panel-section-title" style={{ fontSize: 14, fontWeight: 600, color: '#fff', marginBottom: 16, textTransform: 'none', letterSpacing: 'normal' }}>
            Table Properties
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Array Rows</span>
            <input type="number" className="panel-input" style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={arrayRows} onChange={e => setArrayRows(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Array Columns</span>
            <input type="number" className="panel-input" style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={arrayColumns} onChange={e => setArrayColumns(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Orientation</span>
            <div style={{ display: 'flex', gap: 12, fontWeight: 500 }}>
              <span 
                style={{ cursor: 'pointer', color: orientation === 'landscape' ? '#fff' : '#737373' }}
                onClick={() => setOrientation('landscape')}
              >
                Landscape
              </span>
              <span 
                style={{ cursor: 'pointer', color: orientation === 'portrait' ? '#fff' : '#737373' }}
                onClick={() => setOrientation('portrait')}
              >
                Portrait
              </span>
            </div>
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              Mount Height <Info size={14} color="#737373" />
            </span>
            <input type="number" className="panel-input" step={0.001} style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={mountHeight} onChange={e => setMountHeight(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Vertical Module Spacing</span>
            <input type="number" className="panel-input" step={0.001} style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={verticalModuleSpacing} onChange={e => setVerticalModuleSpacing(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Horizontal Module Spacing</span>
            <input type="number" className="panel-input" step={0.001} style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={horizontalModuleSpacing} onChange={e => setHorizontalModuleSpacing(Number(e.target.value))} />
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Row Spacing Mode</span>
            <div style={{ display: 'flex', gap: 12, fontWeight: 500 }}>
              <span 
                style={{ cursor: 'pointer', color: rowSpacingMode === 'auto' ? '#fff' : '#737373' }}
                onClick={() => setRowSpacingMode('auto')}
              >
                Auto
              </span>
              <span 
                style={{ cursor: 'pointer', color: rowSpacingMode === 'manual' ? '#fff' : '#737373' }}
                onClick={() => setRowSpacingMode('manual')}
              >
                Manual
              </span>
            </div>
          </div>

          <div className="panel-field-row" style={{ alignItems: 'center', marginBottom: 16 }}>
            <span className="panel-label">Row Spacing</span>
            <input type="number" className="panel-input" step={0.001} style={{ width: 80, textAlign: 'right', background: '#0a0a0a' }} value={rowSpacing} onChange={e => setRowSpacing(Number(e.target.value))} disabled={rowSpacingMode === 'auto'} />
          </div>

        </div>

        {/* Footer */}
        <div style={{ padding: '16px 20px', borderTop: '1px solid #262626', background: '#0a0a0a', display: 'flex', gap: 12, justifyContent: 'center' }}>
          <button 
            style={{ padding: '8px 24px', background: 'transparent', border: '1px solid #262626', borderRadius: 4, color: '#fff', cursor: 'pointer' }}
            onClick={handleFill}
          >
            Fill Face
          </button>
          <button 
            style={{ padding: '8px 24px', background: 'transparent', border: '1px solid #262626', borderRadius: 4, color: '#fff', cursor: 'pointer' }}
            onClick={onClose}
          >
            Cancel
          </button>
        </div>

      </div>

      {showModuleSelector && (
        <ModuleSelectorModal 
          currentId={moduleId}
          category={projectType}
          onSelect={(id) => { setModuleId(id); setShowModuleSelector(false); }}
          onClose={() => setShowModuleSelector(false)}
        />
      )}
    </div>
  );
}
