// =============================================================================
// Proposal PDF — client-ready solar proposal built from the energy + financial
// engines via @react-pdf/renderer.
//
// `ProposalDocument` is a pure presentational component (no store coupling) so it
// can be rendered/exported anywhere; `downloadProposal(data)` renders it to a
// Blob and triggers a browser download.
// =============================================================================

import { Document, Page, Text, View, StyleSheet, pdf } from '@react-pdf/renderer';
import type { FinancialResult } from '../engine/FinancialEngine';

export interface ProposalData {
  projectName: string;
  address: string;
  date: string;
  system: {
    dcKwp: number;
    moduleCount: number;
    moduleModel: string;
    inverterSummary: string;
  };
  energy: {
    annualKwh: number;
    specificYield: number;
    performanceRatio: number;
    co2OffsetTonnesYear1: number;
  };
  finance: FinancialResult;
  assumptions: {
    tariffRate: number;
    capExPerWp: number;
    exportRate: number;
    subsidy: boolean;
  };
}

// The Rupee glyph (₹) is not in the standard Helvetica AFM set react-pdf ships,
// so use an ASCII "Rs" prefix to avoid missing-glyph boxes in the PDF.
const rs = (v: number) => 'Rs ' + Math.round(v).toLocaleString('en-IN');

const BRAND = '#0f766e';      // teal
const BRAND_LIGHT = '#ccfbf1';
const INK = '#0f172a';
const MUTED = '#64748b';
const LINE = '#e2e8f0';

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 10, color: INK, fontFamily: 'Helvetica' },
  headerBand: { backgroundColor: BRAND, borderRadius: 6, padding: 16, marginBottom: 18 },
  title: { color: '#ffffff', fontSize: 20, fontFamily: 'Helvetica-Bold' },
  subtitle: { color: BRAND_LIGHT, fontSize: 10, marginTop: 4 },
  sectionTitle: {
    fontSize: 12, fontFamily: 'Helvetica-Bold', color: BRAND,
    marginBottom: 6, marginTop: 14,
    borderBottomWidth: 1, borderBottomColor: LINE, paddingBottom: 3,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  label: { color: MUTED },
  value: { fontFamily: 'Helvetica-Bold' },
  // KPI cards
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginTop: 4 },
  kpiCard: {
    width: '33.33%', padding: 4,
  },
  kpiInner: {
    backgroundColor: '#f8fafc', borderRadius: 6, padding: 8,
    borderWidth: 1, borderColor: LINE,
  },
  kpiValue: { fontSize: 14, fontFamily: 'Helvetica-Bold', color: BRAND },
  kpiLabel: { fontSize: 8, color: MUTED, marginTop: 2 },
  // table
  th: { flexDirection: 'row', backgroundColor: BRAND_LIGHT, paddingVertical: 4, paddingHorizontal: 6 },
  td: { flexDirection: 'row', paddingVertical: 3, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: LINE },
  cell: { flex: 1 },
  cellR: { flex: 1, textAlign: 'right' },
  footer: { marginTop: 18, paddingTop: 8, borderTopWidth: 1, borderTopColor: LINE, fontSize: 8, color: MUTED, lineHeight: 1.5 },
});

function Kpi({ value, label }: { value: string; label: string }) {
  return (
    <View style={s.kpiCard}>
      <View style={s.kpiInner}>
        <Text style={s.kpiValue}>{value}</Text>
        <Text style={s.kpiLabel}>{label}</Text>
      </View>
    </View>
  );
}

export function ProposalDocument({ data }: { data: ProposalData }) {
  const { system, energy, finance, assumptions } = data;
  const cf = finance.cashflows;
  const milestones = [1, 5, 10, 15, 20, 25].filter(y => y <= cf.length);

  return (
    <Document>
      <Page size="A4" style={s.page}>
        <View style={s.headerBand}>
          <Text style={s.title}>Solar Power Proposal</Text>
          <Text style={s.subtitle}>
            {data.projectName || 'Rooftop Solar System'}  |  {data.address || '—'}  |  {data.date}
          </Text>
        </View>

        {/* Headline KPIs */}
        <View style={s.kpiRow}>
          <Kpi value={`${system.dcKwp.toFixed(2)} kWp`} label="System Size (DC)" />
          <Kpi value={`${Math.round(energy.annualKwh).toLocaleString('en-IN')} kWh`} label="Year-1 Generation" />
          <Kpi value={rs(finance.netCapEx)} label="Net Investment" />
          <Kpi value={finance.simplePaybackYears !== null ? `${finance.simplePaybackYears} yrs` : '—'} label="Payback Period" />
          <Kpi value={finance.irrPct !== null ? `${finance.irrPct}%` : '—'} label="IRR" />
          <Kpi value={`${energy.co2OffsetTonnesYear1.toFixed(1)} t/yr`} label="CO2 Avoided" />
        </View>

        {/* System */}
        <Text style={s.sectionTitle}>System Configuration</Text>
        <View style={s.row}><Text style={s.label}>DC Capacity</Text><Text style={s.value}>{system.dcKwp.toFixed(2)} kWp</Text></View>
        <View style={s.row}><Text style={s.label}>Modules</Text><Text style={s.value}>{system.moduleCount} x {system.moduleModel}</Text></View>
        <View style={s.row}><Text style={s.label}>Inverter(s)</Text><Text style={s.value}>{system.inverterSummary}</Text></View>

        {/* Energy */}
        <Text style={s.sectionTitle}>Energy Production</Text>
        <View style={s.row}><Text style={s.label}>Estimated Year-1 Generation</Text><Text style={s.value}>{Math.round(energy.annualKwh).toLocaleString('en-IN')} kWh</Text></View>
        <View style={s.row}><Text style={s.label}>Specific Yield</Text><Text style={s.value}>{Math.round(energy.specificYield)} kWh/kWp/yr</Text></View>
        <View style={s.row}><Text style={s.label}>Performance Ratio</Text><Text style={s.value}>{(energy.performanceRatio * 100).toFixed(0)}%</Text></View>

        {/* Financial */}
        <Text style={s.sectionTitle}>Financial Summary</Text>
        <View style={s.row}><Text style={s.label}>Gross System Cost</Text><Text style={s.value}>{rs(finance.capExTotal)}</Text></View>
        {finance.subsidyAmount > 0 && (
          <View style={s.row}><Text style={s.label}>Government Subsidy (PM Surya Ghar)</Text><Text style={s.value}>- {rs(finance.subsidyAmount)}</Text></View>
        )}
        <View style={s.row}><Text style={s.label}>Net Investment</Text><Text style={s.value}>{rs(finance.netCapEx)}</Text></View>
        <View style={s.row}><Text style={s.label}>Year-1 Bill Savings</Text><Text style={s.value}>{rs(finance.year1Savings)}</Text></View>
        <View style={s.row}><Text style={s.label}>Simple / Discounted Payback</Text><Text style={s.value}>
          {finance.simplePaybackYears ?? '—'} / {finance.discountedPaybackYears ?? '—'} yrs
        </Text></View>
        <View style={s.row}><Text style={s.label}>Lifetime ROI</Text><Text style={s.value}>{finance.roiPct}%</Text></View>
        <View style={s.row}><Text style={s.label}>NPV (8% discount)</Text><Text style={s.value}>{rs(finance.npv)}</Text></View>
        <View style={s.row}><Text style={s.label}>Levelised Cost (LCOE)</Text><Text style={s.value}>Rs {finance.lcoePerKwh}/kWh</Text></View>
        <View style={s.row}><Text style={s.label}>Lifetime Savings (25 yr)</Text><Text style={s.value}>{rs(finance.lifetimeSavings)}</Text></View>

        {/* Cashflow milestones */}
        <Text style={s.sectionTitle}>Cumulative Savings Over Time</Text>
        <View style={s.th}>
          <Text style={s.cell}>Year</Text>
          <Text style={s.cellR}>Generation (kWh)</Text>
          <Text style={s.cellR}>Net Cashflow</Text>
          <Text style={s.cellR}>Cumulative</Text>
        </View>
        {milestones.map(y => {
          const c = cf[y - 1];
          return (
            <View style={s.td} key={y}>
              <Text style={s.cell}>{y}</Text>
              <Text style={s.cellR}>{c.generationKwh.toLocaleString('en-IN')}</Text>
              <Text style={s.cellR}>{rs(c.netCashflow)}</Text>
              <Text style={s.cellR}>{rs(c.cumulativeCashflow)}</Text>
            </View>
          );
        })}

        <Text style={s.footer}>
          Assumptions: tariff Rs {assumptions.tariffRate}/kWh (3%/yr escalation), system cost Rs {assumptions.capExPerWp}/Wp,
          export Rs {assumptions.exportRate}/kWh, {assumptions.subsidy ? 'PM Surya Ghar subsidy applied' : 'no subsidy'},
          net-metering with annual netting, 0.5%/yr module degradation, 8% discount rate, 25-year horizon.
          {'\n'}This proposal is an estimate based on satellite-derived irradiance and the stated assumptions; actual
          generation and savings vary with weather, consumption pattern and DISCOM policy. Generated by XE Solar on {data.date}.
        </Text>
      </Page>
    </Document>
  );
}

/** Render the proposal to a PDF Blob and trigger a browser download. */
export async function downloadProposal(data: ProposalData): Promise<void> {
  const blob = await pdf(<ProposalDocument data={data} />).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeName = (data.projectName || 'solar').replace(/[^\w\-]+/g, '_');
  a.download = `${safeName}_proposal.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
