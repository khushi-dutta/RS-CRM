// =============================================================================
// Energy Calculation Panel
// =============================================================================

import { useMemo, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import {
  useDesignStore,
  MODULE_DATABASE,
  getEffectiveInverters,
  getInverterUnitCount,
  getTotalInverterCapacityKw,
} from '../store/designStore';
import { aggregateSystemYield, energyOptionsToYield } from '../engine/SystemYield';
import { computeSiteHorizonProfile } from '../engine/HorizonProfileEngine';
import { computeExceedance } from '../engine/YieldUncertainty';

export default function EnergyCalculationPanel() {
  const store = useDesignStore();
  const { energyResults, subArrays, inverters } = store;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleTMYFile = async (file: File) => {
    const text = await file.text();
    const res = store.importTMYWeather(text, file.name);
    setImportMsg({ ok: res.ok, text: res.ok ? `${res.message}${res.warnings.length ? ' ⚠ ' + res.warnings.join(' ') : ''}` : res.message });
    if (res.ok) handleCalculate();
  };

  // P50/P90 exceedance band for the calculated annual generation. Recomputed
  // live from the stored annual figure + the resource-source uncertainty.
  const exceedance = energyResults.calculated && energyResults.annualGenerationMWh > 0
    ? computeExceedance(energyResults.annualGenerationMWh * 1000, !!store.weatherData.measuredResource)
    : null;

  // Count modules
  const moduleCount = subArrays.reduce((sum, sa) => sum + sa.modules.length, 0);
  const effectiveInverters = useMemo(
    () => getEffectiveInverters(inverters, subArrays, store.projectConfig),
    [inverters, subArrays, store.projectConfig],
  );
  const inverterCount = getInverterUnitCount(effectiveInverters);
  const optimizerCount = 0; // TODO: Add optimizer tracking

  // Total inverter AC capacity (kW) across all placed inverters — drives the
  // clipping model in the yield engine.
  const totalInverterAcKw = getTotalInverterCapacityKw(effectiveInverters);

  const handleCalculate = () => {
    if (moduleCount === 0) return;

    // Aggregate yield via the shared engine so this panel, the Right panel and
    // any future surface report identical numbers. Each sub-array's tilt,
    // azimuth and per-module shading (solar access) are respected, along with
    // the fetched NASA POWER / NSRDB clearness, temperature and albedo.
    const y = aggregateSystemYield({
      subArrays,
      getModuleSpec: (id) => MODULE_DATABASE.find(m => m.id === id),
      latitude: store.latitude,
      monthlyClearness: store.weatherData.monthlyClearness,
      monthlyTempC: store.weatherData.monthlyTempC,
      albedo: store.weatherData.albedo,
      solarAccess: store.solarAccess,
      solarAccessRun: store.solarAccessRun,
      annualConsumptionKwh: store.annualConsumptionKwh,
      totalInverterAcKw: totalInverterAcKw > 0 ? totalInverterAcKw : null,
      measuredResource: store.weatherData.measuredResource,
      hourlyWeather: store.weatherData.hourly,
      ...energyOptionsToYield(store.energyOptions),
      // Auto horizon from the imported DEM / tall obstructions when the user
      // hasn't set a manual uniform horizon angle.
      ...(store.energyOptions.horizonElevationDeg === 0
        ? { horizonProfile: computeSiteHorizonProfile(store) }
        : {}),
    });

    if (y.totalKw === 0) return;

    store.setEnergyResults({
      calculated: true,
      lastCalculatedAt: new Date(),
      annualGenerationMWh: y.annualKwh / 1000,
      specGenKwhPerKwp: y.specificYield,
      performanceRatio: y.performanceRatio,
      // Offset is null when no consumption entered; store 0 and let the UI show "—".
      energyOffsetPct: y.energyOffsetPct ?? 0,
      systemKWp: y.totalKw,
      monthlyBreakdown: y.monthlyKwh.map(kwh => kwh / 1000),
      model: y.model,
      simulatedHours: y.simulatedHours,
      clippingLossPct: y.clippingLossPct,
      inverterLossPct: y.inverterLossPct,
      temperatureLossPct: y.temperatureLossPct,
    });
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

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span style={{ color: '#94a3b8', fontSize: 12 }}>Simulation</span>
              <span style={{ color: energyResults.model === 'hourly-8760' ? '#10b981' : '#94a3b8', fontSize: 12, fontWeight: 600 }}>
                {energyResults.model === 'hourly-8760' ? `${energyResults.simulatedHours} hourly steps` : '12 representative months'}
              </span>
            </div>
            {energyResults.model === 'hourly-8760' && (
              <div style={{ fontSize: 10, color: '#64748b', marginBottom: 8 }}>
                Temperature {energyResults.temperatureLossPct.toFixed(1)}% · inverter {energyResults.inverterLossPct.toFixed(1)}% · clipping {energyResults.clippingLossPct.toFixed(1)}%
              </div>
            )}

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
                {store.annualConsumptionKwh && store.annualConsumptionKwh > 0
                  ? `${energyResults.energyOffsetPct.toFixed(0)} %`
                  : '—'}
              </span>
            </div>
          </div>

          {/* P50/P90 exceedance band */}
          {exceedance && (
            <div style={{ marginBottom: 12, padding: '10px 12px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600 }}>Exceedance (bankability)</span>
                <span title="P90 = the annual energy exceeded in 90% of years. Combined uncertainty of resource, transposition, soiling, degradation and availability."><Info size={12} color="#64748b" /></span>
              </div>
              {[
                { label: 'P50 (median)', val: exceedance.p50Kwh, color: '#f59e0b' },
                { label: 'P75', val: exceedance.p75Kwh, color: '#eab308' },
                { label: 'P90 (bankable)', val: exceedance.p90Kwh, color: '#10b981' },
                { label: 'P99 (worst-case)', val: exceedance.p99Kwh, color: '#94a3b8' },
              ].map(row => (
                <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                  <span style={{ color: '#cbd5e1', fontSize: 12 }}>{row.label}</span>
                  <span style={{ color: row.color, fontSize: 13, fontWeight: 600 }}>{(row.val / 1000).toFixed(2)} MWh</span>
                </div>
              ))}
              <div style={{ fontSize: 10, color: '#64748b', marginTop: 4 }}>
                σ={(exceedance.sigmaFraction * 100).toFixed(1)}% · P90/P50={exceedance.p90OverP50.toFixed(3)} · {store.weatherData.measuredResource ? 'measured/TMY resource' : 'satellite climatology'}
              </div>
              {store.weatherData.hourly && (
                <div style={{ fontSize: 10, color: '#10b981', marginTop: 4 }}>
                  Full hourly model · {store.weatherData.hourly.length.toLocaleString()} weather records
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Annual Consumption input (drives Energy Offset) */}
      <div style={{ marginBottom: 12 }}>
        <label style={{ color: '#94a3b8', fontSize: 12, display: 'block', marginBottom: 6 }}>
          Annual Consumption (kWh/year)
        </label>
        <input
          type="number"
          min={0}
          placeholder="e.g. 6000"
          value={store.annualConsumptionKwh ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            store.setAnnualConsumptionKwh(v === '' ? null : Math.max(0, Number(v)));
          }}
          style={{
            width: '100%',
            padding: '8px 10px',
            background: '#0f0f0f',
            border: '1px solid #2a2d3a',
            borderRadius: 6,
            color: '#f1f5f9',
            fontSize: 13,
          }}
        />
      </div>

      {/* Solar resource source + TMY import */}
      <div style={{ marginBottom: 12, borderTop: '1px solid #2a2d3a', paddingTop: 12 }}>
        <div style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
          Solar Resource
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Source</span>
          <span style={{ color: store.weatherData.measuredResource ? '#10b981' : '#94a3b8', fontSize: 12, fontWeight: 600 }}>
            {store.weatherData.importedFileName
              ? `TMY: ${store.weatherData.importedFileName}`
              : store.weatherData.source || 'Not fetched'}
          </span>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tmy,.epw,.txt"
          style={{ display: 'none' }}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleTMYFile(f); e.target.value = ''; }}
        />
        <button
          onClick={() => fileInputRef.current?.click()}
          style={{ width: '100%', padding: '8px 12px', background: 'transparent', border: '1px solid #2a2d3a', borderRadius: 6, color: '#cbd5e1', fontSize: 12, cursor: 'pointer' }}
        >
          Import TMY / hourly weather file (CSV)
        </button>
        <div style={{ fontSize: 10, color: '#64748b', marginTop: 6 }}>
          NSRDB PSM3, PVGIS TMY or hourly CSV with GHI. Imported rows run through the full hourly temperature, inverter-efficiency and clipping model.
        </div>
        {importMsg && (
          <div style={{ fontSize: 11, color: importMsg.ok ? '#10b981' : '#ef4444', marginTop: 6 }}>{importMsg.text}</div>
        )}
      </div>

      {/* Battery storage (BESS) */}
      <div style={{ marginBottom: 12, borderTop: '1px solid #2a2d3a', paddingTop: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
          <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600 }}>Battery Storage (BESS)</span>
          <input type="checkbox" checked={store.bessConfig.enabled}
            onChange={(e) => store.setBessConfig({ enabled: e.target.checked })} />
        </label>
        {store.bessConfig.enabled && (
          <div style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ color: '#cbd5e1', fontSize: 12 }}>Application</span>
              <select value={store.bessConfig.application}
                onChange={(e) => store.setBessConfig({ application: e.target.value as any })}
                style={{ background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12, padding: '3px 6px' }}>
                <option value="solar-self-consumption">Self-consumption</option>
                <option value="backup">Backup power</option>
                <option value="peak-shaving">Peak shaving</option>
                <option value="tou-arbitrage">ToU arbitrage</option>
              </select>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <span style={{ color: '#cbd5e1', fontSize: 12 }}>Power (kW)</span>
              <input type="number" min={1} step={1} value={store.bessConfig.targetPowerKw}
                onChange={(e) => store.setBessConfig({ targetPowerKw: Math.max(1, Number(e.target.value)) })}
                style={{ width: 70, padding: '3px 8px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12 }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ color: '#cbd5e1', fontSize: 12 }}>Duration (h)</span>
              <input type="number" min={0.5} step={0.5} value={store.bessConfig.targetDurationHours}
                onChange={(e) => store.setBessConfig({ targetDurationHours: Math.max(0.5, Number(e.target.value)) })}
                style={{ width: 70, padding: '3px 8px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12 }} />
            </div>
            <div style={{ fontSize: 10, color: '#64748b' }}>
              Battery racks, PCS, BMS and HVAC are added to the project BOM.
            </div>
          </div>
        )}
      </div>

      {/* Advanced model options */}
      <div style={{ marginBottom: 12, borderTop: '1px solid #2a2d3a', paddingTop: 12 }}>
        <div style={{ color: '#94a3b8', fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
          Advanced Model
        </div>

        {/* Bifacial */}
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, cursor: 'pointer' }}>
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Bifacial modules</span>
          <input
            type="checkbox"
            checked={store.energyOptions.bifacialEnabled}
            onChange={(e) => store.setEnergyOptions({ bifacialEnabled: e.target.checked })}
          />
        </label>
        {store.energyOptions.bifacialEnabled && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ color: '#64748b', fontSize: 11 }}>Bifaciality (0–1)</span>
            <input
              type="number" min={0} max={1} step={0.05}
              value={store.energyOptions.bifacialityFactor}
              onChange={(e) => store.setEnergyOptions({ bifacialityFactor: Math.max(0, Math.min(1, Number(e.target.value))) })}
              style={{ width: 70, padding: '4px 8px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12 }}
            />
          </div>
        )}

        {store.energyOptions.bifacialEnabled && (
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, cursor: 'pointer' }}
            title="Geometric ground view-factor rear-irradiance model (row pitch, clearance, albedo) instead of a flat gain factor.">
            <span style={{ color: '#cbd5e1', fontSize: 12 }}>View-factor rear model</span>
            <input
              type="checkbox"
              checked={!!store.energyOptions.viewFactorBifacialEnabled}
              onChange={(e) => store.setEnergyOptions({ viewFactorBifacialEnabled: e.target.checked })}
            />
          </label>
        )}

        {/* Electrical mismatch under partial shading */}
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, cursor: 'pointer' }}
          title="Bypass-diode string model: a shaded module drags its string non-linearly instead of averaging out. Needs Solar Analysis to be run.">
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Electrical shading mismatch</span>
          <input
            type="checkbox"
            checked={!!store.energyOptions.electricalMismatchEnabled}
            onChange={(e) => store.setEnergyOptions({ electricalMismatchEnabled: e.target.checked })}
          />
        </label>

        {/* Soiling */}
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, cursor: 'pointer' }}>
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Regional soiling (India)</span>
          <input
            type="checkbox"
            checked={store.energyOptions.soilingEnabled}
            onChange={(e) => store.setEnergyOptions({ soilingEnabled: e.target.checked })}
          />
        </label>

        {/* Horizon */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Horizon angle (°)</span>
          <input
            type="number" min={0} max={45} step={1}
            value={store.energyOptions.horizonElevationDeg}
            onChange={(e) => store.setEnergyOptions({ horizonElevationDeg: Math.max(0, Math.min(45, Number(e.target.value))) })}
            title="Uniform far-horizon obstruction elevation. 0 = open sky."
            style={{ width: 70, padding: '4px 8px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12 }}
          />
        </div>

        {/* Sky-view factor (diffuse availability for solar access) */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Sky-view factor</span>
          <input
            type="number" min={0} max={1} step={0.05}
            value={store.energyOptions.skyViewFactor}
            onChange={(e) => store.setEnergyOptions({ skyViewFactor: Math.max(0, Math.min(1, Number(e.target.value))) })}
            title="Fraction of sky-diffuse that reaches shaded modules (1 = open sky, lower for dense/urban sites). Re-run Solar Analysis to apply."
            style={{ width: 70, padding: '4px 8px', background: '#0f0f0f', border: '1px solid #2a2d3a', borderRadius: 6, color: '#f1f5f9', fontSize: 12 }}
          />
        </div>
      </div>

      {/* Calculate Button */}
      <button
        onClick={handleCalculate}
        disabled={moduleCount === 0}
        style={{
          width: '100%',
          padding: '10px 16px',
          background: 'transparent',
          border: '1px solid #171717',
          borderRadius: 6,
          color: moduleCount === 0 ? '#64748b' : '#171717',
          fontSize: 13,
          fontWeight: 500,
          cursor: moduleCount === 0 ? 'not-allowed' : 'pointer',
          transition: 'all 0.2s',
        }}
        onMouseEnter={(e) => {
          if (moduleCount > 0) {
            e.currentTarget.style.background = '#171717';
            e.currentTarget.style.color = 'white';
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'transparent';
          e.currentTarget.style.color = moduleCount === 0 ? '#64748b' : '#171717';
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
