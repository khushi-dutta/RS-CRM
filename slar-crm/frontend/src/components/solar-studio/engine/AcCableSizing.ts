import { calculate3PhaseVoltageDrop } from './ThreePhaseElectrical';

/** Copper cables: [size mm², current it carries alone (A), resistance Ω/km] */
const COPPER_CABLES: Array<[number, number, number]> = [
  [4, 32, 4.61], [6, 41, 3.08], [10, 57, 1.83], [16, 76, 1.15],
  [25, 101, 0.727], [35, 125, 0.524], [50, 151, 0.387], [70, 192, 0.268], [95, 232, 0.193],
];

/** Each limit is the share of its current a cable may carry beside that many others, as they warm each other. IEC 60364-5-52, table B.52.17. */
const GROUPING = {
  tray: [1, 0.88, 0.82, 0.77, 0.75, 0.73, 0.73, 0.72, 0.72],
  bundled: [1, 0.8, 0.7, 0.65, 0.6, 0.57, 0.54, 0.52, 0.5],
};
export type CableLaying = keyof typeof GROUPING;

export function groupingFactor(runs: number, laying: CableLaying): number {
  // The table gives bundles of 12, 16 and 20 too, and a single layer does not get worse after 9
  if (laying === 'bundled' && runs > 9) return runs <= 12 ? 0.45 : runs <= 16 ? 0.41 : 0.38;
  return GROUPING[laying][Math.min(runs, 9) - 1];
}

/** "95 mm²", or "3 × 95 mm²" for cables side by side */
export const cableLabel = (runs: number, sizeMm2: number, unit = 'mm²') =>
  `${runs > 1 ? `${runs} × ` : ''}${sizeMm2} ${unit}`;

export interface MainCable {
  sizeMm2: number;
  /** Cables side by side */
  runs: number;
  /** What they carry together, with the grouping allowed for (A) */
  ratedCurrentA: number;
  /** Of all of them together */
  resistanceOhmsPerKm: number;
  voltageDrop: ReturnType<typeof calculate3PhaseVoltageDrop>;
}

/** The fewest cables, then the smallest size, that carry 1.25 × the current and stay within the voltage drop. */
export function sizeMainCable(input: {
  currentA: number; lengthM: number; voltageV: number; isThreePhase: boolean; powerFactor: number; maxDropPct: number; laying: CableLaying;
}): MainCable {
  const needA = input.currentA * 1.25;
  // The drop is worked out for three phases. On one phase the current goes there and back
  const stretch = input.isThreePhase ? 1 : 2 / Math.sqrt(3);
  const check = ([sizeMm2, aloneA, ohmsPerKm]: [number, number, number], runs: number): MainCable => {
    const drop = calculate3PhaseVoltageDrop({
      voltageLineToLineV: input.voltageV, currentA: input.currentA, lengthM: input.lengthM * stretch,
      resistanceOhmsPerKm: ohmsPerKm / runs, reactanceOhmsPerKm: 0.08 / runs,
      powerFactor: input.powerFactor, maxAllowableVDPct: input.maxDropPct,
    });
    return {
      sizeMm2, runs,
      ratedCurrentA: aloneA * runs * groupingFactor(runs, input.laying),
      resistanceOhmsPerKm: ohmsPerKm / runs,
      voltageDrop: { ...drop, maxLengthM: Math.round((drop.maxLengthM / stretch) * 10) / 10 },
    };
  };

  const MOST_RUNS = 500; // only stops the search when the input makes no sense
  for (let runs = 1; runs <= MOST_RUNS; runs++) {
    for (const cable of COPPER_CABLES) {
      const main = check(cable, runs);
      if (main.ratedCurrentA >= needA && main.voltageDrop.isCompliant) return main;
    }
  }
  return check(COPPER_CABLES[COPPER_CABLES.length - 1], MOST_RUNS);
}
