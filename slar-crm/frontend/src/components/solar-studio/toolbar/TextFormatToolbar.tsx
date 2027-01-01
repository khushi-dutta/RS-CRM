import { useStudioStore } from '../hooks/useStudioStore';
import { Bold, Italic } from 'lucide-react';

export default function TextFormatToolbar() {
  const store = useStudioStore();
  const selectedId = store.selectedIds[0];
  const selectedType = store.selectedType;

  if (selectedType !== 'textBlock' || !selectedId) return null;

  const tb = store.textBlocks.find((t) => t.id === selectedId);
  if (!tb) return null;

  const handleUpdate = (updates: Partial<typeof tb>) => {
    store.updateTextBlock(tb.id, updates);
  };

  return (
    <div className="text-format-toolbar" style={{
      position: 'absolute',
      top: 12,
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: 100,
      maxWidth: 'calc(100vw - 24px)',
      background: '#1a1d27ee',
      border: '1px solid #2a2d3a',
      borderRadius: 6,
      padding: '6px 12px',
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      color: '#e2e8f0',
      fontSize: 12,
      boxShadow: '0 4px 6px rgba(0,0,0,0.3)',
      backdropFilter: 'blur(4px)',
      overflowX: 'auto',
    }}>
      {/* Size */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Size</span>
        <input
          type="number"
          value={tb.fontSize || 16}
          onChange={(e) => handleUpdate({ fontSize: Number(e.target.value) })}
          style={{ width: 40, background: '#0f1117', border: '1px solid #2a2d3a', color: 'white', padding: '2px 4px', borderRadius: 4 }}
        />
      </div>

      {/* Font Color */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Color</span>
        <input
          type="color"
          value={tb.color || '#ffffff'}
          onChange={(e) => handleUpdate({ color: e.target.value })}
          style={{ width: 24, height: 24, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
        />
      </div>

      {/* Font */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Font</span>
        <select
          value={tb.font || 'Arial'}
          onChange={(e) => handleUpdate({ font: e.target.value })}
          style={{ background: '#0f1117', border: '1px solid #2a2d3a', color: 'white', padding: '2px 4px', borderRadius: 4 }}
        >
          <option value="Arial">Arial</option>
          <option value="Helvetica">Helvetica</option>
          <option value="Times New Roman">Times New Roman</option>
          <option value="Courier New">Courier</option>
          <option value="Verdana">Verdana</option>
        </select>
      </div>

      {/* B / I */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <button
          onClick={() => handleUpdate({ isBold: !tb.isBold })}
          style={{
            padding: 4, borderRadius: 4, background: tb.isBold ? '#2563eb' : 'transparent',
            border: '1px solid', borderColor: tb.isBold ? '#2563eb' : '#2a2d3a', color: 'white',
            cursor: 'pointer'
          }}
        >
          <Bold size={14} />
        </button>
        <button
          onClick={() => handleUpdate({ isItalic: !tb.isItalic })}
          style={{
            padding: 4, borderRadius: 4, background: tb.isItalic ? '#2563eb' : 'transparent',
            border: '1px solid', borderColor: tb.isItalic ? '#2563eb' : '#2a2d3a', color: 'white',
            cursor: 'pointer'
          }}
        >
          <Italic size={14} />
        </button>
      </div>

      <div style={{ width: 1, height: 16, background: '#2a2d3a' }} />

      {/* Shape Width */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Shape Width</span>
        <input
          type="number"
          min={0}
          value={tb.shapeWidth ?? 1}
          onChange={(e) => handleUpdate({ shapeWidth: Number(e.target.value) })}
          style={{ width: 40, background: '#0f1117', border: '1px solid #2a2d3a', color: 'white', padding: '2px 4px', borderRadius: 4 }}
        />
      </div>

      {/* Shape Color */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Shape Color</span>
        <input
          type="color"
          value={tb.shapeColor || '#94a3b8'}
          onChange={(e) => handleUpdate({ shapeColor: e.target.value })}
          style={{ width: 24, height: 24, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
        />
      </div>

      <div style={{ width: 1, height: 16, background: '#2a2d3a' }} />

      {/* Text Input */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span>Text</span>
        <input
          type="text"
          value={tb.text}
          onChange={(e) => handleUpdate({ text: e.target.value })}
          style={{ width: 120, background: '#ffffff', border: '1px solid #2a2d3a', color: '#000000', padding: '2px 6px', borderRadius: 4, outline: 'none' }}
          autoFocus
        />
      </div>
    </div>
  );
}
