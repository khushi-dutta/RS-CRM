/** How much panel power an inverter may take, compared with its own rating. The 3D studio uses the same limit. */
export const MAX_DC_PER_AC = 1.25;

export const invertersNeeded = (systemKw: number, capacityKw: number): number =>
  capacityKw > 0 ? Math.max(1, Math.ceil(systemKw / (capacityKw * MAX_DC_PER_AC) - 1e-6)) : 1;

/**
 * A proposal has one field for the inverter model and one for the total capacity, so several
 * inverters are written as "Model × 3".
 */
export const joinInverterModel = (model: string, count: number): string => (count > 1 ? `${model} × ${count}` : model);

export function splitInverterModel(text?: string | null): { model: string; count: number } {
  const match = /^(.*\S) × (\d+)$/.exec(text ?? '');
  return match ? { model: match[1], count: Math.max(1, Number(match[2])) } : { model: text ?? '', count: 1 };
}
