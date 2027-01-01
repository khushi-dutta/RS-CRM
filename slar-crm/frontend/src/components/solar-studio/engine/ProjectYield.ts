import { MODULE_DATABASE, getEffectiveInverters, getTotalInverterCapacityKw, getWiredSubArrays, useDesignStore } from '../store/designStore';
import { aggregateSystemYield, energyOptionsToYield } from './SystemYield';
import { computeSiteHorizonProfile } from './HorizonProfileEngine';

/**
 * Yearly generation of the whole design, from its tilt, direction, shading, weather and inverters.
 * Every figure on screen and in the reports comes from here, so they always agree. Panels left unwired give nothing. Null without panels.
 */
export function calculateProjectYield(state: ReturnType<typeof useDesignStore.getState>) {
  const { weatherData, energyOptions } = state;
  const subArrays = getWiredSubArrays(state.inverters, state.subArrays);
  if (!subArrays.some(sa => sa.modules.length > 0)) return null;
  const result = aggregateSystemYield({
    subArrays,
    getModuleSpec: (id) => MODULE_DATABASE.find(m => m.id === id),
    latitude: state.latitude,
    monthlyClearness: weatherData.monthlyClearness,
    monthlyTempC: weatherData.monthlyTempC,
    albedo: weatherData.albedo,
    solarAccess: state.solarAccess,
    solarAccessRun: state.solarAccessRun,
    annualConsumptionKwh: state.annualConsumptionKwh,
    totalInverterAcKw: getTotalInverterCapacityKw(getEffectiveInverters(state.inverters, state.subArrays, state.projectConfig)) || null,
    measuredResource: weatherData.measuredResource,
    hourlyWeather: weatherData.hourly,
    ...energyOptionsToYield(energyOptions),
    // The horizon comes from the terrain and tall objects, unless an angle was typed in
    ...(energyOptions.horizonElevationDeg === 0 ? { horizonProfile: computeSiteHorizonProfile(state) } : {}),
  });
  return result.totalKw > 0 && result.annualKwh > 0 ? result : null;
}
