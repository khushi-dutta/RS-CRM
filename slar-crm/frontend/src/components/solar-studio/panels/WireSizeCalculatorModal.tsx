// =============================================================================
// Wire Size Calculator Modal (Arka360-style)
// -----------------------------------------------------------------------------
// Two tabs:
//   • DC Wire Sizing — one collapsible card per string (Panel → Inverter)
//   • AC Wire Sizing — configurable component chain (Inverter → … → Utility)
// Each segment is independently configurable and feeds a live results table
// with: Calculated/Actual size, Derating, Cable capacity, Derated current,
// V-Drop, Power Loss, %Power Loss, %V-Drop.
// =============================================================================

import { useStudioStore } from '../hooks/useStudioStore';
import { useState, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  computeSegment,
  STANDARD_WIRE_SIZES,
  type PhaseType,
  type SegmentResult,
} from '../engine/WireSizeCalc';
import { MODULE_DATABASE, INVERTER_DATABASE, getEffectiveInverters } from '../store/designStore';
import { calculateStringWireLength3D } from '../engine/WireRoutingEngine';
import { useIsMobile } from '../hooks/useIsMobile';

interface WireSizeCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type CableType = 'copper' | 'aluminium';

// Per-segment editable parameters
interface SegmentParams {
  cableType: CableType;
  wireLengthM: number;
  phaseType: PhaseType;
  allowableDropPercent: number;
  safetyMarginPercent: number;
  runs: number;
  deratingFactor: number;
  actualSizeMm2: number | 'auto';
  bomDescription: string;
}

const DEFAULT_DC_PARAMS: SegmentParams = {
  cableType: 'copper',
  wireLengthM: 25,
  phaseType: 'dc',
  allowableDropPercent: 2,
  safetyMarginPercent: 25,
  runs: 1,
  deratingFactor: 0.8,
  actualSizeMm2: 'auto',
  bomDescription: '',
};

const DEFAULT_AC_PARAMS: SegmentParams = {
  ...DEFAULT_DC_PARAMS,
  phaseType: 'three',
};

// ─── AC wiring configurations (chain of nodes between Inverter & Utility) ─────
// Node codes: ACDB = AC Distribution Board, PM = Production Meter, AC = AC Disconnect
const NODE_LABELS: Record<string, string> = {
  ACDB: 'ACDB',
  PM: 'Production Meter',
  AC: 'AC Disconnect',
};

const AC_CONFIGURATIONS: { value: string; nodes: string[] }[] = [
  { value: 'ACDB', nodes: ['ACDB'] },
  { value: 'ACDB-PM', nodes: ['ACDB', 'PM'] },
  { value: 'ACDB-PM-AC', nodes: ['ACDB', 'PM', 'AC'] },
  { value: 'PM-AC', nodes: ['PM', 'AC'] },
  { value: 'PM-AC-AC', nodes: ['PM', 'AC', 'AC'] },
  { value: 'AC-PM-AC', nodes: ['AC', 'PM', 'AC'] },
  { value: 'AC-AC-PM', nodes: ['AC', 'AC', 'PM'] },
];

// Build ordered segment labels for an AC configuration
function buildAcSegments(configValue: string): { key: string; from: string; to: string }[] {
  const config = AC_CONFIGURATIONS.find(c => c.value === configValue) ?? AC_CONFIGURATIONS[0];
  const chain = ['Inverter 1', ...config.nodes.map((n, i) => labelForNode(n, config.nodes, i)), 'Utility Meter'];
  const segs: { key: string; from: string; to: string }[] = [];
  for (let i = 0; i < chain.length - 1; i++) {
    segs.push({ key: `${configValue}-${i}`, from: chain[i], to: chain[i + 1] });
  }
  return segs;
}

// Disambiguate repeated node codes (e.g. two AC Disconnects)
function labelForNode(code: string, nodes: string[], index: number): string {
  const label = NODE_LABELS[code] ?? code;
  const sameBefore = nodes.slice(0, index).filter(n => n === code).length;
  const sameTotal = nodes.filter(n => n === code).length;
  return sameTotal > 1 ? `${label} ${sameBefore + 1}` : label;
}

export default function WireSizeCalculatorModal({ isOpen, onClose }: WireSizeCalculatorModalProps) {
  const store = useStudioStore();
  const isMobile = useIsMobile();
  const [activeTab, setActiveTab] = useState<'dc' | 'ac'>('dc');
  const [acConfig, setAcConfig] = useState<string>('PM-AC');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [dcParams, setDcParams] = useState<Record<string, SegmentParams>>({});
  const [acParams, setAcParams] = useState<Record<string, SegmentParams>>({});

  // ─── Derive DC string definitions from the design ──────────────────────────
  const dcStrings = useMemo(() => {
    const out: {
      key: string;
      label: string;
      moduleCount: number;
      operatingCurrentA: number;
      vmppV: number;
      vocV: number;
      autoWireLengthM: number;
    }[] = [];

    const effectiveInverters = getEffectiveInverters(store.inverters, store.subArrays, store.projectConfig);
    let stringIdx = 0;
    for (const inv of effectiveInverters) {
      for (const str of inv.strings) {
        stringIdx++;
        // Resolve module spec from the sub-array owning this string's modules
        const sa = store.subArrays.find(s => str.moduleIds.some(id => s.modules.some(m => m.id === id)));
        const spec =
          (sa && MODULE_DATABASE.find(m => m.id === sa.moduleSpecId)) ||
          MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) ||
          MODULE_DATABASE[0];
        const count = str.moduleIds.length || 1;
        out.push({
          key: str.id,
          label: `String ${stringIdx} (${count} panels) → Inverter`,
          moduleCount: count,
          operatingCurrentA: spec.impp,
          vmppV: spec.vmpp * count,
          vocV: spec.voc * count,
          autoWireLengthM: calculateStringWireLength3D(store, inv, str),
        });
      }
    }

    // Fallback sample string so the tool is usable before stringing
    if (out.length === 0) {
      const spec =
        MODULE_DATABASE.find(m => m.id === store.projectConfig?.defaultModuleId) || MODULE_DATABASE[0];
      const count = 10;
      out.push({
        key: 'sample-string',
        label: `String 1 (${count} panels) → Inverter`,
        moduleCount: count,
        operatingCurrentA: spec.impp,
        vmppV: spec.vmpp * count,
        vocV: spec.voc * count,
        autoWireLengthM: 25,
      });
    }
    return out;
  }, [store.inverters, store.subArrays, store.projectConfig]);

  // ─── Derive AC operating current & line voltage from inverters ─────────────
  const acElectrical = useMemo(() => {
    const effectiveInverters = getEffectiveInverters(store.inverters, store.subArrays, store.projectConfig);
    let acKw = 0;
    let anyThreePhase = false;
    for (const inv of effectiveInverters) {
      const spec = INVERTER_DATABASE.find(s => s.id === inv.inverterSpecId);
      if (spec) {
        acKw += spec.capacityKw * (inv.quantity || 1);
        if (spec.phase === 'Three') anyThreePhase = true;
      }
    }
    // Fallback to system DC kWp if no inverter placed
    if (acKw === 0) {
      for (const sa of store.subArrays) {
        const spec = MODULE_DATABASE.find(m => m.id === sa.moduleSpecId);
        if (spec) acKw += (sa.modules.length * spec.wattage) / 1000;
      }
      if (acKw === 0) acKw = 150; // demo default
      anyThreePhase = acKw > 8;
    }
    const phase: PhaseType = anyThreePhase ? 'three' : 'single';
    const lineVoltage = anyThreePhase ? 415 : 230;
    const factor = anyThreePhase ? Math.sqrt(3) : 1;
    const operatingCurrentA = (acKw * 1000) / (factor * lineVoltage);
    return { acKw, phase, lineVoltage, operatingCurrentA };
  }, [store.inverters, store.subArrays]);

  const acSegments = useMemo(() => buildAcSegments(acConfig), [acConfig]);

  // ─── Param helpers ─────────────────────────────────────────────────────────
  const getDcParams = useCallback(
    (key: string): SegmentParams => {
      const s = dcStrings.find(d => d.key === key);
      const wlen = dcParams[key]?.wireLengthM ?? s?.autoWireLengthM ?? 25;
      return dcParams[key] ?? { ...DEFAULT_DC_PARAMS, wireLengthM: wlen };
    },
    [dcParams, dcStrings]
  );
  const getAcParams = useCallback(
    (key: string): SegmentParams =>
      acParams[key] ?? { ...DEFAULT_AC_PARAMS, phaseType: acElectrical.phase },
    [acParams, acElectrical.phase]
  );

  const updateDc = (key: string, patch: Partial<SegmentParams>) =>
    setDcParams(prev => ({ ...prev, [key]: { ...getDcParams(key), ...patch } }));
  const updateAc = (key: string, patch: Partial<SegmentParams>) =>
    setAcParams(prev => ({ ...prev, [key]: { ...getAcParams(key), ...patch } }));

  // ─── Compute results for every segment ─────────────────────────────────────
  const dcResults = useMemo(() => {
    const map: Record<string, { result: SegmentResult; label: string }> = {};
    dcStrings.forEach(s => {
      const wlen = dcParams[s.key]?.wireLengthM ?? s.autoWireLengthM ?? 25;
      const p = dcParams[s.key] || { ...DEFAULT_DC_PARAMS, wireLengthM: wlen };
      const res = computeSegment({
        operatingCurrentA: s.operatingCurrentA,
        cableType: p.cableType,
        wireLengthM: p.wireLengthM,
        phaseType: 'dc',
        allowableDropPercent: p.allowableDropPercent,
        safetyMarginPercent: p.safetyMarginPercent,
        runs: p.runs,
        deratingFactor: p.deratingFactor,
        voltageDropBaseV: s.vmppV,
        voltageAllowBaseV: s.vocV,
        actualSizeMm2: p.actualSizeMm2 === 'auto' ? undefined : p.actualSizeMm2,
      });
      map[s.key] = { result: res, label: s.label };
    });
    return map;
  }, [dcStrings, dcParams]);

  const acResults = useMemo(() => {
    const map: Record<string, { result: SegmentResult; label: string }> = {};
    for (const seg of acSegments) {
      const p = getAcParams(seg.key);
      const result = computeSegment({
        operatingCurrentA: acElectrical.operatingCurrentA,
        cableType: p.cableType,
        wireLengthM: p.wireLengthM,
        phaseType: p.phaseType,
        allowableDropPercent: p.allowableDropPercent,
        safetyMarginPercent: p.safetyMarginPercent,
        runs: p.runs,
        deratingFactor: p.deratingFactor,
        voltageDropBaseV: acElectrical.lineVoltage,
        voltageAllowBaseV: acElectrical.lineVoltage,
        actualSizeMm2: p.actualSizeMm2 === 'auto' ? undefined : p.actualSizeMm2,
      });
      map[seg.key] = { result, label: `${seg.from} to ${seg.to}` };
    }
    return map;
  }, [acSegments, getAcParams, acElectrical]);

  const exportToExcel = useCallback(() => {
    const rows =
      activeTab === 'dc'
        ? dcStrings.map(s => ({ label: dcResults[s.key].label, r: dcResults[s.key].result }))
        : acSegments.map(seg => ({ label: acResults[seg.key].label, r: acResults[seg.key].result }));

    const header = [
      'Components',
      'Calculated Wire Size (sqmm)',
      'Actual Wire Size (sqmm)',
      'Derating Factor',
      'Cable Current Carrying Capacity (A)',
      'Derated Current (A)',
      'V Drop (V)',
      'Power Loss (W)',
      '% Power Loss',
      '% V Drop',
    ];
    const csv = [
      header.join(','),
      ...rows.map(({ label, r }) =>
        [
          `"${label}"`,
          r.calculatedSizeMm2,
          r.actualSizeMm2,
          r.deratingFactor,
          r.cableCapacityA,
          r.operatingCurrentA,
          r.voltageDropV,
          r.powerLossW,
          `${r.powerLossPercent}%`,
          `${r.voltageDropPercent}%`,
        ].join(',')
      ),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wire-sizing-${activeTab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [activeTab, dcStrings, dcResults, acSegments, acResults]);

  const goToSld = useCallback(() => {
    store.setViewMode('sld');
    onClose();
  }, [store, onClose]);

  if (!isOpen) return null;

  const toggle = (key: string) => setExpanded(prev => ({ ...prev, [key]: !prev[key] }));

  // Responsive style overrides for phones/tablets: stack the two columns
  // vertically and let the modal fill the screen.
  const containerStyle: React.CSSProperties = isMobile
    ? { ...st.container, width: '100%', height: '100%', maxWidth: '100%', borderRadius: 0 }
    : st.container;
  const bodyStyle: React.CSSProperties = isMobile
    ? { ...st.body, flexDirection: 'column', overflow: 'auto' }
    : st.body;
  const leftColStyle: React.CSSProperties = isMobile
    ? { ...st.leftCol, width: '100%', minWidth: 0, borderRight: 'none', borderBottom: '1px solid #27272a' }
    : st.leftCol;
  return createPortal(
    <div style={st.overlay} onClick={onClose}>
      <div style={containerStyle} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div style={st.header}>
          <button onClick={onClose} style={st.backBtn}>← Back to Design Studio</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={st.secondaryBtn} onClick={goToSld}>Go TO SLD</button>
            <button style={st.secondaryBtn} onClick={exportToExcel}>Export Excel</button>
            <button style={st.primaryBtn} onClick={onClose}>Calculate</button>
          </div>
        </div>

        {/* Tabs */}
        <div style={st.tabs}>
          <button
            style={{ ...st.tab, ...(activeTab === 'dc' ? st.tabActive : {}) }}
            onClick={() => setActiveTab('dc')}
          >
            DC Wire Sizing
          </button>
          <button
            style={{ ...st.tab, ...(activeTab === 'ac' ? st.tabActive : {}) }}
            onClick={() => setActiveTab('ac')}
          >
            AC Wire Sizing
          </button>
        </div>

        {/* Body: split inputs (left) / results table (right) */}
        <div style={bodyStyle}>
          {/* Left column — inputs */}
          <div style={leftColStyle}>
            {activeTab === 'ac' && (
              <div style={st.field}>

                <label style={st.label}>
                  AC Wiring Configuration<span style={st.req}>*</span>
                </label>
                <select
                  style={st.select}
                  value={acConfig}
                  onChange={e => setAcConfig(e.target.value)}
                >
                  {AC_CONFIGURATIONS.map(c => (
                    <option key={c.value} value={c.value}>{c.value}</option>
                  ))}
                </select>
              </div>
            )}

            {activeTab === 'dc' && (
              <div style={st.sectionTitle}>Strings</div>
            )}

            {activeTab === 'dc'
              ? dcStrings.map((s, i) => (
                  <SegmentCard
                    key={s.key}
                    title={dcResults[s.key].label}
                    expanded={expanded[s.key] ?? i === 0}
                    onToggle={() => toggle(s.key)}
                    params={getDcParams(s.key)}
                    onChange={patch => updateDc(s.key, patch)}
                    result={dcResults[s.key].result}
                    lockPhase
                  />
                ))
              : acSegments.map((seg, i) => (
                  <SegmentCard
                    key={seg.key}
                    title={`${seg.from} to ${seg.to}`}
                    expanded={expanded[seg.key] ?? i === 0}
                    onToggle={() => toggle(seg.key)}
                    params={getAcParams(seg.key)}
                    onChange={patch => updateAc(seg.key, patch)}
                    result={acResults[seg.key].result}
                  />
                ))}
          </div>

          {/* Right column — results table */}
          <div style={st.rightCol}>
            <ResultsTable
              rows={
                activeTab === 'dc'
                  ? dcStrings.map(s => ({ label: dcResults[s.key].label, r: dcResults[s.key].result }))
                  : acSegments.map(seg => ({ label: acResults[seg.key].label, r: acResults[seg.key].result }))
              }
            />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Segment input card ───────────────────────────────────────────────────────

function SegmentCard({
  title,
  expanded,
  onToggle,
  params,
  onChange,
  result,
  lockPhase,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  params: SegmentParams;
  onChange: (patch: Partial<SegmentParams>) => void;
  result: SegmentResult;
  lockPhase?: boolean;
}) {
  return (
    <div style={st.card}>
      <button style={st.cardHead} onClick={onToggle}>
        <span style={{ fontWeight: 600, fontSize: 13, color: '#f4f4f5' }}>{title}</span>
        {expanded ? <ChevronDown size={18} color="#a1a1aa" /> : <ChevronRight size={18} color="#a1a1aa" />}
      </button>

      {expanded && (
        <div style={st.cardBody}>
          <div style={st.grid2}>
            <div style={st.field}>
              <label style={st.label}>Wire Type<span style={st.req}>*</span></label>
              <select
                style={st.select}
                value={params.cableType}
                onChange={e => onChange({ cableType: e.target.value as CableType })}
              >
                <option value="copper">Copper (Cu)</option>
                <option value="aluminium">Aluminium (Al)</option>
              </select>
            </div>
            <div style={st.field}>
              <label style={st.label}>Wire Length<span style={st.req}>*</span></label>
              <div style={st.inputWrap}>
                <input
                  type="number"
                  style={st.input}
                  value={params.wireLengthM}
                  onChange={e => onChange({ wireLengthM: Number(e.target.value) })}
                />
                <span style={st.suffix}>m</span>
              </div>
            </div>
          </div>

          <div style={st.grid2}>
            <div style={st.field}>
              <label style={st.label}>Phase Type<span style={st.req}>*</span></label>
              <select
                style={st.select}
                value={params.phaseType}
                disabled={lockPhase}
                onChange={e => onChange({ phaseType: e.target.value as PhaseType })}
              >
                {lockPhase && <option value="dc">DC</option>}
                {!lockPhase && <option value="single">Single Phase</option>}
                {!lockPhase && <option value="three">Three Phase</option>}
              </select>
            </div>
            <div style={st.field}>
              <label style={st.label}>Allowable Voltage Drop (%)<span style={st.req}>*</span></label>
              <div style={st.inputWrap}>
                <input
                  type="number"
                  step="0.1"
                  style={st.input}
                  value={params.allowableDropPercent}
                  onChange={e => onChange({ allowableDropPercent: Number(e.target.value) })}
                />
                <span style={st.suffix}>%</span>
              </div>
            </div>
          </div>

          <div style={st.grid2}>
            <div style={st.field}>
              <label style={st.label}>Safety Margin (%)<span style={st.req}>*</span></label>
              <div style={st.inputWrap}>
                <input
                  type="number"
                  style={st.input}
                  value={params.safetyMarginPercent}
                  onChange={e => onChange({ safetyMarginPercent: Number(e.target.value) })}
                />
                <span style={st.suffix}>%</span>
              </div>
            </div>
            <div style={st.field}>
              <label style={st.label}>No. of Runs<span style={st.req}>*</span></label>
              <input
                type="number"
                min={1}
                style={st.input}
                value={params.runs}
                onChange={e => onChange({ runs: Math.max(1, Number(e.target.value)) })}
              />
            </div>
          </div>

          <div style={st.divider} />

          <div style={st.calcLine}>
            Calculated Wire Size: <strong>{result.calculatedSizeMm2} sqmm</strong>
          </div>

          <div style={st.grid2}>
            <div style={st.field}>
              <label style={st.label}>Actual Wire Size (sqmm)<span style={st.req}>*</span></label>
              <select
                style={st.select}
                value={params.actualSizeMm2}
                onChange={e =>
                  onChange({
                    actualSizeMm2: e.target.value === 'auto' ? 'auto' : Number(e.target.value),
                  })
                }
              >
                <option value="auto">Auto ({result.recommendedSizeMm2})</option>
                {STANDARD_WIRE_SIZES.map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div style={st.field}>
              <label style={st.label}>Derating Factor<span style={st.req}>*</span></label>
              <input
                type="number"
                step="0.01"
                min={0.1}
                max={1}
                style={st.input}
                value={params.deratingFactor}
                onChange={e => onChange({ deratingFactor: Number(e.target.value) })}
              />
            </div>
          </div>

          <div style={st.field}>
            <label style={st.label}>BOM Description</label>
            <textarea
              style={{ ...st.input, minHeight: 70, resize: 'vertical', padding: 10 }}
              placeholder="Enter BOM description"
              value={params.bomDescription}
              onChange={e => onChange({ bomDescription: e.target.value })}
            />
          </div>

          {(!result.ampacityOk || !result.voltageDropOk) && (
            <div style={st.warn}>
              {!result.ampacityOk && <div>⚠ Cable ampacity is below the design current. Increase size or runs.</div>}
              {!result.voltageDropOk && <div>⚠ Voltage drop exceeds the allowable limit.</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Results table ─────────────────────────────────────────────────────────────

function ResultsTable({ rows }: { rows: { label: string; r: SegmentResult }[] }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={st.table}>
        <thead>
          <tr>
            {[
              'Components',
              'Calculated Wire Size',
              'Actual Wire Size',
              'Derating Factor',
              'Cable Current Carrying Capacity',
              'Derated Current',
              'V Drop',
              'Power Loss',
              '% Power Loss',
              '% V Drop',
            ].map(h => (
              <th key={h} style={st.th}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, r }, i) => {
            const bad = !r.ampacityOk || !r.voltageDropOk;
            return (
              <tr key={i} style={{ background: i % 2 ? '#18181b' : '#1f1f22', transition: 'background 0.2s' }}>
                <td style={{ ...st.td, fontWeight: 500 }}>{label}</td>
                <td style={st.td}>{r.calculatedSizeMm2}</td>
                <td style={st.td}>{r.actualSizeMm2}</td>
                <td style={st.td}>{r.deratingFactor}</td>
                <td style={st.td}>{r.cableCapacityA}</td>
                <td style={st.td}>{r.operatingCurrentA}</td>
                <td style={st.td}>{r.voltageDropV}</td>
                <td style={st.td}>{r.powerLossW}</td>
                <td style={{ ...st.td, color: r.powerLossPercent > 1 ? '#ef4444' : '#e4e4e7' }}>
                  {r.powerLossPercent}%
                </td>
                <td style={{ ...st.td, color: bad ? '#ef4444' : '#e4e4e7', fontWeight: bad ? 700 : 400 }}>
                  {r.voltageDropPercent}%
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── Styles (light theme to match Arka360) ─────────────────────────────────────

const st: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 2000,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    backdropFilter: 'blur(4px)',
  },
  container: {
    background: '#18181b', borderRadius: 12, width: '94%', maxWidth: 1300, height: '90vh',
    display: 'flex', flexDirection: 'column', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)', overflow: 'hidden',
    border: '1px solid #27272a', color: '#f4f4f5'
  },
  header: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '16px 24px', borderBottom: '1px solid #27272a',
  },
  backBtn: { background: 'none', border: 'none', color: '#a1a1aa', fontSize: 14, fontWeight: 500, cursor: 'pointer', transition: 'color 0.2s' },
  secondaryBtn: {
    padding: '8px 16px', background: 'transparent', border: '1px solid #3f3f46', borderRadius: 6,
    color: '#e4e4e7', fontSize: 13, fontWeight: 500, cursor: 'pointer', transition: 'all 0.2s'
  },
  primaryBtn: {
    padding: '8px 20px', background: '#3b82f6', border: 'none', borderRadius: 6,
    color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', transition: 'background 0.2s'
  },
  tabs: { display: 'flex', gap: 32, padding: '0 24px', borderBottom: '1px solid #27272a' },
  tab: {
    padding: '16px 4px', background: 'none', border: 'none', borderBottom: '2px solid transparent',
    color: '#a1a1aa', fontSize: 14, fontWeight: 500, cursor: 'pointer', transition: 'all 0.2s'
  },
  tabActive: { color: '#3b82f6', borderBottom: '2px solid #3b82f6' },
  body: { display: 'flex', flex: 1, overflow: 'hidden' },
  leftCol: {
    width: 480, minWidth: 420, padding: 24, overflowY: 'auto', borderRight: '1px solid #27272a',
  },
  rightCol: { flex: 1, padding: 0, overflowY: 'auto', background: '#121214' },
  sectionTitle: { fontSize: 14, fontWeight: 600, color: '#e4e4e7', margin: '0 0 16px' },
  field: { marginBottom: 16, flex: 1 },
  grid2: { display: 'flex', gap: 16 },
  label: { display: 'block', marginBottom: 8, fontSize: 12, color: '#a1a1aa', fontWeight: 500 },
  req: { color: '#ef4444', marginLeft: 2 },
  select: {
    width: '100%', padding: '10px 12px', background: '#27272a', border: '1px solid #3f3f46',
    borderRadius: 6, color: '#f4f4f5', fontSize: 13, outline: 'none'
  },
  inputWrap: { position: 'relative', display: 'flex', alignItems: 'center' },
  input: {
    width: '100%', padding: '10px 12px', background: '#27272a', border: '1px solid #3f3f46',
    borderRadius: 6, color: '#f4f4f5', fontSize: 13, boxSizing: 'border-box', outline: 'none'
  },
  suffix: { position: 'absolute', right: 12, color: '#71717a', fontSize: 12, pointerEvents: 'none' },
  card: { border: '1px solid #27272a', borderRadius: 8, marginBottom: 16, overflow: 'hidden', background: '#18181b' },
  cardHead: {
    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '14px 16px', background: '#27272a', border: 'none', cursor: 'pointer',
  },
  cardBody: { padding: 16, borderTop: '1px solid #27272a' },
  divider: { height: 1, background: '#27272a', margin: '8px 0 16px' },
  calcLine: { fontSize: 13, color: '#e4e4e7', marginBottom: 16, background: '#27272a', padding: '12px 16px', borderRadius: 6 },
  warn: {
    marginTop: 16, padding: 12, background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)',
    borderRadius: 6, color: '#fca5a5', fontSize: 12, lineHeight: 1.5,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: {
    padding: '16px', textAlign: 'left', color: '#a1a1aa', fontWeight: 600,
    borderBottom: '1px solid #27272a', fontSize: 12, whiteSpace: 'nowrap', background: '#121214',
    position: 'sticky', top: 0, zIndex: 10
  },
  td: { padding: '16px', textAlign: 'left', color: '#e4e4e7', borderBottom: '1px solid #27272a', whiteSpace: 'nowrap' },
};
