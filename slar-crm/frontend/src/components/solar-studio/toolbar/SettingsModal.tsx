import { useStudioStore } from '../hooks/useStudioStore';
import { X } from 'lucide-react';

export default function SettingsModal({ isOpen, onClose }: { isOpen: boolean, onClose: () => void }) {
  const store = useStudioStore();

  if (!isOpen) return null;

  return (
    <div className="studio-modal-overlay" onClick={onClose}>
      <div className="studio-modal" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ margin: 0 }}>Project Settings</h3>
          <button className="modal-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="panel-field" style={{ marginBottom: 16 }}>
          <span className="panel-label">Scale (px/meter)</span>
          <input 
            type="number" 
            className="panel-input" 
            value={store.pxPerMeter}
            onChange={e => store.setPxPerMeter(Number(e.target.value) || 20)} 
          />
        </div>

        <div className="panel-field" style={{ marginBottom: 16 }}>
          <span className="panel-label">Site Latitude</span>
          <input 
            type="number" 
            className="panel-input" 
            value={store.latitude} 
            step="0.1"
            onChange={e => store.setLatitude?.(Number(e.target.value) || 28.6)} 
          />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24 }}>
          <button className="panel-btn panel-btn-primary" onClick={onClose} style={{ width: 'auto', padding: '8px 24px' }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
