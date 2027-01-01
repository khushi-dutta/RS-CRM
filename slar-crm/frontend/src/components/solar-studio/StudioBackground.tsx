import { useEffect } from 'react';
import { useStudioStore } from './hooks/useStudioStore';
import { useDesignStore } from './store/designStore';
import { calculateProjectYield } from './engine/ProjectYield';
import { calculateSolarPosition, estimateTimezoneOffsetMinutes } from '../../utils/solar-calculations';

/** Keeps the sun and the energy figures up to date, whichever panel is open. Draws nothing. */
export default function StudioBackground() {
  useSunSimulation();
  useEnergyResults();
  return null;
}

function useSunSimulation() {
  const store = useStudioStore();
  const { sunSimulation, locationData } = store;
  const { enabled, day, month, hour, minute, isPlaying, playMode } = sunSimulation;

  useEffect(() => {
    if (!enabled) return;
    // Without a location yet, the sun of Delhi still gives a moving sun and shadows
    const lat = locationData?.lat ?? 28.6139;
    const lng = locationData?.lng ?? 77.2090;
    // The clock at the site, not the one of this computer
    const timezoneOffsetMinutes =
      (locationData as { timezoneOffsetMinutes?: number } | null)?.timezoneOffsetMinutes ?? estimateTimezoneOffsetMinutes(lng);
    const position = calculateSolarPosition(lat, lng, day, month, hour, minute, timezoneOffsetMinutes);
    store.setSunSimulation({ sunAzimuth: position.azimuth, sunElevation: position.elevation });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, day, month, hour, minute, locationData]);

  // 15 minutes of sun every 120 ms: a whole day in about 12 seconds
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      const { sunSimulation: sim, setSunSimulation } = useDesignStore.getState();
      if (sim.playMode === 'hour') {
        const time = (sim.hour * 60 + sim.minute + 15) % (24 * 60);
        setSunSimulation({ hour: Math.floor(time / 60), minute: time % 60 });
        return;
      }
      const daysInMonth = new Date(new Date().getFullYear(), sim.month, 0).getDate();
      if (sim.day < daysInMonth) setSunSimulation({ day: sim.day + 1 });
      else setSunSimulation({ day: 1, month: (sim.month % 12) + 1 });
    }, 120);
    return () => clearInterval(timer);
  }, [isPlaying, playMode]);
}

function useEnergyResults() {
  const store = useStudioStore();
  // A short wait, so dragging or typing does not work the year out at every step
  useEffect(() => {
    const timer = setTimeout(() => {
      const y = calculateProjectYield(useDesignStore.getState());
      store.setEnergyResults(y ? {
        calculated: true,
        lastCalculatedAt: new Date(),
        annualGenerationMWh: y.annualKwh / 1000,
        lifetimeGenerationMWh: y.lifetimeGeneration / 1000,
        specGenKwhPerKwp: y.specificYield,
        performanceRatio: y.performanceRatio,
        energyOffsetPct: y.energyOffsetPct ?? 0,
        systemKWp: y.totalKw,
        monthlyBreakdown: y.monthlyKwh.map(kwh => kwh / 1000),
        model: y.model,
        simulatedHours: y.simulatedHours,
        clippingLossPct: y.clippingLossPct,
        inverterLossPct: y.inverterLossPct,
        temperatureLossPct: y.temperatureLossPct,
      } : { calculated: false, annualGenerationMWh: 0, lifetimeGenerationMWh: 0, systemKWp: 0 });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.subArrays, store.inverters, store.projectConfig, store.latitude, store.weatherData, store.solarAccess,
      store.solarAccessRun, store.energyOptions, store.annualConsumptionKwh, store.demSurface, store.obstructions]);
}
