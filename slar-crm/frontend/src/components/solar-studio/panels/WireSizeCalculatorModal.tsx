// =============================================================================
// Professional Wire Size Calculator Modal (Arka360-style)
// Comprehensive cable sizing with Indian & IEC standards
// =============================================================================

import { useState, useMemo } from 'react';
import { message } from 'antd';
import { X, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { calculateWireSize, type WireSizeInput } from '../engine/WireSizeCalc';

interface WireSizeCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultVoltage?: number;
  defaultCurrent?: number;
}

export default function WireSizeCalculatorModal({
  isOpen,
  onClose,
  defaultVoltage = 600,
  defaultCurrent = 10,
}: WireSizeCalculatorModalProps) {
  // Input states
  const [voltage, setVoltage] = useState(defaultVoltage);
  const [current, setCurrent] = useState(defaultCurrent);
  const [wireLength, setWireLength] = useState(20);
  const [cableType, setCableType] = useState<'copper' | 'aluminium'>('copper');
  const [allowableDrop, setAllowableDrop] = useState(1.0);
  const [ambientTemp, setAmbientTemp] = useState(45);
  const [cablesInConduit, setCablesInConduit] = useState(2);
  const [installationType, setInstallationType] = useState<'dc_string' | 'dc_main' | 'ac'>('dc_string');

  // Calculate result
  const result = useMemo(() => {
    return calculateWireSize({
      stringVoltageVoc: voltage,
      stringCurrentIsc: current,
      wireLengthM: wireLength,
      cableType,
      allowableDropPercent: allowableDrop,
      ambientTempC: ambientTemp,
      cablesInConduit,
    });
  }, [voltage, current, wireLength, cableType, allowableDrop, ambientTemp, cablesInConduit]);

  // Determine if result is safe
  const isSafe = result.voltageDropPercent <= allowableDrop;

  if (!isOpen) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div 
        className="modal-container" 
        style={{ maxWidth: '900px', width: '90%', maxHeight: '90vh', overflow: 'auto' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="modal-header" style={{ borderBottom: '2px solid #0ea5e9', background: 'linear-gradient(135deg, #0ea5e9 0%, #06b6d4 100%)' }}>
          <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: 'white', display: 'flex', alignItems: 'center', gap: 10 }}>
             Professional Wire Size Calculator
            <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.9 }}>(IS 694, IEC 60364, NEC)</span>
          </h2>
          <button onClick={onClose} className="modal-close-btn" style={{ color: 'white' }}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '24px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            {/* Left Column - Inputs */}
            <div>
              <h3 style={{ margin: '0 0 16px 0', fontSize: 16, fontWeight: 600, color: '#0ea5e9' }}>
                Cable Parameters
              </h3>

              {/* Installation Type */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Installation Type
                </label>
                <select 
                  value={installationType}
                  onChange={e => {
                    setInstallationType(e.target.value as any);
                    // Auto-adjust defaults based on type
                    if (e.target.value === 'dc_string') {
                      setVoltage(600);
                      setCurrent(10);
                      setAllowableDrop(1.5);
                    } else if (e.target.value === 'dc_main') {
                      setVoltage(650);
                      setCurrent(50);
                      setAllowableDrop(1.0);
                    } else {
                      setVoltage(230);
                      setCurrent(25);
                      setAllowableDrop(1.0);
                    }
                  }}
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                >
                  <option value="dc_string">DC String Cable (Panel to Combiner)</option>
                  <option value="dc_main">DC Main Cable (Combiner to Inverter)</option>
                  <option value="ac">AC Cable (Inverter to Grid)</option>
                </select>
              </div>

              {/* Voltage */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  System Voltage (V)
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>
                    {installationType.startsWith('dc') ? 'Voc for DC' : 'AC Voltage'}
                  </span>
                </label>
                <input
                  type="number"
                  value={voltage}
                  onChange={e => setVoltage(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                />
              </div>

              {/* Current */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Operating Current (A)
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>
                    {installationType.startsWith('dc') ? 'Isc for DC' : 'Rated AC Current'}
                  </span>
                </label>
                <input
                  type="number"
                  value={current}
                  onChange={e => setCurrent(Number(e.target.value))}
                  step="0.1"
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                />
              </div>

              {/* Wire Length */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Cable Length (meters)
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>One-way distance</span>
                </label>
                <input
                  type="number"
                  value={wireLength}
                  onChange={e => setWireLength(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                />
              </div>

              {/* Cable Type */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Conductor Material
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    onClick={() => setCableType('copper')}
                    style={{
                      padding: '10px',
                      background: cableType === 'copper' ? '#0ea5e9' : '#1e293b',
                      border: `2px solid ${cableType === 'copper' ? '#0ea5e9' : '#334155'}`,
                      borderRadius: '6px',
                      color: cableType === 'copper' ? 'white' : '#94a3b8',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                    }}
                  >
                     Copper
                  </button>
                  <button
                    onClick={() => setCableType('aluminium')}
                    style={{
                      padding: '10px',
                      background: cableType === 'aluminium' ? '#0ea5e9' : '#1e293b',
                      border: `2px solid ${cableType === 'aluminium' ? '#0ea5e9' : '#334155'}`,
                      borderRadius: '6px',
                      color: cableType === 'aluminium' ? 'white' : '#94a3b8',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s',
                    }}
                  >
                     Aluminium
                  </button>
                </div>
              </div>

              <h3 style={{ margin: '24px 0 16px 0', fontSize: 16, fontWeight: 600, color: '#0ea5e9' }}>
                Environmental Factors
              </h3>

              {/* Allowable Voltage Drop */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Max Allowable Voltage Drop (%)
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>
                    IEC: 1-1.5% recommended
                  </span>
                </label>
                <input
                  type="number"
                  value={allowableDrop}
                  onChange={e => setAllowableDrop(Number(e.target.value))}
                  step="0.1"
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                />
              </div>

              {/* Ambient Temperature */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Ambient Temperature (°C)
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>45°C typical for Indian roofs</span>
                </label>
                <input
                  type="number"
                  value={ambientTemp}
                  onChange={e => setAmbientTemp(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                />
              </div>

              {/* Cables in Conduit */}
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>
                  Cables in Conduit/Tray
                  <span style={{ marginLeft: 8, fontSize: 11, color: '#64748b' }}>Grouping factor</span>
                </label>
                <select
                  value={cablesInConduit}
                  onChange={e => setCablesInConduit(Number(e.target.value))}
                  style={{
                    width: '100%',
                    padding: '10px',
                    background: '#1e293b',
                    border: '1px solid #334155',
                    borderRadius: '6px',
                    color: '#e2e8f0',
                    fontSize: 14,
                  }}
                >
                  <option value={2}>2 cables (Typical +/-)</option>
                  <option value={3}>3 cables</option>
                  <option value={4}>4 cables</option>
                  <option value={6}>6 cables</option>
                  <option value={8}>8+ cables</option>
                </select>
              </div>
            </div>

            {/* Right Column - Results */}
            <div>
              <h3 style={{ margin: '0 0 16px 0', fontSize: 16, fontWeight: 600, color: '#10b981' }}>
                Calculation Results
              </h3>

              {/* Status Badge */}
              <div style={{
                padding: '12px 16px',
                background: isSafe ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                border: `2px solid ${isSafe ? '#10b981' : '#ef4444'}`,
                borderRadius: '8px',
                marginBottom: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}>
                {isSafe ? (
                  <CheckCircle2 size={20} color="#10b981" />
                ) : (
                  <AlertCircle size={20} color="#ef4444" />
                )}
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: isSafe ? '#10b981' : '#ef4444' }}>
                    {isSafe ? 'SAFE - Within Limits' : 'WARNING - Exceeds Voltage Drop Limit'}
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    {isSafe 
                      ? 'Cable size meets all safety requirements'
                      : 'Consider increasing cable size or reducing length'}
                  </div>
                </div>
              </div>

              {/* Design Current */}
              <div style={{
                padding: '12px',
                background: '#1e293b',
                borderRadius: '8px',
                marginBottom: 12,
              }}>
                <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Design Current (125% Safety Factor)</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#0ea5e9' }}>
                  {(current * 1.25).toFixed(2)} A
                </div>
              </div>

              {/* Minimum Area for Voltage Drop */}
              <div style={{
                padding: '12px',
                background: '#1e293b',
                borderRadius: '8px',
                marginBottom: 12,
              }}>
                <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                  Min. Cross-Section (Voltage Drop Limit)
                  <Info size={14} />
                </div>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#f59e0b' }}>
                  {result.minCrossSectionMm2} mm²
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                  ρ = {cableType === 'copper' ? '0.021' : '0.033'} Ω·mm²/m at 70°C
                </div>
              </div>

              {/* Required Ampacity */}
              <div style={{
                padding: '12px',
                background: '#1e293b',
                borderRadius: '8px',
                marginBottom: 12,
              }}>
                <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Required Ampacity (After Derating)</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: '#8b5cf6' }}>
                  {result.requiredAmpacityA} A
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                  Derating Factor: {result.deratingFactor} (temp + grouping)
                </div>
              </div>

              {/* Recommended Cable Size - HIGHLIGHTED */}
              <div style={{
                padding: '16px',
                background: 'linear-gradient(135deg, rgba(16, 185, 129, 0.15) 0%, rgba(5, 150, 105, 0.15) 100%)',
                border: '3px solid #10b981',
                borderRadius: '10px',
                marginBottom: 16,
              }}>
                <div style={{ fontSize: 13, color: '#6ee7b7', marginBottom: 6, fontWeight: 600 }}>
                   RECOMMENDED CABLE SIZE
                </div>
                <div style={{ fontSize: 32, fontWeight: 900, color: '#10b981', lineHeight: 1 }}>
                  {result.recommendedSizeMm2} mm²
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 8 }}>
                  {cableType === 'copper' ? 'Copper' : 'Aluminium'} conductor • XLPE 90°C insulation
                </div>
              </div>

              {/* Actual Voltage Drop */}
              <div style={{
                padding: '12px',
                background: '#1e293b',
                borderRadius: '8px',
                marginBottom: 12,
              }}>
                <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 4 }}>Actual Voltage Drop</div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
                  <div style={{ fontSize: 20, fontWeight: 700, color: result.voltageDropPercent <= allowableDrop ? '#10b981' : '#ef4444' }}>
                    {result.voltageDrop} V
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 600, color: result.voltageDropPercent <= allowableDrop ? '#10b981' : '#ef4444' }}>
                    ({result.voltageDropPercent}%)
                  </div>
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                  Limit: {allowableDrop}% ({(voltage * allowableDrop / 100).toFixed(2)} V)
                </div>
              </div>

              {/* Cable Specification */}
              <div style={{
                padding: '12px',
                background: 'rgba(59, 130, 246, 0.1)',
                border: '1px solid #3b82f6',
                borderRadius: '8px',
              }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#60a5fa', marginBottom: 8 }}>
                   Cable Specification
                </div>
                <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.6 }}>
                  {installationType === 'dc_string' && (
                    <>
                      • {result.recommendedSizeMm2} mm² {cableType === 'copper' ? 'Copper' : 'Aluminium'}<br />
                      • Single Core Solar Cable<br />
                      • XLPE 90°C, 1.8 kV rated<br />
                      • UV & Weather Resistant<br />
                      • EN 50618 / IEC 62930 Compliant<br />
                      • Sunlight resistant outer sheath
                    </>
                  )}
                  {installationType === 'dc_main' && (
                    <>
                      • {result.recommendedSizeMm2} mm² {cableType === 'copper' ? 'Copper' : 'Aluminium'}<br />
                      • Single Core DC Cable<br />
                      • XLPE 90°C, 1.8 kV rated<br />
                      • EN 50618 / IEC 62930<br />
                      • Low smoke, halogen-free (LSZH) optional
                    </>
                  )}
                  {installationType === 'ac' && (
                    <>
                      • {result.recommendedSizeMm2} mm² {cableType === 'copper' ? 'Copper' : 'Aluminium'}<br />
                      • 3-Core or 4-Core (for 3-phase)<br />
                      • PVC/XLPE 90°C, 1.1 kV<br />
                      • IS 694 / IEC 60502 Compliant<br />
                      • FR-LSH Grade for safety
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Info */}
          <div style={{
            marginTop: 24,
            padding: '16px',
            background: 'rgba(100, 116, 139, 0.1)',
            borderRadius: '8px',
            border: '1px solid #475569',
          }}>
            <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.6 }}>
              <strong style={{ color: '#cbd5e1' }}>Standards Referenced:</strong><br />
              • IS 694:2010 - PVC Insulated Cables for Working Voltages up to 1100V<br />
              • IEC 60364-7-712 - Solar Photovoltaic (PV) Power Supply Systems<br />
              • IEC 62930 / EN 50618 - DC Cables for Photovoltaic Systems<br />
              • NEC Article 690 - Solar Photovoltaic Systems (USA)<br />
              • CEA (Central Electricity Authority) - Installation & Safety of Utilization
            </div>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="modal-footer" style={{ borderTop: '1px solid #334155', padding: '16px 24px', display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
          <button
            onClick={() => {
              // Copy results to clipboard
              const text = `
Wire Size Calculator Results:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Installation: ${installationType.replace('_', ' ').toUpperCase()}
System: ${voltage}V, ${current}A, ${wireLength}m
Material: ${cableType.charAt(0).toUpperCase() + cableType.slice(1)}

Recommended Cable Size: ${result.recommendedSizeMm2} mm²
Voltage Drop: ${result.voltageDrop}V (${result.voltageDropPercent}%)
Design Current: ${(current * 1.25).toFixed(2)}A
Required Ampacity: ${result.requiredAmpacityA}A
Derating Factor: ${result.deratingFactor}

Status: ${isSafe ? 'SAFE ' : 'WARNING '}
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
              `.trim();
              navigator.clipboard.writeText(text);
              message.success('Results copied to clipboard');
            }}
            style={{
              padding: '10px 20px',
              background: '#334155',
              border: '1px solid #475569',
              borderRadius: '6px',
              color: '#e2e8f0',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
             Copy Results
          </button>
          <button
            onClick={onClose}
            style={{
              padding: '10px 20px',
              background: '#0ea5e9',
              border: 'none',
              borderRadius: '6px',
              color: 'white',
              fontSize: 14,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
