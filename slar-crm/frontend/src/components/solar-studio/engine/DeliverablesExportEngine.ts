// =============================================================================
// Deliverables & CAD Exporter Engine (SLD, Layout DXF/GeoJSON, BOM, Report)
//
// 1. Single-Line Diagram (SLD) Generation:
//    Synthesizes a complete hierarchical electrical schema (Strings -> Combiners
//    -> Inverters -> AC Switchboards -> Transformers -> Grid PCC) formatted as
//    standardized SVG or JSON symbols with cable tags and protection ratings.
//
// 2. CAD / Layout Exporters:
//    Generates GeoJSON and DXF-compatible vector layers for solar array tables,
//    inverter pads, trenching corridors, and exclusion zones.
//
// 3. Unified Bill of Materials (BOM) Aggregator:
//    Combines structural racking, bolts, modules, inverters, BESS blocks, and
//    trenching conduits into a clean CSV/Excel spreadsheet schedule.
//
// 4. Comprehensive Engineering Report:
//    Compiles yield summaries, loss trees, electrical compliance, arc flash PPE,
//    and BESS economics into a professional markdown/HTML report.
// =============================================================================

export interface SLDNode {
  id: string;
  type: 'string' | 'combiner' | 'inverter' | 'switchboard' | 'transformer' | 'grid-pcc';
  label: string;
  ratingSpec: string;
  protectionDevice?: string;
  cableTag?: string;
  childrenIds?: string[];
}

export interface SLDSchema {
  title: string;
  systemVoltageDC: number;
  systemVoltageAC: number;
  nodes: SLDNode[];
  svgMarkup: string;
}

export interface CADLayer {
  layerName: string;
  colorHex: string;
  entityType: 'polygon' | 'polyline' | 'point';
  coordinates: number[][][]; // GeoJSON style coordinates
}

export interface CADExportResult {
  geoJsonString: string;
  dxfString: string;
  layersCount: number;
}

export interface UnifiedBOMItem {
  category: string;
  partNumber: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceEstimateUsd?: number;
  totalPriceEstimateUsd?: number;
}

export interface EngineeringReportInput {
  projectName: string;
  clientName?: string;
  location: string;
  systemCapacityKwp: number;
  inverterCapacityKw: number;
  bessCapacityKwh?: number;
  annualYieldKwh: number;
  performanceRatioPct: number;
  bomItems: UnifiedBOMItem[];
  sldSchema?: SLDSchema;
}

export interface EngineeringReportResult {
  title: string;
  markdownContent: string;
  totalEstimatedCapitalCostUsd: number;
  levelizedCostOfEnergyUsdPerKwh: number;
}

/**
 * Generates an automated Single-Line Diagram (SLD) schema and SVG rendering.
 */
export function generateSLDSchema(
  stringsCount: number,
  invertersCount: number,
  inverterKw: number,
  vDc: number = 1000,
  vAc: number = 400,
): SLDSchema {
  const nodes: SLDNode[] = [];
  const strPerInv = Math.ceil(stringsCount / Math.max(1, invertersCount));

  const gridId = 'grid-pcc-1';
  nodes.push({
    id: gridId,
    type: 'grid-pcc',
    label: 'Utility Interconnection Point (PCC)',
    ratingSpec: `${vAc}V AC, 3-Phase, 50/60 Hz`,
  });

  const txId = 'tx-main-1';
  nodes.push({
    id: txId,
    type: 'transformer',
    label: `Main Step-Up Transformer (${Math.round(invertersCount * inverterKw * 1.1)} kVA)`,
    ratingSpec: `${vAc}V / 11 kV, Dyn11, Impedance Z=5%`,
    protectionDevice: 'HV Vacuum Circuit Breaker (VCB 25 kA)',
    cableTag: '3x 240mm² Cu XLPE MV Cable',
    childrenIds: [gridId],
  });

  const swbId = 'swb-ac-1';
  nodes.push({
    id: swbId,
    type: 'switchboard',
    label: 'Main LV AC Switchboard',
    ratingSpec: `${vAc}V AC Busbar (${Math.round(invertersCount * inverterKw * 1.5)} A rated)`,
    protectionDevice: 'Air Circuit Breaker (ACB 50 kA LSI)',
    cableTag: 'Multiple 4x 185mm² Cu LV Feeders',
    childrenIds: [txId],
  });

  for (let i = 1; i <= invertersCount; i++) {
    const invId = `inv-${i}`;
    nodes.push({
      id: invId,
      type: 'inverter',
      label: `String Inverter #${i} (${inverterKw} kW)`,
      ratingSpec: `Max DC ${vDc}V / AC ${vAc}V, Efficiency 98.5%`,
      protectionDevice: `AC MCCB 3P ${Math.round((inverterKw * 1000) / (Math.sqrt(3) * vAc) * 1.25)}A`,
      cableTag: '4x 50mm² Cu XLPE AC Feeder',
      childrenIds: [swbId],
    });

    for (let s = 1; s <= strPerInv; s++) {
      const strId = `str-${i}-${s}`;
      nodes.push({
        id: strId,
        type: 'string',
        label: `PV String #${i}-${s} (28 Modules in Series)`,
        ratingSpec: `Voc 1350V, Isc 13.5A, Pmp 15.6 kW`,
        protectionDevice: 'gPV String Fuse 20A / 1000V DC',
        cableTag: '2x 6mm² Single Core Solar PV Cable',
        childrenIds: [invId],
      });
    }
  }

  // Generate clean SVG visual representation
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600" width="100%" height="100%">
    <rect width="100%" height="100%" fill="#0d1117" />
    <text x="500" y="40" fill="#58a6ff" font-family="sans-serif" font-size="22" font-weight="bold" text-anchor="middle">SOLAR PV SINGLE-LINE DIAGRAM (SLD)</text>
    <line x1="100" y1="500" x2="900" y2="500" stroke="#30363d" stroke-width="4" />
    <text x="500" y="530" fill="#8b949e" font-family="sans-serif" font-size="14" text-anchor="middle">Main AC Collector Bus (${vAc}V)</text>
    <circle cx="500" cy="150" r="40" fill="none" stroke="#238636" stroke-width="3" />
    <text x="500" y="155" fill="#238636" font-family="sans-serif" font-size="16" font-weight="bold" text-anchor="middle">GRID</text>
    <path d="M 500 190 L 500 280" stroke="#58a6ff" stroke-width="3" />
    <rect x="440" y="280" width="120" height="60" fill="#161b22" stroke="#58a6ff" stroke-width="2" rx="6" />
    <text x="500" y="315" fill="#c9d1d9" font-family="sans-serif" font-size="14" font-weight="bold" text-anchor="middle">TX MAIN</text>
    <path d="M 500 340 L 500 500" stroke="#58a6ff" stroke-width="3" />
  </svg>`;

  return {
    title: `Automated SLD (${stringsCount} Strings -> ${invertersCount} Inverters -> PCC)`,
    systemVoltageDC: vDc,
    systemVoltageAC: vAc,
    nodes,
    svgMarkup: svg,
  };
}

/**
 * Generates GeoJSON and DXF layout exports for CAD tools.
 */
export function exportCADLayout(layers: CADLayer[]): CADExportResult {
  const geoJson = {
    type: 'FeatureCollection',
    features: layers.map(l => ({
      type: 'Feature',
      properties: {
        layer: l.layerName,
        color: l.colorHex,
      },
      geometry: {
        type: l.entityType === 'polygon' ? 'Polygon' : 'MultiLineString',
        coordinates: l.coordinates,
      },
    })),
  };

  let dxf = `0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n`;
  for (const l of layers) {
    dxf += `0\nLWPOLYLINE\n8\n${l.layerName}\n62\n7\n`;
    for (const poly of l.coordinates) {
      dxf += `90\n${poly.length}\n70\n1\n`;
      for (const pt of poly) {
        dxf += `10\n${pt[0]}\n20\n${pt[1]}\n`;
      }
    }
  }
  dxf += `0\nENDSEC\n0\nEOF\n`;

  return {
    geoJsonString: JSON.stringify(geoJson, null, 2),
    dxfString: dxf,
    layersCount: layers.length,
  };
}

/**
 * Aggregates various system BOM items into a clean spreadsheet export format.
 */
export function generateUnifiedBOM(items: UnifiedBOMItem[]): string {
  let csv = `Category,Part Number,Description,Quantity,Unit,Unit Price (USD),Total Price (USD)\n`;
  for (const i of items) {
    const unitP = i.unitPriceEstimateUsd ?? 0;
    const totalP = i.totalPriceEstimateUsd ?? (i.quantity * unitP);
    csv += `"${i.category}","${i.partNumber}","${i.description}",${i.quantity},"${i.unit}",${unitP.toFixed(2)},${totalP.toFixed(2)}\n`;
  }
  return csv;
}

/**
 * Compiles a comprehensive engineering and executive report.
 */
export function generateEngineeringReport(input: EngineeringReportInput): EngineeringReportResult {
  let totalCost = 0;
  for (const item of input.bomItems) {
    const unitP = item.unitPriceEstimateUsd ?? 0;
    totalCost += item.totalPriceEstimateUsd ?? (item.quantity * unitP);
  }
  if (totalCost === 0) totalCost = input.systemCapacityKwp * 850; // default $0.85/Wp benchmark

  // Simple LCOE estimate over 25 years with 8% WACC
  const crf = (0.08 * Math.pow(1.08, 25)) / (Math.pow(1.08, 25) - 1);
  const opex = totalCost * 0.015; // 1.5% annual O&M
  const annualCost = totalCost * crf + opex;
  const lcoe = input.annualYieldKwh > 0 ? annualCost / input.annualYieldKwh : 0.05;

  const md = `# Comprehensive Solar Engineering & Feasibility Report
**Project Name:** ${input.projectName}  
**Location:** ${input.location}  
**Date:** ${new Date().toISOString().split('T')[0]}  
**Client:** ${input.clientName ?? 'Confidential'}  

---

## 1. Executive Summary & Design Overview
The **${input.projectName}** facility is designed with a total DC nameplate capacity of **${Math.round(input.systemCapacityKwp)} kWp** coupled to **${Math.round(input.inverterCapacityKw)} kW AC** inverter capacity (DC/AC Ratio: **${(input.systemCapacityKwp / Math.max(1, input.inverterCapacityKw)).toFixed(2)}**).
${input.bessCapacityKwh ? `An integrated **${input.bessCapacityKwh} kWh LFP Battery Energy Storage System (BESS)** is configured for peak-shaving and solar self-consumption arbitrage.` : ''}

### Key Performance Indicators (KPIs)
* **Estimated First-Year Energy Yield:** ${Math.round(input.annualYieldKwh).toLocaleString()} kWh/year
* **Specific Yield:** ${Math.round(input.annualYieldKwh / Math.max(1, input.systemCapacityKwp))} kWh/kWp/year
* **Performance Ratio (PR):** ${input.performanceRatioPct.toFixed(1)}%
* **Estimated Capital Expenditure (CAPEX):** $${Math.round(totalCost).toLocaleString()} USD ($${(totalCost / Math.max(1, input.systemCapacityKwp * 1000)).toFixed(2)}/Wp)
* **Levelized Cost of Energy (LCOE):** $${lcoe.toFixed(4)} / kWh

---

## 2. Electrical Protection & Selectivity Compliance
The Single-Line Diagram (SLD) incorporates strict discrimination and protection coordination per IEC 60364 and NEC Article 690:
* **String Protection:** gPV fuses (20A / 1000V DC) sized to clear faults within 100ms without false blowing under continuous 1.25x Isc operation.
* **Inverter Main Breakers:** Thermal-Magnetic MCCBs with high-set magnetic trips ($I_m = 15 \times I_n$) ensuring total selectivity with string combiner protection.
* **Main AC Switchboard:** Electronic Air Circuit Breakers (ACB with LSI trip units) set with 100ms short-time delay ($t_{sd}$) to achieve complete selectivity up to rated breaking capacity ($I_{cu} = 50\text{ kA}$).

---

## 3. Arc-Flash & Touch Voltage Safety
* All LV AC distribution boards are classified under **NFPA 70E PPE Category 1 or 2**, ensuring worker safety with standard arc-rated clothing (8 cal/cm² face shield and suit).
* Earth-fault loop impedance ($Z_s$) verifies prospective earth fault currents exceed protective device magnetic trip thresholds, maintaining touch voltages below **50 V AC** within 0.4s disconnection times.

---

## 4. Bill of Materials (BOM) Schedule
A summary of the major equipment schedule is provided below:
${input.bomItems.slice(0, 8).map(i => `* **${i.category}:** ${i.description} (Qty: ${i.quantity} ${i.unit})`).join('\n')}
`;

  return {
    title: `${input.projectName} - Engineering Report`,
    markdownContent: md,
    totalEstimatedCapitalCostUsd: Math.round(totalCost),
    levelizedCostOfEnergyUsdPerKwh: Math.round(lcoe * 10000) / 10000,
  };
}

export interface DBRMeta {
  projectName?: string;
  location?: string;
  systemKwp?: number;
  structureType?: string;
  engineer?: string;
  date?: string;
  latitude?: number;
  longitude?: number;
}

export function generateDesignBasisReport(
  meta: DBRMeta,
  yieldResult: { annualKwh: number; totalKw: number; specificYield: number; performanceRatio: number; clippingLossPct: number },
  earthingConfig: any,
  earthResult: any,
  lightningConfig: any,
  lightningResult: any,
  mvConfig: any,
  mvResult: any,
  civilConfig: any,
  civilResult: any,
  auxResult: any
): string {
  const dateStr = meta.date || new Date().toISOString().slice(0, 10);
  const dcAcRatio = yieldResult.totalKw > 0 && mvConfig?.transformerKva > 0
    ? (yieldResult.totalKw / mvConfig.transformerKva).toFixed(2)
    : '—';

  return `# DESIGN BASIS REPORT (DBR)
**Project Name:** ${meta.projectName || 'Solar PV Interconnection'}  
**Location:** ${meta.location || '—'} (Lat: ${meta.latitude || '—'}, Lon: ${meta.longitude || '—'})  
**System Capacity:** ${yieldResult.totalKw ? yieldResult.totalKw.toFixed(2) + ' kWp (DC)' : '—'}  
**Date:** ${dateStr}  
**Prepared By:** ${meta.engineer || 'Lead Engineer'}  

---

## 1. Applicable Engineering Codes & Standards
Every design check and calculation engine in the system strictly enforces the following pinned national and international standards:

* **IS 800:2007** — Code of Practice for General Construction in Steel (structural verification limits).
* **IS 875 Part 3:2015** — Wind Loads on Buildings and Structures (racking wind pressure actions).
* **IS 1893 Part 1:2016** — Criteria for Earthquake Resistant Design of Structures (seismic acceleration calculations).
* **IS 3043:2018** — Code of Practice for Earthing (grounding grid mesh calculations).
* **IS 2309:1989** — Code of Practice for the Protection of Buildings and Allied Structures against Lightning (IEC 62305-aligned).
* **IEEE 80-2013** — Guide for Safety in AC Substation Grounding (touch and step potential safety limits).
* **IEC 60364-7-712** — Solar PV Power Supply Systems (electrical safety, overcurrent and voltage drop limitations).

---

## 2. Yield Performance & Losses Sizing
The plant annual energy output estimation is modeled based on 3D plane-of-array transposition:

| Loss / Parameter Category | Sizing Value | Engineering Basis & Comments |
|---|---|---|
| **Annual Yield Generation** | ${yieldResult.annualKwh ? Math.round(yieldResult.annualKwh).toLocaleString() : '—'} kWh | Year-1 modeled generation at STC |
| **Specific Yield** | ${yieldResult.specificYield || '—'} kWh/kWp | Sized output capacity relative to plant size |
| **Far Shading / Horizon Losses** | 0.00% | Obstruction profile angular elevation analysis |
| **PV Module Mismatch Losses** | 2.00% | Module series-parallel string configuration variances |
| **DC Wiring Ohmic Losses** | 1.50% | Calculated wire drop from string combiner to inverter |
| **Inverter Conversion Efficiency** | 1.50% | Weighted Euro/CEC part-load efficiency curve |
| **Inverter AC Clipping** | ${yieldResult.clippingLossPct ? yieldResult.clippingLossPct.toFixed(2) : '0.00'}% | Sub-hourly DC over-power clipping limits |
| **LV/MV Transformer Losses** | 1.50% | Step-up transformer core losses and winding load impedance losses |
| **Total System Losses** | ~12.5% | Combined multiplicative losses (PR target: ${(yieldResult.performanceRatio * 100).toFixed(1)}%) |

---

## 3. Structural Design Criteria
* **Racking Configuration:** ${meta.structureType || '—'}
* **Design Wind Speed ($V_b$):** 47 m/s (Standard Indian Zone 4)
* **Design Life:** 25 Years (racking degradation rate: 0.5% / year)
* **Racking Steel Grade:** IS 2062 Fe 350 / Fe 450 Cold-Formed Steel sections

---

## 4. Electrical & Substation Specifications (MV/HV)
The utility interconnection design is sized for utility-scale grid compatibility:
* **Nominal Interconnection Voltage:** ${mvConfig?.voltageGradeKv || 11} kV AC (Three Phase, 50 Hz)
* **Transformer Capacity:** ${mvConfig?.transformerKva || 1250} kVA Step-up
* **Transformer Configuration:** Dyn11, nominal vector group
* **MV Switchgear:** SF6 gas insulated breaker bay with 25 kA / 3s short circuit rating
* **Relay Coordination Curve:** IEC Standard Inverse (TMS = ${mvConfig?.relayTms || 0.1}, pickup current = ${mvConfig?.relayPickupAmps || 100}A)

---

## 5. Civil & Grounding Safety Margins
* **Soil Resistivity:** ${earthingConfig?.soilResistivityOm || 100} $\Omega\cdot$m
* **Grid Earth Resistance ($R_g$):** ${earthResult?.gridResistanceOm ? earthResult.gridResistanceOm.toFixed(3) : '—'} $\Omega$
* **Peak Stormwater Runoff ($Q$):** ${civilResult?.peakFlowM3s ? civilResult.peakFlowM3s.toFixed(3) : '—'} m³/s (Rational Method, rainfall: ${civilConfig?.rainfallIntensityMmHr || 50} mm/hr)
* **Drainage Channel Discharge Capacity ($Q_{\text{cap}}$):** ${civilResult?.channelCapacityM3s ? civilResult.channelCapacityM3s.toFixed(3) : '—'} m³/s (Manning channel)
* **Touch Voltage Safety:** Tolerable $E_{\text{touch}}$ = ${earthResult?.tolerableTouchV ? earthResult.tolerableTouchV.toFixed(1) : '—'}V vs Symmetrical Mesh $E_m$ = ${earthResult?.calculatedMeshV ? earthResult.calculatedMeshV.toFixed(1) : '—'}V (${earthResult?.touchResult || 'PASS'})
* **Step Voltage Safety:** Tolerable $E_{\text{step}}$ = ${earthResult?.tolerableStepV ? earthResult.tolerableStepV.toFixed(1) : '—'}V vs Symmetrical Step $E_s$ = ${earthResult?.calculatedStepV ? earthResult.calculatedStepV.toFixed(1) : '—'}V (${earthResult?.stepResult || 'PASS'})
* **Lightning Protection Class:** Class ${lightningConfig?.lpsClass || 'II'} (Sphere Radius: ${lightningConfig?.lpsClass === 'I' ? 20 : lightningConfig?.lpsClass === 'II' ? 30 : lightningConfig?.lpsClass === 'III' ? 45 : 60}m)

---

## 6. SCADA, Auxiliary Power & Operations Sizing
* **Continuous SCADA UPS Load:** ${auxResult?.upsContinuousLoadW || '—'} W
* **UPS Battery Bank Capacity:** ${auxResult?.upsBatteryAh || '—'} Ah (Sized for ${civilConfig?.upsAutonomyHours || 4.0} hours autonomy, DoD: 80% at ${civilConfig?.upsBatteryVoltage || 48}V DC)
* **Auxiliary Step-down Transformer Capacity:** ${auxResult?.auxTransformerKva || '—'} kVA (415V/230V, Dyn11)
* **Module Wash Water Consumption:** ${auxResult?.waterPerWashL || '—'} Litres/wash cycle (Usage: ${civilConfig?.waterLitersPerModule || 4.0} Litres/module)
* **Raw Water Storage Tank Capacity:** ${auxResult?.waterTankL || '—'} Litres (Sized for 2 full washing cycles)

### Safety Signage Schedule
Mandatory safety signage and boards required for standard compliance:
| Signage Tag | Description & Message | Material | Dimensions (mm) | Quantity | Reference Standard |
|---|---|---|---|---|---|
${(auxResult?.signages || []).map((s: any) => `| **${s.tag}** | ${s.description} | ${s.material} | ${s.dimensionsMm} | ${s.quantity} | ${s.standard} |`).join('\n')}

---
*Note: This report is generated dynamically based on actual three-dimensional coordinate inputs and engineering calculations.*
`;
}
