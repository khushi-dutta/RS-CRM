import { useMemo } from 'react';
import { useStudioStore } from '../hooks/useStudioStore';
import { useDesignStore } from '../store/designStore';
import { cableLabel } from '../engine/AcCableSizing';
import { getEngineeringStudy } from '../engine/UnifiedBOMEngine';

const COOLING = {
  'natural-convection': 'None, natural air is enough',
  'forced-air-ventilation': 'Fans',
  'active-hvac-refrigeration': 'Air conditioning',
};

function Result({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="panel-field-row" style={{ marginBottom: 8 }}>
      <span className="panel-label">{label}</span>
      <span className={`study-value ${ok === undefined ? '' : ok ? 'ok' : 'bad'}`}>{value}</span>
    </div>
  );
}

/** The cable, fault, arc-flash, load-flow, trench, cooling and battery results behind the parts list. */
export default function ElectricalStudyPanel() {
  const store = useStudioStore();
  const { subArrays, inverters, roofs, projectConfig, bessConfig } = store;
  const study = useMemo(
    () => getEngineeringStudy(useDesignStore.getState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subArrays, inverters, roofs, projectConfig, bessConfig],
  );
  const { lowVoltage: lv, trench, cooling, battery } = study;
  if (!lv) return <div className="panel-section panel-hint">Add panels to see the electrical checks.</div>;

  return (
    <div className="panel-section">
      <div className="panel-section-title">Electrical checks</div>
      <Result label="Main AC cable" value={`${cableLabel(lv.cable.runs, lv.cable.sizeMm2)} copper, ${lv.runM.toFixed(0)} m`} />
      {lv.cable.runs > 1 && lv.cable.runs <= 6 && <p className="panel-hint">{lv.cable.runs} cables side by side, as one cannot carry the current.</p>}
      {lv.cable.runs > 6 && <p className="panel-hint">That is a lot of cables for one low-voltage line. A system this big usually gets its own transformer, so ask an electrical engineer.</p>}
      <Result label="Main breaker" value={`${lv.breaker.ratingA} A${lv.breaker.tripA < lv.breaker.ratingA ? `, set to ${lv.breaker.tripA} A` : ''}`} ok={lv.breaker.isEnough} />
      <Result label="Voltage drop" value={`${lv.cable.voltageDrop.voltageDropPct}% (limit 2%)`} ok={lv.cable.voltageDrop.isCompliant} />
      <Result label="Longest run allowed" value={`${lv.cable.voltageDrop.maxLengthM} m`} />
      <Result label="Short-circuit current" value={`${lv.shortCircuit.shortCircuitCurrentIscKa} kA (limit 36 kA)`} ok={lv.shortCircuit.isSwitchgearCompliant} />
      <Result label="Peak fault current" value={`${lv.shortCircuit.peakFaultCurrentIpKa} kA`} />
      <Result label="Breakers trip in order" value={lv.selectivity.isSelective ? 'Yes' : 'Not fully'} ok={lv.selectivity.isSelective} />
      <p className="panel-hint">{lv.selectivity.coordinationStatus}</p>
      <Result label="Arc-flash energy" value={`${lv.arcFlash.incidentEnergyCalPerCm2} cal/cm²`} ok={!lv.arcFlash.isDangerousAbove40Cal} />
      <Result label="Safe distance" value={`${lv.arcFlash.arcFlashBoundaryMeters} m`} />
      <p className="panel-hint">{lv.arcFlash.ppeCategory}. {lv.arcFlash.requiredPPEDescription}</p>
      {lv.loadFlow.isConverged ? (
        <>
          <Result label="Busiest cable load" value={`${lv.maxLoadingPct.toFixed(1)}%`} ok={lv.maxLoadingPct <= 100} />
          <Result label="AC cable losses" value={`${lv.totalLossKw.toFixed(2)} kW`} />
        </>
      ) : <Result label="Load flow" value="No answer found" ok={false} />}

      {cooling && (
        <>
          <div className="panel-subtitle">Inverter cooling</div>
          <Result label="Heat to remove" value={`${(cooling.totalHeatLoadW / 1000).toFixed(2)} kW`} />
          <Result label="Cooling needed" value={COOLING[cooling.recommendedCoolingMethod]} />
          {cooling.recommendedCoolingMethod === 'forced-air-ventilation' && (
            <Result label="Airflow" value={`${Math.ceil(cooling.requiredAirflowM3PerHour)} m³/h`} />
          )}
        </>
      )}

      {trench && (
        <>
          <div className="panel-subtitle">Underground cable trench</div>
          <Result label="Conduit" value={trench.selectedConduitTradeSize} />
          <Result label="Conduit fill" value={`${trench.actualConduitFillPct}%`} ok={trench.isConduitFillCompliant} />
          <Result label="Digging" value={`${trench.excavationVolumeM3} m³`} />
          <Result label="Sand bed" value={`${trench.sandBeddingVolumeM3} m³`} />
        </>
      )}

      {battery && (
        <>
          <div className="panel-subtitle">Battery</div>
          <Result label="Installed size" value={`${battery.nominalInstalledEnergyKwh} kWh`} />
          <Result label="Usable" value={`${battery.requiredUsableEnergyKwh} kWh`} />
        </>
      )}
    </div>
  );
}
