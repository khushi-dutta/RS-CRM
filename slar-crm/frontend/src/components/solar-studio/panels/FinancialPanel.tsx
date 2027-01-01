// =============================================================================
// Financial Panel — turns the energy estimate into project economics.
//
// Reads year-1 generation, system size and annual consumption from the store,
// takes a few editable assumptions (tariff, cost/Wp, subsidy, export rate) and
// shows CapEx → subsidy → net CapEx, year-1 savings, payback, IRR, NPV, LCOE,
// lifetime savings and CO₂ offset via the shared FinancialEngine.
// =============================================================================

import { useMemo, useState } from 'react';
import { useDesignStore, MODULE_DATABASE, INVERTER_DATABASE, getEffectiveInverters } from '../store/designStore';
import { calculateFinancials } from '../engine/FinancialEngine';
import type { ProposalData } from './ProposalDocument';

const inr = (v: number) =>
  '₹' + Math.round(v).toLocaleString('en-IN');

function Row({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
      <span style={{ color: '#94a3b8', fontSize: 12 }}>{label}</span>
      <span style={{ color: accent ?? '#f1f5f9', fontSize: 13, fontWeight: 600 }}>{value}</span>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  background: '#0f0f0f',
  border: '1px solid #2a2d3a',
  borderRadius: 6,
  color: '#f1f5f9',
  fontSize: 13,
};

export default function FinancialPanel() {
  const store = useDesignStore();
  const { energyResults, annualConsumptionKwh } = store;

  // Editable assumptions (kept local — no store schema change required).
  const [tariffRate, setTariffRate] = useState(8);     // ₹/kWh
  const [capExPerWp, setCapExPerWp] = useState(52);    // ₹/Wp turnkey
  const [exportRate, setExportRate] = useState(2);     // ₹/kWh surplus export
  const [subsidyOn, setSubsidyOn] = useState(true);    // PM Surya Ghar

  const annualGenerationKwh = energyResults.annualGenerationMWh * 1000;
  const systemKwp = energyResults.systemKWp;

  const result = useMemo(() => {
    if (!energyResults.calculated || systemKwp <= 0 || annualGenerationKwh <= 0) return null;
    return calculateFinancials({
      systemKwp,
      annualGenerationKwh,
      annualConsumptionKwh: annualConsumptionKwh ?? undefined,
      capExPerWp,
      tariff: { mode: 'flat', flatRatePerKwh: tariffRate },
      exportRatePerKwh: exportRate,
      subsidy: { scheme: subsidyOn ? 'pm-surya-ghar' : 'none' },
    });
  }, [energyResults.calculated, systemKwp, annualGenerationKwh, annualConsumptionKwh, tariffRate, capExPerWp, exportRate, subsidyOn]);

  const [generating, setGenerating] = useState(false);

  const handleDownloadProposal = async () => {
    if (!result) return;
    setGenerating(true);
    try {
      const subArrays = store.subArrays;
      const moduleCount = subArrays.reduce((n, sa) => n + sa.modules.length, 0);
      const firstSpec = subArrays
        .map(sa => (sa.modules.length ? MODULE_DATABASE.find(m => m.id === sa.moduleSpecId) : undefined))
        .find(Boolean);
      const moduleModel = firstSpec ? `${firstSpec.brand} ${firstSpec.model} (${firstSpec.wattage}W)` : '—';

      const effectiveInverters = getEffectiveInverters(store.inverters, store.subArrays, store.projectConfig);
      const invGroups = new Map<string, number>();
      for (const inv of effectiveInverters) {
        const spec = INVERTER_DATABASE.find(x => x.id === inv.inverterSpecId);
        const key = spec ? `${spec.brand} ${spec.model}` : 'Inverter';
        invGroups.set(key, (invGroups.get(key) ?? 0) + (inv.quantity || 1));
      }
      const inverterSummary = invGroups.size
        ? Array.from(invGroups, ([k, q]) => `${q} x ${k}`).join(', ')
        : '—';

      const loc = store.locationData;
      const address = loc?.address || (loc ? `${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}` : '');

      const data: ProposalData = {
        projectName: store.projectName,
        address,
        date: new Date().toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' }),
        system: { dcKwp: systemKwp, moduleCount, moduleModel, inverterSummary },
        energy: {
          annualKwh: annualGenerationKwh,
          specificYield: energyResults.specGenKwhPerKwp,
          performanceRatio: energyResults.performanceRatio,
          co2OffsetTonnesYear1: (annualGenerationKwh * 0.71) / 1000,
        },
        finance: result,
        assumptions: { tariffRate, capExPerWp, exportRate, subsidy: subsidyOn },
      };
      // Lazy-load the PDF renderer (@react-pdf/renderer is heavy) so it only
      // ships to users who actually export a proposal, keeping it out of the
      // initial bundle.
      const { downloadProposal } = await import('./ProposalDocument');
      await downloadProposal(data);
    } catch (e) {
      console.error('Proposal generation failed', e);
    } finally {
      setGenerating(false);
    }
  };

  if (!energyResults.calculated) {
    return (
      <div style={{ padding: '12px 16px', color: '#64748b', fontSize: 12 }}>
        Run <strong style={{ color: '#94a3b8' }}>Calculate Generation</strong> first to see the financial analysis.
      </div>
    );
  }

  return (
    <div style={{ padding: '12px 16px' }}>
      {/* Assumptions */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 14 }}>
        <div>
          <label style={{ color: '#94a3b8', fontSize: 11, display: 'block', marginBottom: 4 }}>Tariff (₹/kWh)</label>
          <input type="number" min={0} step={0.5} value={tariffRate} style={inputStyle}
            onChange={(e) => setTariffRate(Math.max(0, Number(e.target.value)))} />
        </div>
        <div>
          <label style={{ color: '#94a3b8', fontSize: 11, display: 'block', marginBottom: 4 }}>Cost (₹/Wp)</label>
          <input type="number" min={0} step={1} value={capExPerWp} style={inputStyle}
            onChange={(e) => setCapExPerWp(Math.max(0, Number(e.target.value)))} />
        </div>
        <div>
          <label style={{ color: '#94a3b8', fontSize: 11, display: 'block', marginBottom: 4 }}>Export (₹/kWh)</label>
          <input type="number" min={0} step={0.5} value={exportRate} style={inputStyle}
            onChange={(e) => setExportRate(Math.max(0, Number(e.target.value)))} />
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <label style={{ color: '#94a3b8', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={subsidyOn} onChange={(e) => setSubsidyOn(e.target.checked)} />
            PM Surya Ghar
          </label>
        </div>
      </div>

      {result && (
        <>
          <div style={{ borderTop: '1px solid #2a2d3a', paddingTop: 12, marginBottom: 12 }}>
            <Row label="Gross CapEx" value={inr(result.capExTotal)} />
            {result.subsidyAmount > 0 && (
              <Row label="Subsidy" value={'– ' + inr(result.subsidyAmount)} accent="#10b981" />
            )}
            <Row label="Net Investment" value={inr(result.netCapEx)} accent="#f59e0b" />
          </div>

          <div style={{ borderTop: '1px solid #2a2d3a', paddingTop: 12, marginBottom: 12 }}>
            <Row label="Year-1 Savings" value={inr(result.year1Savings)} accent="#10b981" />
            <Row
              label="Payback (simple)"
              value={result.simplePaybackYears !== null ? `${result.simplePaybackYears} yrs` : '—'}
            />
            <Row
              label="Payback (discounted)"
              value={result.discountedPaybackYears !== null ? `${result.discountedPaybackYears} yrs` : '—'}
            />
            <Row label="ROI (lifetime)" value={`${result.roiPct}%`} />
            <Row label="IRR" value={result.irrPct !== null ? `${result.irrPct}%` : '—'} />
            <Row label="NPV (8%)" value={inr(result.npv)} accent={result.npv >= 0 ? '#10b981' : '#ef4444'} />
            <Row label="LCOE" value={`₹${result.lcoePerKwh}/kWh`} />
          </div>

          <div style={{ borderTop: '1px solid #2a2d3a', paddingTop: 12 }}>
            <Row label="Lifetime Savings (25 yr)" value={inr(result.lifetimeSavings)} accent="#10b981" />
            <Row label="CO₂ Offset (lifetime)" value={`${result.co2OffsetTonnesLifetime} t`} />
          </div>

          <button
            onClick={handleDownloadProposal}
            disabled={generating}
            style={{
              width: '100%',
              marginTop: 14,
              padding: '10px 16px',
              background: '#0f766e',
              border: 'none',
              borderRadius: 6,
              color: '#fff',
              fontSize: 13,
              fontWeight: 600,
              cursor: generating ? 'wait' : 'pointer',
              opacity: generating ? 0.7 : 1,
            }}
          >
            {generating ? 'Generating…' : 'Download Proposal (PDF)'}
          </button>

          <div style={{ marginTop: 10, color: '#64748b', fontSize: 10, lineHeight: 1.5 }}>
            Net-metering with annual netting; {result.cashflows.length}-yr horizon, 0.5%/yr degradation,
            3% tariff escalation, 8% discount rate. Adjust assumptions above.
          </div>
        </>
      )}
    </div>
  );
}
