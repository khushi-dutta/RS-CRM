// =============================================================================
// Energy Calculation Panel
// =============================================================================

import { Info } from 'lucide-react';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE } from '../store/designStore';

export default function EnergyCalculationPanel() {
  const store = useDesignStore();
  const { energyResults, subArrays, inverters } = store;

  // Count modules
  const moduleCount = subArrays.reduce((sum, sa) => sum + sa.modules.length, 0);
  const inverterCount = inverters.length;
  const optimizerCount = 0; // TODO: Add optimizer tracking

  const handleCalculate = async () => {
    if (moduleCount === 0) return;
    
    let totalWattage = 0;
    let mainPanelSpec = MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) || MODULE_DATABASE[0]; // fallback
    
    subArrays.forEach(sa => {
       const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
       if (spec) {
         mainPanelSpec = spec;
         totalWattage += sa.modules.length * spec.wattage;
       }
    });
    
    const systemKWp = totalWattage / 1000;
    const mainInverterSpec = inverters.length > 0 
      ? INVERTER_DATABASE.find(i => i.id === inverters[0].inverterSpecId) 
      : null;

    try {
      const response = await fetch((import.meta.env.VITE_API_URL || 'http://localhost:4000/api') + '/solar-engine/calculate', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('token') || ''}`
        },
        body: JSON.stringify({
          systemKw: systemKWp,
          tariffPerUnit: 8.0, // default assumption
          panelSpec: mainPanelSpec,
          inverterSpec: mainInverterSpec,
        })
      });
      
      const res = await response.json();
      if (res.success && res.data && res.data.generation) {
        const gen = res.data.generation;
        store.setEnergyResults({
          calculated: true,
          lastCalculatedAt: new Date(),
          annualGenerationMWh: gen.annualKwh / 1000,
          specGenKwhPerKwp: gen.specGen,
          performanceRatio: gen.performanceRatio,
          energyOffsetPct: 85, // Stub until load profiles are added
          systemKWp: systemKWp,
          monthlyBreakdown: gen.monthlyBreakdown.map((m: any) => m.kwh / 1000),
        });
      } else {
        console.error('Backend calculation error:', res.error);
      }
    } catch (err) {
      console.error('Failed to fetch energy calculation', err);
    }
  };

  const getTimeSinceCalculation = () => {
    if (!energyResults.lastCalculatedAt) return '';
    const minutes = Math.floor((Date.now() - energyResults.lastCalculatedAt.getTime()) / 60000);
    if (minutes === 0) return 'just now';
    if (minutes === 1) return '1 minute ago';
    return `${minutes} minutes ago`;
  };

  return (
    <div style={{ padding: '12px 16px' }}>
      {/* Module/Inverter Counts */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ color: '#94a3b8', fontSize: 12 }}>Module Quantity</span>
          <span style={{ color: '#f1f5f9', fontSize: 13, fontWeight: 600 }}>{moduleCount}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ color: '#94a3b8', fontSize: 12 }}>Inverter Quantity</span>
          <span style={{ color: '#f1f5f9', fontSize: 13, fontWeight: 600 }}>{inverterCount}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ color: '#94a3b8', fontSize: 12 }}>Optimizer Quantity</span>
          <span style={{ color: '#f1f5f9', fontSize: 13, fontWeight: 600 }}>{optimizerCount}</span>
        </div>
      </div>

      <div style={{ borderTop: '1px solid #2a2d3a', paddingTop: 16, marginBottom: 16 }} />

      {/* Energy Results */}
      {energyResults.calculated && (
        <>
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8', fontSize: 12 }}>Annual Generation</span>
                <button
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                  title="Total AC energy produced per year"
                >
                  <Info size={12} />
                </button>
              </div>
              <span style={{ color: '#f59e0b', fontSize: 14, fontWeight: 600 }}>
                {energyResults.annualGenerationMWh.toFixed(2)} MWh
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8', fontSize: 12 }}>Spec Gen</span>
                <button
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                  title="Specific generation: kWh produced per kWp installed per year"
                >
                  <Info size={12} />
                </button>
              </div>
              <span style={{ color: '#f1f5f9', fontSize: 13, fontWeight: 600 }}>
                {energyResults.specGenKwhPerKwp.toFixed(0)} kWh/kWp/year
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8', fontSize: 12 }}>Performance Ratio</span>
                <button
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                  title="Ratio of actual to theoretical energy output"
                >
                  <Info size={12} />
                </button>
              </div>
              <span style={{ color: '#f1f5f9', fontSize: 13, fontWeight: 600 }}>
                {energyResults.performanceRatio.toFixed(2)}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ color: '#94a3b8', fontSize: 12 }}>Energy Offset</span>
                <button
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#64748b',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'flex',
                  }}
                  title="Percentage of annual consumption covered by solar"
                >
                  <Info size={12} />
                </button>
              </div>
              <span style={{ color: '#10b981', fontSize: 13, fontWeight: 600 }}>
                {energyResults.energyOffsetPct.toFixed(0)} %
              </span>
            </div>
          </div>
        </>
      )}

      {/* Calculate Button */}
      <button
        onClick={handleCalculate}
        disabled={moduleCount === 0}
        style={{
          width: '100%',
          padding: '10px 16px',
          background: 'transparent',
          border: '1px solid #3b82f6',
          borderRadius: 6,
          color: moduleCount === 0 ? '#64748b' : '#3b82f6',
          fontSize: 13,
          fontWeight: 500,
          cursor: moduleCount === 0 ? 'not-allowed' : 'pointer',
          transition: 'all 0.2s',
        }}
        onMouseEnter={(e) => {
          if (moduleCount > 0) {
            e.currentTarget.style.background = '#3b82f6';
            e.currentTarget.style.color = 'white';
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = moduleCount === 0 ? '#64748b' : '#3b82f6';
        }}
      >
        {energyResults.calculated ? 'Recalculate Generation' : 'Calculate Generation'}
      </button>

      {/* PVsyst Export Button */}
      <button
        onClick={() => {
          const csv = store.exportPVsystLayout();
          const blob = new Blob([csv], { type: 'text/csv' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'pvsyst_layout.csv';
          a.click();
          URL.revokeObjectURL(url);
        }}
        disabled={moduleCount === 0}
        style={{
          width: '100%',
          padding: '10px 16px',
          background: 'transparent',
          border: '1px solid #10b981',
          borderRadius: 6,
          color: moduleCount === 0 ? '#64748b' : '#10b981',
          fontSize: 13,
          fontWeight: 500,
          cursor: moduleCount === 0 ? 'not-allowed' : 'pointer',
          transition: 'all 0.2s',
          marginTop: 8,
        }}
        onMouseEnter={(e) => {
          if (moduleCount > 0) {
            e.currentTarget.style.background = '#10b981';
            e.currentTarget.style.color = 'white';
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = moduleCount === 0 ? '#64748b' : '#10b981';
        }}
      >
        Export PVsyst CSV
      </button>

      {/* Last Updated */}
      {energyResults.calculated && (
        <div style={{ textAlign: 'center', marginTop: 8, color: '#64748b', fontSize: 11 }}>
          Last updated {getTimeSinceCalculation()}
        </div>
      )}
    </div>
  );
}
