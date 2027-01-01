// =============================================================================
// Productization & UI Integration Engine (DRC, Undo/Redo, Presets)
//
// 1. Design Rules Check (DRC) Inspector:
//    Evaluates complete plant designs against NEC/IEC electrical standards,
//    inverter MPPT voltage windows, DC/AC sizing ratios, voltage drop limits,
//    and arc flash safety boundaries. Output categorized as Error, Warning, or Info.
//
// 2. Undo/Redo State Manager:
//    Generic immutable history stack with configurable memory depth for seamless
//    UI state restoration.
//
// 3. Project Templates & Presets:
//    Preloaded turn-key templates for Commercial Rooftop, Utility Ground-Mount,
//    and Industrial Solar + BESS microgrids.
// =============================================================================

export type DRCSeverity = 'error' | 'warning' | 'info';

export interface DRCItem {
  id: string;
  category: string;
  severity: DRCSeverity;
  message: string;
  recommendation?: string;
}

export interface DRCInput {
  systemVoltageDC: number;
  inverterMaxInputVoltageV: number;
  inverterMpptMinV: number;
  inverterMpptMaxV: number;
  stringVocMaxV: number;
  stringVmpMinV: number;
  stringVmpMaxV: number;
  dcAcRatio: number;
  maxVoltageDropPct: number;
  maxTouchVoltageV?: number;
  maxArcFlashIncidentEnergyCal?: number;
  moduleCantileverOverhangRatio?: number;
  inverterNominalAcV?: number;
  transformerNominalLvV?: number;
  breakerCableShortCircuitWithstandKA?: number;
  prospectiveGridFaultLevelKA?: number;
}

export interface DRCReport {
  isValid: boolean; // true if no errors
  errorsCount: number;
  warningsCount: number;
  infoCount: number;
  items: DRCItem[];
}

/**
 * Runs automated Design Rules Check (DRC) on solar plant configurations.
 */
export function runDesignRulesCheck(input: DRCInput): DRCReport {
  const items: DRCItem[] = [];

  // 1. Max DC Voltage Check
  if (input.stringVocMaxV > input.inverterMaxInputVoltageV) {
    items.push({
      id: 'drc-volt-max',
      category: 'Inverter Voltage Compatibility',
      severity: 'error',
      message: `Max string Voc at lowest temperature (${Math.round(input.stringVocMaxV)} V) exceeds inverter maximum input voltage limit (${input.inverterMaxInputVoltageV} V).`,
      recommendation: 'Reduce the number of modules in series per string.',
    });
  } else if (input.stringVocMaxV > input.systemVoltageDC) {
    items.push({
      id: 'drc-sys-volt',
      category: 'System Voltage Limit',
      severity: 'error',
      message: `Max string Voc (${Math.round(input.stringVocMaxV)} V) exceeds DC system voltage rating (${input.systemVoltageDC} V).`,
      recommendation: 'Upgrade cable and fuse ratings to 1500V DC or reduce string length.',
    });
  }

  // 2. MPPT Operating Window Check
  if (input.stringVmpMinV < input.inverterMpptMinV) {
    items.push({
      id: 'drc-mppt-min',
      category: 'Inverter MPPT Window',
      severity: 'warning',
      message: `Min string Vmp at highest operating temperature (${Math.round(input.stringVmpMinV)} V) drops below inverter MPPT minimum voltage (${input.inverterMpptMinV} V).`,
      recommendation: 'Inverter may clip or drop out during hot summer afternoons. Add 1-2 modules in series.',
    });
  }
  if (input.stringVmpMaxV > input.inverterMpptMaxV) {
    items.push({
      id: 'drc-mppt-max',
      category: 'Inverter MPPT Window',
      severity: 'warning',
      message: `Max string Vmp (${Math.round(input.stringVmpMaxV)} V) exceeds inverter MPPT upper voltage limit (${input.inverterMpptMaxV} V).`,
      recommendation: 'Inverter will limit operating voltage, reducing energy harvest during cold sunny mornings.',
    });
  }

  // 3. DC/AC Sizing Ratio Check
  if (input.dcAcRatio > 1.60) {
    items.push({
      id: 'drc-dcac-high',
      category: 'Inverter Sizing Ratio',
      severity: 'warning',
      message: `DC/AC ratio (${input.dcAcRatio.toFixed(2)}) exceeds recommended maximum (1.60).`,
      recommendation: 'High clipping losses will occur. Verify inverter warranty thermal limits or increase AC capacity.',
    });
  } else if (input.dcAcRatio < 1.05) {
    items.push({
      id: 'drc-dcac-low',
      category: 'Inverter Sizing Ratio',
      severity: 'info',
      message: `DC/AC ratio (${input.dcAcRatio.toFixed(2)}) is relatively low.`,
      recommendation: 'Inverter is underutilized. Consider adding DC capacity to optimize AC infrastructure utilization.',
    });
  }

  // 4. Voltage Drop Compliance
  if (input.maxVoltageDropPct > 3.0) {
    items.push({
      id: 'drc-vd-high',
      category: 'Cable Sizing & Losses',
      severity: 'error',
      message: `Maximum feeder voltage drop (${input.maxVoltageDropPct.toFixed(2)}%) exceeds statutory 3.0% limit.`,
      recommendation: 'Increase conductor cross-sectional area (mm²) or shorten run length.',
    });
  } else if (input.maxVoltageDropPct > 2.0) {
    items.push({
      id: 'drc-vd-warn',
      category: 'Cable Sizing & Losses',
      severity: 'warning',
      message: `Feeder voltage drop (${input.maxVoltageDropPct.toFixed(2)}%) exceeds recommended 2.0% efficiency threshold.`,
    });
  }

  // 5. Electrical Safety Checks
  if (input.maxTouchVoltageV !== undefined && input.maxTouchVoltageV > 50.0) {
    items.push({
      id: 'drc-touch-volt',
      category: 'Earth Fault & Shock Hazard',
      severity: 'error',
      message: `Prospective touch voltage (${Math.round(input.maxTouchVoltageV)} V) exceeds 50 V AC safety limit.`,
      recommendation: 'Increase Protective Earth (PE) conductor sizing to reduce loop impedance Zs.',
    });
  }
  if (input.maxArcFlashIncidentEnergyCal !== undefined && input.maxArcFlashIncidentEnergyCal > 40.0) {
    items.push({
      id: 'drc-arc-flash',
      category: 'Arc-Flash Safety',
      severity: 'error',
      message: `Arc-flash incident energy (${input.maxArcFlashIncidentEnergyCal.toFixed(1)} cal/cm²) exceeds 40 cal/cm² dangerous limit.`,
      recommendation: 'No safe PPE exists. Install arc-quenching relays or reduce breaker instantaneous clearing time.',
    });
  }

  // 6. Cross-Discipline Spacing Check
  if (input.moduleCantileverOverhangRatio !== undefined && (input.moduleCantileverOverhangRatio < 0.20 || input.moduleCantileverOverhangRatio > 1.50)) {
    items.push({
      id: 'drc-struct-cantilever',
      category: 'Structural Interface Spacing',
      severity: 'warning',
      message: `Module cantilever overhang ratio (${Math.round(input.moduleCantileverOverhangRatio * 100)}%) is outside safe limits (20% to 150% of rails support span).`,
      recommendation: 'Adjust mounting table rails spacing or adjust layout to reduce module cantilever overhang.',
    });
  }

  // 7. Equipment Voltage Compatibility Check
  if (input.inverterNominalAcV !== undefined && input.transformerNominalLvV !== undefined && input.inverterNominalAcV !== input.transformerNominalLvV) {
    items.push({
      id: 'drc-volt-mismatch',
      category: 'Electrical Equipment Compatibility',
      severity: 'error',
      message: `Inverter nominal AC output voltage (${input.inverterNominalAcV} V) does not match transformer low-voltage winding rating (${input.transformerNominalLvV} V).`,
      recommendation: 'Select matching voltage parameters for the inverter AC output and transformer LV side.',
    });
  }

  // 8. Cable Short-Circuit Safety Check
  if (input.breakerCableShortCircuitWithstandKA !== undefined && input.prospectiveGridFaultLevelKA !== undefined && input.breakerCableShortCircuitWithstandKA < input.prospectiveGridFaultLevelKA) {
    items.push({
      id: 'drc-cable-short-circuit',
      category: 'Electrical Safety & Protection',
      severity: 'error',
      message: `Selected AC feeder cable short-circuit withstand capacity (${input.breakerCableShortCircuitWithstandKA.toFixed(1)} kA for 1s) is less than the prospective grid fault current (${input.prospectiveGridFaultLevelKA.toFixed(1)} kA).`,
      recommendation: 'Increase cable cross-sectional area or select copper conductor to enhance short-circuit rating.',
    });
  }

  if (items.length === 0) {
    items.push({
      id: 'drc-pass',
      category: 'Compliance Summary',
      severity: 'info',
      message: 'All electrical, thermal, and mechanical design rules passed successfully.',
    });
  }

  const errors = items.filter(i => i.severity === 'error').length;
  const warnings = items.filter(i => i.severity === 'warning').length;
  const infos = items.filter(i => i.severity === 'info').length;

  return {
    isValid: errors === 0,
    errorsCount: errors,
    warningsCount: warnings,
    infoCount: infos,
    items,
  };
}

/**
 * Generic Undo/Redo State History Manager for UI integration.
 */
export class UndoRedoHistory<T> {
  private past: T[] = [];
  private present: T;
  private future: T[] = [];
  private maxDepth: number;

  constructor(initialState: T, maxDepth: number = 50) {
    this.present = JSON.parse(JSON.stringify(initialState));
    this.maxDepth = maxDepth;
  }

  get state(): T {
    return this.present;
  }

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  pushState(newState: T): void {
    this.past.push(JSON.parse(JSON.stringify(this.present)));
    if (this.past.length > this.maxDepth) {
      this.past.shift();
    }
    this.present = JSON.parse(JSON.stringify(newState));
    this.future = []; // clear redo stack on new action
  }

  undo(): T | undefined {
    if (!this.canUndo) return undefined;
    const previous = this.past.pop()!;
    this.future.unshift(JSON.parse(JSON.stringify(this.present)));
    this.present = previous;
    return this.present;
  }

  redo(): T | undefined {
    if (!this.canRedo) return undefined;
    const next = this.future.shift()!;
    this.past.push(JSON.parse(JSON.stringify(this.present)));
    this.present = next;
    return this.present;
  }

  clear(resetState: T): void {
    this.past = [];
    this.future = [];
    this.present = JSON.parse(JSON.stringify(resetState));
  }
}

export interface ProjectPreset {
  id: string;
  name: string;
  description: string;
  capacityKwp: number;
  inverterKw: number;
  systemVoltageDC: number;
  mountingType: 'rooftop-flush' | 'ground-tracker' | 'ground-fixed' | 'carport';
  bessKwh?: number;
}

/**
 * Predefined industry-standard project templates.
 */
export const PROJECT_PRESETS: ProjectPreset[] = [
  {
    id: 'preset-comm-rooftop-100k',
    name: 'Commercial Rooftop 100 kWp',
    description: 'Ballasted flush-mount rooftop system with 100 kW string inverter and 400V AC grid tie.',
    capacityKwp: 110,
    inverterKw: 100,
    systemVoltageDC: 1000,
    mountingType: 'rooftop-flush',
  },
  {
    id: 'preset-util-ground-5mw',
    name: 'Utility-Scale SAT Tracker 5 MWp',
    description: 'Single-axis horizontal trackers with 1500V DC central string inverters and 33 kV step-up transformers.',
    capacityKwp: 6250,
    inverterKw: 5000,
    systemVoltageDC: 1500,
    mountingType: 'ground-tracker',
  },
  {
    id: 'preset-ind-storage-500k',
    name: 'Industrial Solar + Storage Microgrid',
    description: '500 kWp carport/rooftop solar coupled to 1 MWh LFP battery storage block for demand charge shaving.',
    capacityKwp: 550,
    inverterKw: 500,
    systemVoltageDC: 1000,
    mountingType: 'carport',
    bessKwh: 1000,
  },
];
