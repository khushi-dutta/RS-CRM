/** Yearly energy of a system nobody has designed yet: Delhi's 5.5 hours of full sun a day, 80% of it used. */
const STANDARD_KWH_PER_KW = 5.5 * 0.8 * 365;

/**
 * Yearly energy to quote for a system of this size (kWh). With a 3D design it is the design's own figure,
 * in proportion when the quote is for another size. Designs saved before they kept one get the standard figure.
 */
export function quoteEnergyKwh(systemKw: number, design?: { systemKw: number; annualKwh?: number | null } | null): number {
  const perKw = design?.annualKwh && design.systemKw > 0 ? design.annualKwh / design.systemKw : STANDARD_KWH_PER_KW;
  return Math.round(systemKw * perKw);
}
