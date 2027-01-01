// =============================================================================
// Structural Calculation Report (printable HTML → PDF)
//
// Turns a StructuralReport into a stamped-style engineering calculation sheet:
// title block, site wind (IS 875) and seismic (IS 1893) parameters, load
// combinations, per-member IS 800 capacity checks with utilizations, frame
// analysis results, foundation and terrain schedule, and a sign-off block.
//
// The generator is a pure function returning a self-contained HTML string
// (inline-styled, print-ready) so it is unit-testable and framework-free.
// `openPrintableReport` opens it in a new window and invokes the print dialog.
// =============================================================================

import type { StructuralReport } from '../store/types';

export interface CalcReportMeta {
  projectName?: string;
  location?: string;
  systemKwp?: number;
  structureType?: string;
  engineer?: string;
  date?: string;
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

function formatCheckWithClause(check: string): string {
  switch (check.toLowerCase()) {
    case 'buckling':
      return 'Buckling Check (IS 800:2007 Clause 7.5)';
    case 'tension':
      return 'Tension Check (IS 800:2007 Clause 6)';
    case 'bending':
      return 'Bending Check (IS 800:2007 Clause 8.2)';
    case 'deflection':
      return 'Deflection Limit Check (IS 800:2007 Clause 5.6.1 / Table 6)';
    default:
      return check;
  }
}

function row(label: string, value: string): string {
  return `<tr><td class="lbl">${esc(label)}</td><td class="val">${esc(value)}</td></tr>`;
}

/** Build the full calculation-report HTML for a structural report. */
export function buildCalcReportHtml(report: StructuralReport, meta: CalcReportMeta = {}): string {
  const date = meta.date || new Date().toISOString().slice(0, 10);
  const anyFail = report.checks.some(c => c.status === 'FAIL')
    || report.connections?.status === 'FAIL'
    || report.geotechnical?.status === 'FAIL'
    || report.trackerDynamics?.status === 'FAIL';

  const windRows = [
    row('Basic wind speed Vb', `${report.basicWindSpeedMs} m/s`),
    row('Risk factor k1', `${report.k1}`),
    row('Terrain/height factor k2', `${report.k2}`),
    row('Topography factor k3', `${report.k3}`),
    row('Design wind speed Vz', `${report.designWindSpeedMs} m/s`),
    row('Design wind pressure pz', `${report.designWindPressurePa} Pa`),
    row('Net pressure coefficient Cp', `${report.cpNet}`),
  ].join('');

  const seismicRows = report.seismic ? [
    row('Seismic zone', `${report.seismic.zone} (Z=${report.seismic.Z})`),
    row('Importance factor I', `${report.seismic.importanceFactor}`),
    row('Response reduction R', `${report.seismic.responseReduction}`),
    row('Soil type', report.seismic.soilType),
    row('Spectral accel. Sa/g', `${report.seismic.saOverG}`),
    row('Design coeff. Ah', `${report.seismic.Ah}`),
    row('Base shear / support', `${report.seismic.baseShearPerSupportKN} kN`),
    row('Governing lateral action', report.seismic.governs.toUpperCase()),
  ].join('') : row('Seismic', 'Not evaluated (no site coordinates)');

  const loadRows = [
    row('Dead load', `${report.deadLoadPa} Pa`),
    row('Live/snow load', `${report.liveLoadPa} Pa`),
    row('Net panel pressure (down)', `${report.netPanelPressureDownPa} Pa`),
    row('Net panel pressure (uplift)', `${report.netPanelPressureUpPa} Pa`),
    row('Uplift per support', `${report.upliftPerSupportKN} kN`),
  ].join('');

  const snowRows = report.snowCases?.map(c => `
    <tr><td>${esc(c.name.replaceAll('_', ' '))}${c.governing ? ' (governing)' : ''}</td>
      <td class="num">${c.pressurePa} Pa</td><td class="num">${Math.round(c.coverageFraction * 100)}%</td>
      <td class="num">${c.equivalentPressurePa} Pa</td></tr>`).join('') ?? '';

  const comboItems = report.combos.map(c => `<li>${esc(c)}</li>`).join('');

  const checkRows = report.checks.map(c => `
    <tr class="${c.status === 'FAIL' ? 'fail' : ''}">
      <td>${esc(c.role)}${c.upsized ? ' <span class="up">↑</span>' : ''}</td>
      <td>${esc(formatCheckWithClause(c.check))}</td>
      <td class="num">${esc(c.demand)}</td>
      <td class="num">${esc(c.capacity)}</td>
      <td>${esc(c.unit)}</td>
      <td class="num">${Math.round(c.utilization * 100)}%</td>
      <td class="status ${c.status === 'FAIL' ? 'fail' : 'pass'}">${esc(c.status)}</td>
    </tr>`).join('');

  const connectionRows = report.connections ? [
    ...report.connections.boltGroups.map(b => `
      <tr class="${b.status === 'FAIL' ? 'fail' : ''}">
        <td>${esc(b.connection.replaceAll('_', ' '))}</td><td>bolts</td>
        <td>${b.boltsPerConnection} x M${b.diameterMm} ${esc(b.grade)}</td>
        <td class="num">${Math.round(b.interaction * 100)}%</td>
        <td class="status ${b.status === 'FAIL' ? 'fail' : 'pass'}">${b.status}</td>
      </tr>`),
    ...report.connections.welds.map(w => `
      <tr class="${w.status === 'FAIL' ? 'fail' : ''}">
        <td>${esc(w.connection.replaceAll('_', ' '))}</td><td>fillet weld</td>
        <td>${w.filletSizeMm} mm / ${w.effectiveLengthMm} mm effective</td>
        <td class="num">${Math.round(w.utilization * 100)}%</td>
        <td class="status ${w.status === 'FAIL' ? 'fail' : 'pass'}">${w.status}</td>
      </tr>`),
    ...(report.connections.basePlate ? [`
      <tr class="${report.connections.basePlate.status === 'FAIL' ? 'fail' : ''}">
        <td>column base</td><td>base plate</td>
        <td>${report.connections.basePlate.widthMm} x ${report.connections.basePlate.lengthMm} x ${report.connections.basePlate.thicknessMm} mm</td>
        <td class="num">${Math.round(Math.max(report.connections.basePlate.bearingUtilization, report.connections.basePlate.plateUtilization, report.connections.basePlate.anchorUtilization) * 100)}%</td>
        <td class="status ${report.connections.basePlate.status === 'FAIL' ? 'fail' : 'pass'}">${report.connections.basePlate.status}</td>
      </tr>`] : []),
    ...report.connections.clamps.map(c => `
      <tr class="${c.status === 'FAIL' ? 'fail' : ''}">
        <td>${c.kind} clamp</td><td>pull-out</td>
        <td>${c.pullOutDemandKN} / ${c.pullOutCapacityKN} kN</td>
        <td class="num">${Math.round(c.utilization * 100)}%</td>
        <td class="status ${c.status === 'FAIL' ? 'fail' : 'pass'}">${c.status}</td>
      </tr>`),
  ].join('') : '';

  const connectionSection = report.connections ? `
    <h2>6. Connection Design — IS 800:2007 Clause 10 (Connections)</h2>
    <table class="checks">
      <tr><th>Connection</th><th>Check</th><th>Design</th><th>Util.</th><th>Result</th></tr>
      ${connectionRows}
    </table>
    <ul>${report.connections.assumptions.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '';

  const thermalSection = report.thermalExpansion ? `
    <h3>Thermal Movement</h3>
    <table class="params">
      ${row('As-drawn table footprint', report.tableFootprint ? `${report.tableFootprint.widthM} x ${report.tableFootprint.heightM} m (${report.tableFootprint.moduleCount} modules)` : 'Not available')}
      ${row('Temperature range / movement', `${report.thermalExpansion.temperatureRangeC} C / ${report.thermalExpansion.movementMm} mm`)}
      ${row('Maximum uninterrupted segment', `${report.thermalExpansion.maxSegmentLengthM} m`)}
      ${row('Expansion joints / minimum gap', `${report.thermalExpansion.expansionJointCount} / ${report.thermalExpansion.minimumJointGapMm} mm`)}
    </table>` : '';

  const trackerSection = report.trackerDynamics ? `
    <h2>8. Tracker Dynamics, Stow &amp; Fatigue</h2>
    <table class="params">
      ${row('Bending / torsional frequency', `${report.trackerDynamics.bendingFrequencyHz} / ${report.trackerDynamics.torsionalFrequencyHz} Hz`)}
      ${row('Design wind speed', `${report.trackerDynamics.designWindMs} m/s`)}
      ${row('Vortex / galloping / flutter threshold', `${report.trackerDynamics.criticalVortexWindMs} / ${report.trackerDynamics.gallopingOnsetWindMs} / ${report.trackerDynamics.flutterScreenWindMs} m/s`)}
      ${row('Stow angle', `${report.trackerDynamics.stowAngleDeg} deg`)}
      ${row('Bearing / drive fatigue utilization', `${Math.round(report.trackerDynamics.bearingFatigueUtilization * 100)}% / ${Math.round(report.trackerDynamics.driveFatigueUtilization * 100)}%`)}
      ${row('Governing check', `${report.trackerDynamics.governing.toUpperCase()} - ${report.trackerDynamics.status}`)}
    </table>
    <table class="checks">
      <tr><th>Case</th><th>Angle</th><th>Pressure</th><th>Drive torque</th></tr>
      ${report.trackerDynamics.windCases.map(c => `<tr><td>${c.label}</td><td>${c.angleDeg} deg</td><td>${c.pressureKPa} kPa</td><td>${c.torquePerDriveKNm} kNm</td></tr>`).join('')}
    </table>
    <ul>${report.trackerDynamics.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '';

  const geotechnicalSection = report.geotechnical ? `
    <h2>9. Geotechnical Foundation Design</h2>
    <table class="params">
      ${row('Method', report.geotechnical.method)}
      ${row('Foundation / design depth', `${report.geotechnical.foundationType} / ${report.geotechnical.designDepthM} m`)}
      ${row('Allowable compression', `${report.geotechnical.allowableCompressionKN} kN`)}
      ${row('Allowable uplift', `${report.geotechnical.allowableUpliftKN} kN`)}
      ${row('Allowable lateral', `${report.geotechnical.allowableLateralKN} kN`)}
      ${report.geotechnical.allowableBearingKPa !== undefined ? row('Applied / allowable bearing', `${report.geotechnical.bearingPressureKPa} / ${report.geotechnical.allowableBearingKPa} kPa`) : ''}
      ${report.geotechnical.settlementMm !== undefined ? row('Estimated immediate settlement', `${report.geotechnical.settlementMm} mm`) : ''}
      ${row('Governing check', `${report.geotechnical.governing.toUpperCase()} - ${report.geotechnical.status}`)}
    </table>
    <ul>${report.geotechnical.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '';

  const terrainSection = report.terrain ? `
    <h2>10. Terrain &amp; Pile Schedule</h2>
    <table class="params">
      ${row('Ground slope', `${report.terrain.slopePercent}% @ ${report.terrain.slopeAzimuthDeg}°`)}
      ${row('Ground relief across array', `${report.terrain.groundReliefM} m`)}
      ${row('Pile length (min–max)', `${report.terrain.minPileLengthM}–${report.terrain.maxPileLengthM} m`)}
      ${row('Average pile length', `${report.terrain.avgPileLengthM} m`)}
      ${row('Total pile steel', `${report.terrain.totalPileLengthM} m`)}
      ${row('Estimated cut/fill', `${report.terrain.cutFillVolumeM3} m³`)}
    </table>` : '';

  const notesItems = report.notes.map(n => `<li>${esc(n)}</li>`).join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Structural Calculation — ${esc(meta.projectName || 'Solar PV')}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #111; margin: 0; padding: 24px; font-size: 12px; }
  .sheet { max-width: 800px; margin: 0 auto; }
  header { border-bottom: 3px solid #0e7490; padding-bottom: 10px; margin-bottom: 16px; }
  header h1 { margin: 0 0 4px; font-size: 20px; color: #0e7490; }
  header .sub { color: #555; font-size: 12px; }
  .titleblock { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin: 10px 0 20px; }
  .titleblock div { border-bottom: 1px dotted #ccc; padding: 2px 0; }
  .titleblock b { color: #333; }
  h2 { font-size: 14px; color: #0e7490; border-bottom: 1px solid #ddd; padding-bottom: 3px; margin: 20px 0 8px; }
  h3 { font-size: 12px; color: #0e7490; margin: 12px 0 6px; }
  table { border-collapse: collapse; width: 100%; }
  table.params td { padding: 3px 6px; border-bottom: 1px solid #f0f0f0; }
  table.params td.lbl { color: #555; width: 55%; }
  table.params td.val { font-weight: 600; text-align: right; }
  table.checks { margin-top: 6px; }
  table.checks th { background: #0e7490; color: #fff; padding: 5px 6px; text-align: left; font-size: 11px; }
  table.checks td { padding: 4px 6px; border-bottom: 1px solid #eee; }
  table.checks td.num { text-align: right; font-variant-numeric: tabular-nums; }
  table.checks tr.fail td { background: #fef2f2; }
  .status.pass { color: #16a34a; font-weight: 700; }
  .status.fail { color: #dc2626; font-weight: 700; }
  .up { color: #d97706; }
  ul { margin: 6px 0; padding-left: 20px; }
  .verdict { margin: 16px 0; padding: 10px 14px; border-radius: 6px; font-weight: 600; }
  .verdict.ok { background: #f0fdf4; color: #16a34a; border: 1px solid #bbf7d0; }
  .verdict.no { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
  .signoff { margin-top: 32px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; }
  .signoff div { border-top: 1px solid #333; padding-top: 4px; color: #555; font-size: 11px; }
  footer { margin-top: 24px; border-top: 1px solid #ddd; padding-top: 8px; color: #888; font-size: 10px; }
  @media print { body { padding: 0; } .noprint { display: none; } }
</style></head>
<body><div class="sheet">
  <header>
    <h1>Structural Design Calculation</h1>
    <div class="sub">Solar PV Mounting Structure — IS 875 Part 3:2015 · IS 800:2007 (Limit State Design) · IS 1893 Part 1:2016</div>
  </header>

  <div class="titleblock">
    <div><b>Project:</b> ${esc(meta.projectName || 'Solar PV Installation')}</div>
    <div><b>Location:</b> ${esc(meta.location || '—')}</div>
    <div><b>System size:</b> ${meta.systemKwp ? esc(meta.systemKwp.toFixed(2)) + ' kWp' : '—'}</div>
    <div><b>Structure type:</b> ${esc(meta.structureType || '—')}</div>
    <div><b>Date:</b> ${esc(date)}</div>
    <div><b>Engineer:</b> ${esc(meta.engineer || '—')}</div>
  </div>

  <div class="verdict ${anyFail ? 'no' : 'ok'}">
    ${anyFail ? '✗ ONE OR MORE MEMBER CHECKS FAIL — design revision required.' : '✓ All member capacity checks PASS at the design load combinations.'}
  </div>

  <h2>1. Wind Load — IS 875 Part 3:2015</h2>
  <table class="params">${windRows}</table>

  <h2>2. Seismic — IS 1893 Part 1:2016</h2>
  <table class="params">${seismicRows}</table>

  <h2>3. Design Loads</h2>
  <table class="params">${loadRows}</table>
  ${snowRows ? `<h3>Snow Distribution Cases</h3><table class="checks"><tr><th>Case</th><th>Local pressure</th><th>Coverage</th><th>Equivalent pressure</th></tr>${snowRows}</table>` : ''}

  <h2>4. Load Combinations — IS 800:2007 Clause 3.5 / 5.3 (Limit State Design)</h2>
  <ul>${comboItems}</ul>

  <h2>5. Member Capacity Checks — IS 800:2007</h2>
  <table class="checks">
    <tr><th>Member</th><th>Check</th><th>Demand</th><th>Capacity</th><th>Unit</th><th>Util.</th><th>Result</th></tr>
    ${checkRows}
  </table>

  ${connectionSection}
  ${thermalSection}

  <h2>7. Analysis Notes</h2>
  <ul>${notesItems}</ul>
  ${trackerSection}
  ${geotechnicalSection}
  ${terrainSection}

  <div class="signoff">
    <div>Designed by / Date</div>
    <div>Checked / Approved by / Date</div>
  </div>

  <footer>
    Generated by Solar Studio structural engine. Section sizing is auto-optimised to satisfy the governing
    combination; ↑ marks members up-sized by the engine. This calculation covers the mounting structure only
    and should be reviewed and stamped by a licensed structural engineer before construction.
  </footer>
</div></body></html>`;
}

/** Open the report in a new window and trigger the browser print dialog. */
export function openPrintableReport(html: string): void {
  const w = window.open('', '_blank');
  if (!w) { alert('Popup blocked — allow popups to print the calculation report.'); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  // Give the new document a tick to lay out before printing.
  setTimeout(() => { try { w.print(); } catch { /* user can print manually */ } }, 400);
}
