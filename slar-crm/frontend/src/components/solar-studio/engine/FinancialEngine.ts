// =============================================================================
// Financial Engine — solar project economics (India-first, fully configurable)
//
// Turns an energy-yield estimate into a bankable financial picture:
//   CapEx → subsidy → net CapEx → year-1 bill savings (net metering) → 25-year
//   escalating cashflow → payback (simple + discounted), ROI, IRR, NPV, LCOE,
//   lifetime savings and CO₂ offset.
//
// Defaults target Indian residential/C&I projects (₹, PM Surya Ghar subsidy,
// CEA grid emission factor) but every assumption is an input, so the same engine
// serves any market by overriding the rates.
//
// References: MNRE PM Surya Ghar: Muft Bijli Yojana (2024) subsidy slabs;
// CEA CO₂ Baseline Database for the Indian Power Sector.
// =============================================================================

// ─── Tariff ──────────────────────────────────────────────────────────────────

export interface TariffSlab {
  /** Upper bound of this slab in kWh/month. Use Infinity for the top slab. */
  uptoKwhPerMonth: number;
  ratePerKwh: number;
}

export interface TariffConfig {
  mode: 'flat' | 'slab';
  /** ₹/kWh, used when mode === 'flat'. */
  flatRatePerKwh?: number;
  /** Ascending slabs, used when mode === 'slab'. Top slab must be Infinity. */
  slabs?: TariffSlab[];
  /** Fixed monthly charge (₹/month), unaffected by solar. */
  fixedMonthlyCharge?: number;
}

// ─── Subsidy ─────────────────────────────────────────────────────────────────

export type SubsidyScheme = 'pm-surya-ghar' | 'none' | 'custom';

export interface SubsidyConfig {
  scheme: SubsidyScheme;
  /** ₹, used when scheme === 'custom'. */
  customAmount?: number;
}

/**
 * MNRE PM Surya Ghar (2024) residential rooftop subsidy:
 *   ₹30,000/kW for the first 2 kW, ₹18,000/kW for the 3rd kW,
 *   capped at ₹78,000 for systems ≥ 3 kW.
 */
export function pmSuryaGharSubsidy(systemKwp: number): number {
  const firstTwo = Math.min(systemKwp, 2) * 30000;
  const third = systemKwp > 2 ? Math.min(systemKwp - 2, 1) * 18000 : 0;
  return Math.min(firstTwo + third, 78000);
}

export function resolveSubsidy(systemKwp: number, cfg?: SubsidyConfig): number {
  if (!cfg || cfg.scheme === 'none') return 0;
  if (cfg.scheme === 'custom') return Math.max(0, cfg.customAmount ?? 0);
  return pmSuryaGharSubsidy(systemKwp);
}

// ─── CapEx model ─────────────────────────────────────────────────────────────

export interface CapExComponents {
  /** ₹/Wp installed module cost. */
  modulePerWp?: number;
  /** ₹/Wp inverter cost (per Wp of DC). */
  inverterPerWp?: number;
  /** ₹/Wp mounting structure + BOS (cables, protection, earthing). */
  structureBosPerWp?: number;
  /** ₹/Wp installation labour + overhead + margin. */
  installPerWp?: number;
}

/** Indian residential benchmark (~₹52/Wp all-in, 2024). All overridable. */
const DEFAULT_CAPEX: Required<CapExComponents> = {
  modulePerWp: 22,
  inverterPerWp: 8,
  structureBosPerWp: 12,
  installPerWp: 10,
};

/** Estimate turnkey CapEx (₹) from per-Wp component costs. */
export function estimateCapEx(systemKwp: number, components?: CapExComponents): number {
  const c = { ...DEFAULT_CAPEX, ...components };
  const perWp = c.modulePerWp + c.inverterPerWp + c.structureBosPerWp + c.installPerWp;
  return systemKwp * 1000 * perWp;
}

// ─── Engine I/O ──────────────────────────────────────────────────────────────

export interface FinancialInput {
  systemKwp: number;
  /** Year-1 AC generation (kWh) from the energy model. */
  annualGenerationKwh: number;
  /** Annual site consumption (kWh) — drives the self-consumption / export split. */
  annualConsumptionKwh?: number;

  // Cost — provide capExTotal directly, or capExPerWp, or component breakdown.
  capExTotal?: number;
  capExPerWp?: number;
  capExComponents?: CapExComponents;
  subsidy?: SubsidyConfig;

  // Tariff & escalation
  tariff: TariffConfig;
  /** Retail tariff inflation (%/yr). Default 3. */
  tariffEscalationPct?: number;
  /** ₹/kWh paid for net surplus exported BEYOND annual consumption. Default 2. */
  exportRatePerKwh?: number;

  // Degradation & O&M
  /** Linear module degradation (%/yr). Default 0.5 (matches the energy model). */
  degradationRatePct?: number;
  /** Extra first-year degradation / LID (%). Default 0. */
  firstYearDegradationPct?: number;
  /** O&M cost (₹/kW/yr). Default 500. */
  omCostPerKwYear?: number;
  /** O&M escalation (%/yr). Default 5. */
  omEscalationPct?: number;

  // Finance
  /** Discount rate for NPV / discounted payback / LCOE (%). Default 8. */
  discountRatePct?: number;
  /** Analysis horizon (years). Default 25. */
  projectYears?: number;

  // Environment
  /** Grid emission factor (kg CO₂/kWh). Default 0.71 (India). */
  gridEmissionFactorKgPerKwh?: number;
}

export interface YearlyCashflow {
  year: number;                 // 1-indexed
  generationKwh: number;
  savings: number;              // bill savings + export income (₹)
  omCost: number;               // ₹
  netCashflow: number;          // savings − O&M (₹)
  cumulativeCashflow: number;   // running net incl. −netCapEx at year 0 (₹)
  discountedCashflow: number;   // ₹
  cumulativeDiscounted: number; // ₹
}

export interface FinancialResult {
  capExTotal: number;
  subsidyAmount: number;
  netCapEx: number;
  year1BillWithoutSolar: number;
  year1BillWithSolar: number;
  year1Savings: number;
  simplePaybackYears: number | null;
  discountedPaybackYears: number | null;
  roiPct: number;               // lifetime net profit ÷ net CapEx × 100
  irrPct: number | null;
  npv: number;
  lcoePerKwh: number;
  lifetimeSavings: number;
  lifetimeNetProfit: number;    // lifetime net cashflow − net CapEx
  co2OffsetTonnesLifetime: number;
  cashflows: YearlyCashflow[];
}

// ─── Tariff billing ──────────────────────────────────────────────────────────

/** Annual electricity bill (₹) for a given annual consumption, at a tariff. */
export function annualBill(consumptionKwh: number, tariff: TariffConfig, escalation = 1): number {
  const fixed = (tariff.fixedMonthlyCharge ?? 0) * 12;
  const monthly = Math.max(0, consumptionKwh) / 12;

  let energyCostMonthly: number;
  if (tariff.mode === 'flat') {
    energyCostMonthly = monthly * (tariff.flatRatePerKwh ?? 0);
  } else {
    const slabs = tariff.slabs ?? [];
    let remaining = monthly;
    let prev = 0;
    let cost = 0;
    for (const slab of slabs) {
      const width = slab.uptoKwhPerMonth - prev;
      const used = Math.min(remaining, width);
      if (used <= 0) break;
      cost += used * slab.ratePerKwh;
      remaining -= used;
      prev = slab.uptoKwhPerMonth;
      if (remaining <= 0) break;
    }
    energyCostMonthly = cost;
  }

  // Fixed charges do not escalate with the tariff rate here (kept simple).
  return (energyCostMonthly * escalation) * 12 + fixed;
}

// ─── Finance helpers ─────────────────────────────────────────────────────────

/** Net present value of a cashflow series (index 0 = now). */
export function npv(rate: number, cashflows: number[]): number {
  return cashflows.reduce((acc, cf, t) => acc + cf / Math.pow(1 + rate, t), 0);
}

/**
 * Internal rate of return via bisection. Returns null when no sign change exists
 * in [-0.99, 2] (e.g. the project never pays back).
 */
export function irr(cashflows: number[]): number | null {
  const f = (r: number) => npv(r, cashflows);
  let lo = -0.99;
  let hi = 2.0;
  let flo = f(lo);
  let fhi = f(hi);
  if (flo === 0) return lo;
  if (fhi === 0) return hi;
  if (flo * fhi > 0) return null; // no bracketed root

  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fmid = f(mid);
    if (Math.abs(fmid) < 1e-6 || (hi - lo) < 1e-7) return mid;
    if (flo * fmid < 0) { hi = mid; fhi = fmid; }
    else { lo = mid; flo = fmid; }
  }
  return (lo + hi) / 2;
}

/** Linear-interpolated year at which a cumulative series first turns non-negative. */
function crossingYear(cumulative: number[]): number | null {
  // cumulative[0] is the year-0 value (−netCapEx). Find first index ≥ 0.
  for (let i = 1; i < cumulative.length; i++) {
    if (cumulative[i] >= 0) {
      const prev = cumulative[i - 1];
      const curr = cumulative[i];
      const frac = curr === prev ? 0 : -prev / (curr - prev);
      return (i - 1) + frac; // years from start
    }
  }
  return null;
}

// ─── Main ────────────────────────────────────────────────────────────────────

export function calculateFinancials(input: FinancialInput): FinancialResult {
  const {
    systemKwp,
    annualGenerationKwh,
    annualConsumptionKwh,
    tariff,
    tariffEscalationPct = 3,
    exportRatePerKwh = 2,
    degradationRatePct = 0.5,
    firstYearDegradationPct = 0,
    omCostPerKwYear = 500,
    omEscalationPct = 5,
    discountRatePct = 8,
    projectYears = 25,
    gridEmissionFactorKgPerKwh = 0.71,
  } = input;

  const capExTotal = input.capExTotal
    ?? (input.capExPerWp !== undefined
      ? systemKwp * 1000 * input.capExPerWp
      : estimateCapEx(systemKwp, input.capExComponents));

  const subsidyAmount = resolveSubsidy(systemKwp, input.subsidy);
  const netCapEx = Math.max(0, capExTotal - subsidyAmount);

  // Consumption defaults to generation when unknown (assume self-consumed).
  const consumption = annualConsumptionKwh ?? annualGenerationKwh;

  const d = discountRatePct / 100;
  const cashflows: YearlyCashflow[] = [];
  const irrSeries: number[] = [-netCapEx];

  let cumulative = -netCapEx;
  let cumulativeDiscounted = -netCapEx;
  let lifetimeSavings = 0;
  let lifetimeNet = 0;
  let lifetimeGeneration = 0;
  let pvGeneration = 0;
  let pvOm = 0;

  const year1BillWithoutSolar = annualBill(consumption, tariff, 1);
  let year1BillWithSolar = year1BillWithoutSolar;
  let year1Savings = 0;

  for (let y = 1; y <= projectYears; y++) {
    // Generation with first-year LID then linear degradation.
    const lid = 1 - firstYearDegradationPct / 100;
    const degr = Math.pow(1 - degradationRatePct / 100, y - 1);
    const generation = annualGenerationKwh * lid * degr;

    // Tariff escalation factor for the year.
    const esc = Math.pow(1 + tariffEscalationPct / 100, y - 1);

    // Net-metering savings (annual netting): generation first offsets retail
    // consumption (top slabs down), then any surplus is exported at exportRate.
    const offset = Math.min(generation, consumption);
    const surplus = Math.max(0, generation - consumption);
    const billWithout = annualBill(consumption, tariff, esc);
    const billWith = annualBill(consumption - offset, tariff, esc);
    const exportIncome = surplus * exportRatePerKwh * esc;
    const savings = (billWithout - billWith) + exportIncome;

    const omCost = systemKwp * omCostPerKwYear * Math.pow(1 + omEscalationPct / 100, y - 1);
    const netCashflow = savings - omCost;

    cumulative += netCashflow;
    const discounted = netCashflow / Math.pow(1 + d, y);
    cumulativeDiscounted += discounted;

    cashflows.push({
      year: y,
      generationKwh: Math.round(generation),
      savings: Math.round(savings),
      omCost: Math.round(omCost),
      netCashflow: Math.round(netCashflow),
      cumulativeCashflow: Math.round(cumulative),
      discountedCashflow: Math.round(discounted),
      cumulativeDiscounted: Math.round(cumulativeDiscounted),
    });

    irrSeries.push(netCashflow);
    lifetimeSavings += savings;
    lifetimeNet += netCashflow;
    lifetimeGeneration += generation;
    pvGeneration += generation / Math.pow(1 + d, y);
    pvOm += omCost / Math.pow(1 + d, y);

    if (y === 1) {
      year1BillWithSolar = Math.round(billWith);
      year1Savings = Math.round(savings);
    }
  }

  // Payback from the (undiscounted / discounted) cumulative series. Each series
  // starts at year 0 = −netCapEx, then the running cumulative for each year.
  const simplePaybackYears = crossingYear([-netCapEx, ...cashflows.map(c => c.cumulativeCashflow)]);
  const discountedPaybackYears = crossingYear([-netCapEx, ...cashflows.map(c => c.cumulativeDiscounted)]);

  const npvValue = -netCapEx + cashflows.reduce((s, c) => s + c.discountedCashflow, 0);
  const irrValue = irr(irrSeries);

  // LCOE = (net CapEx + PV of O&M) / PV of generation.
  const lcoePerKwh = pvGeneration > 0 ? (netCapEx + pvOm) / pvGeneration : 0;

  const lifetimeNetProfit = lifetimeNet - netCapEx;
  const roiPct = netCapEx > 0 ? (lifetimeNetProfit / netCapEx) * 100 : 0;
  const co2OffsetTonnesLifetime = (lifetimeGeneration * gridEmissionFactorKgPerKwh) / 1000;

  return {
    capExTotal: Math.round(capExTotal),
    subsidyAmount: Math.round(subsidyAmount),
    netCapEx: Math.round(netCapEx),
    year1BillWithoutSolar: Math.round(year1BillWithoutSolar),
    year1BillWithSolar,
    year1Savings,
    simplePaybackYears: simplePaybackYears !== null ? Math.round(simplePaybackYears * 10) / 10 : null,
    discountedPaybackYears: discountedPaybackYears !== null ? Math.round(discountedPaybackYears * 10) / 10 : null,
    roiPct: Math.round(roiPct),
    irrPct: irrValue !== null ? Math.round(irrValue * 1000) / 10 : null,
    npv: Math.round(npvValue),
    lcoePerKwh: Math.round(lcoePerKwh * 100) / 100,
    lifetimeSavings: Math.round(lifetimeSavings),
    lifetimeNetProfit: Math.round(lifetimeNetProfit),
    co2OffsetTonnesLifetime: Math.round(co2OffsetTonnesLifetime),
    cashflows,
  };
}
