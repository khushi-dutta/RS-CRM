import { useStudioStore } from '../hooks/useStudioStore';
import { useState } from 'react';
import { X, Info } from 'lucide-react';
import { INVERTER_DATABASE } from '../store/designStore';

export default function AutoStringModal({ onClose }: { onClose: () => void }) {
  const store = useStudioStore();
  const [stringingMethod, setStringingMethod] = useState<'overload' | 'equal'>('overload');
  const [orientationMethod, setOrientationMethod] = useState<'single' | 'mixed'>('single');
  const [selectedInverter, setSelectedInverter] = useState<string>('auto');

  // List existing inverters on the roof
  const existingInverters = store.inverters.map(inv => {
    const spec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
    return {
      value: inv.id,
      label: `[Existing] ${spec?.brand || 'Unknown'} ${spec?.model || 'Inverter'}`,
      isExisting: true
    };
  });

  // List available inverters from database
  const availableInverters = INVERTER_DATABASE.map(spec => ({
    value: spec.id,
    label: `${spec.brand} ${spec.model}`,
    isExisting: false
  }));

  const inverterOptions = [
    { value: 'auto', label: 'Pick the best one for me', isExisting: false },
    ...existingInverters,
    ...availableInverters
  ];

  const handleApply = () => {
    store.autoStringModules({
      method: stringingMethod,
      orientation: orientationMethod,
      inverterId: selectedInverter
    });
    onClose();
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
      backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 1000,
      display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 12,
      boxSizing: 'border-box',
    }}>
      <div style={{
        backgroundColor: '#fff', borderRadius: 8, width: 'min(400px, 100%)',
        maxHeight: '90vh', overflowY: 'auto',
        boxShadow: '0 10px 25px rgba(0,0,0,0.2)', padding: '24px clamp(16px, 5vw, 32px)'
      }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24, borderBottom: '1px solid #e2e8f0', paddingBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0f172a' }}>Wire the panels automatically</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
            <X size={20} />
          </button>
        </div>

        {/* Stringing Method */}
        <div style={{ marginBottom: 24 }}>
          <label style={{ display: 'block', fontSize: 14, color: '#64748b', marginBottom: 12 }}>How to group the panels</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#0f172a', fontWeight: 500 }}>
              <input 
                type="radio" 
                name="stringingMethod" 
                checked={stringingMethod === 'overload'} 
                onChange={() => setStringingMethod('overload')}
                style={{ width: 18, height: 18, accentColor: '#2563eb' }}
              />
              As many as each input takes <Info size={14} color="#94a3b8" />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#0f172a', fontWeight: 500 }}>
              <input 
                type="radio" 
                name="stringingMethod" 
                checked={stringingMethod === 'equal'} 
                onChange={() => setStringingMethod('equal')}
                style={{ width: 18, height: 18, accentColor: '#2563eb' }}
              />
              Same number in every string <Info size={14} color="#94a3b8" />
            </label>
          </div>
        </div>

        {/* Orientation Method */}
        <div style={{ marginBottom: 24 }}>
          <label style={{ display: 'block', fontSize: 14, color: '#64748b', marginBottom: 12 }}>Panels that face different ways</label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#0f172a', fontWeight: 500 }}>
              <input 
                type="radio" 
                name="orientationMethod" 
                checked={orientationMethod === 'single'} 
                onChange={() => setOrientationMethod('single')}
                style={{ width: 18, height: 18, accentColor: '#2563eb' }}
              />
              Keep apart (recommended) <Info size={14} color="#94a3b8" />
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', color: '#0f172a', fontWeight: 500 }}>
              <input 
                type="radio" 
                name="orientationMethod" 
                checked={orientationMethod === 'mixed'} 
                onChange={() => setOrientationMethod('mixed')}
                style={{ width: 18, height: 18, accentColor: '#2563eb' }}
              />
              Allow in one string <Info size={14} color="#94a3b8" />
            </label>
          </div>
        </div>

        {/* Inverter Selection */}
        <div style={{ marginBottom: 32 }}>
          <label style={{ display: 'block', fontSize: 14, color: '#64748b', marginBottom: 12 }}>Inverter</label>
          <select 
            value={selectedInverter} 
            onChange={(e) => setSelectedInverter(e.target.value)}
            style={{ width: '100%', padding: '10px 12px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 14, outline: 'none' }}
          >
            {inverterOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {/* Footer Buttons */}
        <div style={{ display: 'flex', gap: 12, borderTop: '2px solid #e2e8f0', paddingTop: 24 }}>
          <button 
            onClick={onClose}
            style={{ flex: 1, padding: '10px 0', border: '1px solid #cbd5e1', backgroundColor: '#fff', color: '#64748b', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}
          >
            Cancel
          </button>
          <button 
            onClick={handleApply}
            style={{ flex: 1, padding: '10px 0', border: 'none', backgroundColor: '#3b82f6', color: '#fff', borderRadius: 6, fontWeight: 600, cursor: 'pointer' }}
          >
            Wire the panels
          </button>
        </div>
      </div>
    </div>
  );
}
