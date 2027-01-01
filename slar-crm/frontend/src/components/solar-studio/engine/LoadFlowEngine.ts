// =============================================================================
// Radial AC/DC Load-Flow Analysis Engine (Backward-Forward Sweep)
//
// Solves bus voltages, branch currents, and line losses (I²R and I²X) across
// radial PV collector grids and distribution networks. Uses the robust ladder
// iterative Backward-Forward Sweep method tailored for high-R/X LV/MV feeders.
//
// Identifies undervoltage/overvoltage violations (e.g. ANSI C84.1 Range A:
// 0.95 to 1.05 pu) and quantifies active and reactive transmission losses.
// =============================================================================

export type BusType = 'slack' | 'pq' | 'inverter-source';

export interface LoadFlowBus {
  id: string;
  name: string;
  type: BusType;
  /** Nominal line-to-line voltage (V, e.g. 400V or 33000V) */
  nominalVoltageV: number;
  /** Net injected active power P (kW, positive for generator/inverter, negative for load) */
  activePowerKw?: number;
  /** Net injected reactive power Q (kVAR, positive for capacitor/export, negative for load/import) */
  reactivePowerKvar?: number;
}

export interface LoadFlowBranch {
  id: string;
  fromBusId: string;
  toBusId: string;
  /** Branch resistance R (ohms) */
  resistanceOhms: number;
  /** Branch reactance X (ohms) */
  reactanceOhms?: number;
  /** Maximum continuous current rating Iz (A) */
  ratedCurrentA?: number;
}

export interface LoadFlowInput {
  buses: LoadFlowBus[];
  branches: LoadFlowBranch[];
  /** Slack bus ID (reference bus fixed at 1.0 pu voltage) */
  slackBusId: string;
  /** Maximum allowable iterations (default 50) */
  maxIterations?: number;
  /** Convergence tolerance in per-unit voltage (default 1e-5 pu) */
  tolerancePu?: number;
}

export interface BusResult {
  busId: string;
  voltagePu: number;
  voltageV: number;
  angleDeg: number;
  status: 'normal' | 'undervoltage' | 'overvoltage';
}

export interface BranchResult {
  branchId: string;
  currentA: number;
  loadingPct: number;
  activeLossKw: number;
  reactiveLossKvar: number;
  voltageDropPu: number;
}

export interface LoadFlowResult {
  isConverged: boolean;
  iterations: number;
  maxVoltageErrorPu: number;
  totalActiveLossKw: number;
  totalReactiveLossKvar: number;
  minBusVoltagePu: number;
  maxBusVoltagePu: number;
  busResults: BusResult[];
  branchResults: BranchResult[];
  systemStatus: string;
}

/**
 * Solves radial network load flow using iterative Backward-Forward Sweep.
 */
export function calculateRadialLoadFlow(input: LoadFlowInput): LoadFlowResult {
  const maxIter = input.maxIterations ?? 50;
  const tol = input.tolerancePu ?? 1e-5;

  const busMap = new Map<string, LoadFlowBus>();
  for (const b of input.buses) busMap.set(b.id, b);

  // Initialize bus voltages: Real = 1.0 pu, Imag = 0.0 pu
  const vReal = new Map<string, number>();
  const vImag = new Map<string, number>();
  for (const b of input.buses) {
    vReal.set(b.id, 1.0);
    vImag.set(b.id, 0.0);
  }

  // Build tree hierarchy: assume directed from slack bus outwards
  const childrenMap = new Map<string, LoadFlowBranch[]>();
  for (const b of input.buses) childrenMap.set(b.id, []);
  for (const br of input.branches) {
    const list = childrenMap.get(br.fromBusId) || [];
    list.push(br);
    childrenMap.set(br.fromBusId, list);
  }

  // Topological ordering from leaves to root
  const order: string[] = [];
  const visited = new Set<string>();
  function dfs(busId: string) {
    visited.add(busId);
    const children = childrenMap.get(busId) || [];
    for (const br of children) {
      if (!visited.has(br.toBusId)) dfs(br.toBusId);
    }
    order.push(busId);
  }
  if (input.slackBusId && busMap.has(input.slackBusId)) {
    dfs(input.slackBusId);
  } else if (input.buses.length > 0) {
    dfs(input.buses[0].id);
  }

  let iter = 0;
  let maxErr = 1.0;
  let converged = false;

  const branchCurrReal = new Map<string, number>();
  const branchCurrImag = new Map<string, number>();

  while (iter < maxIter && maxErr > tol) {
    iter++;
    maxErr = 0;

    // Backward Sweep: calculate currents from leaf buses to root
    for (const busId of order) {
      const bus = busMap.get(busId);
      if (!bus || bus.type === 'slack') continue;

      const vr = vReal.get(busId) || 1.0;
      const vi = vImag.get(busId) || 0.0;
      const vMag2 = Math.max(0.1, vr * vr + vi * vi);
      const vnom = Math.max(100, bus.nominalVoltageV);
      // Amps per kVA at 1.0 pu voltage: I (A) = 1000 / (√3 * Vll)
      const baseI = 1000 / (Math.sqrt(3) * vnom);

      // We define net load draw P_draw = -P_injected (positive for load draw, negative for inverter injection)
      const P_draw = -(bus.activePowerKw ?? 0);
      const Q_draw = -(bus.reactivePowerKvar ?? 0);

      // Complex current drawn by bus: I_draw = (S_draw / V_pu)* in Amps
      let iDrawR = ((P_draw * vr + Q_draw * vi) / vMag2) * baseI;
      let iDrawI = ((P_draw * vi - Q_draw * vr) / vMag2) * baseI;

      // Add child branch currents
      const children = childrenMap.get(busId) || [];
      for (const br of children) {
        iDrawR += branchCurrReal.get(br.id) || 0;
        iDrawI += branchCurrImag.get(br.id) || 0;
      }

      // Find parent branch feeding this bus
      const parentBr = input.branches.find(b => b.toBusId === busId);
      if (parentBr) {
        branchCurrReal.set(parentBr.id, iDrawR);
        branchCurrImag.set(parentBr.id, iDrawI);
      }
    }

    // Forward Sweep: update bus voltages from slack bus to leaves
    const revOrder = [...order].reverse();
    for (const busId of revOrder) {
      if (busId === input.slackBusId) continue;
      const parentBr = input.branches.find(b => b.toBusId === busId);
      if (!parentBr) continue;

      const parentVr = vReal.get(parentBr.fromBusId) || 1.0;
      const parentVi = vImag.get(parentBr.fromBusId) || 0.0;
      const bus = busMap.get(busId)!;
      const vnom = Math.max(100, bus.nominalVoltageV);
      const vLnNom = vnom / Math.sqrt(3); // Line-to-Neutral nominal voltage in Volts

      const ir = branchCurrReal.get(parentBr.id) || 0;
      const ii = branchCurrImag.get(parentBr.id) || 0;
      const r = parentBr.resistanceOhms;
      const x = parentBr.reactanceOhms ?? 0;

      // ΔV_LN = I * Z = (ir + j ii) * (r + j x) in Volts
      const dVr_volts = ir * r - ii * x;
      const dVi_volts = ir * x + ii * r;

      // Convert voltage drop to per-unit: ΔV_pu = ΔV_LN / V_LN,nom
      const dVr_pu = dVr_volts / vLnNom;
      const dVi_pu = dVi_volts / vLnNom;

      const newVr = parentVr - dVr_pu;
      const newVi = parentVi - dVi_pu;

      const oldVr = vReal.get(busId) || 1.0;
      const oldVi = vImag.get(busId) || 0.0;
      const err = Math.sqrt((newVr - oldVr) * (newVr - oldVr) + (newVi - oldVi) * (newVi - oldVi));
      if (err > maxErr) maxErr = err;

      vReal.set(busId, newVr);
      vImag.set(busId, newVi);
    }

    if (maxErr <= tol) {
      converged = true;
      break;
    }
  }

  // Compile bus and branch results
  let totalLossP = 0;
  let totalLossQ = 0;
  let minV = 999;
  let maxV = -999;
  const busResults: BusResult[] = [];
  const branchResults: BranchResult[] = [];

  for (const b of input.buses) {
    const vr = vReal.get(b.id) || 1.0;
    const vi = vImag.get(b.id) || 0.0;
    const pu = Math.sqrt(vr * vr + vi * vi);
    const angle = Math.atan2(vi, vr) * (180 / Math.PI);
    const volts = pu * b.nominalVoltageV;

    if (pu < minV) minV = pu;
    if (pu > maxV) maxV = pu;

    let status: 'normal' | 'undervoltage' | 'overvoltage' = 'normal';
    if (pu < 0.95) status = 'undervoltage';
    if (pu > 1.05) status = 'overvoltage';

    busResults.push({
      busId: b.id,
      voltagePu: Math.round(pu * 10000) / 10000,
      voltageV: Math.round(volts * 10) / 10,
      angleDeg: Math.round(angle * 100) / 100,
      status,
    });
  }

  for (const br of input.branches) {
    const ir = branchCurrReal.get(br.id) || 0;
    const ii = branchCurrImag.get(br.id) || 0;
    const curr = Math.sqrt(ir * ir + ii * ii);
    const r = br.resistanceOhms;
    const x = br.reactanceOhms ?? 0;

    // I^2 R loss in kW (for 3 phases: 3 * I^2 * R / 1000)
    const lossP = (3 * curr * curr * r) / 1000;
    const lossQ = (3 * curr * curr * x) / 1000;
    totalLossP += lossP;
    totalLossQ += lossQ;

    const rated = br.ratedCurrentA ?? 500;
    const loadPct = rated > 0 ? (curr / rated) * 100 : 0;

    const fromBus = busResults.find(b => b.busId === br.fromBusId);
    const toBus = busResults.find(b => b.busId === br.toBusId);
    const vdPu = (fromBus && toBus) ? Math.abs(fromBus.voltagePu - toBus.voltagePu) : 0;

    branchResults.push({
      branchId: br.id,
      currentA: Math.round(curr * 10) / 10,
      loadingPct: Math.round(loadPct * 10) / 10,
      activeLossKw: Math.round(lossP * 100) / 100,
      reactiveLossKvar: Math.round(lossQ * 100) / 100,
      voltageDropPu: Math.round(vdPu * 10000) / 10000,
    });
  }

  let sysStatus = `Load flow converged in ${iter} iterations (max error ${maxErr.toExponential(2)} pu). All bus voltages within ANSI C84.1 limits (0.95-1.05 pu).`;
  if (!converged) {
    sysStatus = `WARNING: Load flow did not converge within ${maxIter} iterations (residual error ${maxErr.toExponential(2)} pu). Check network topology or impedance values.`;
  } else if (minV < 0.95 || maxV > 1.05) {
    sysStatus = `CONVERGED WITH VIOLATIONS: Bus voltage range is ${Math.round(minV * 1000) / 1000} pu to ${Math.round(maxV * 1000) / 1000} pu. Check feeder cable sizing.`;
  }

  return {
    isConverged: converged,
    iterations: iter,
    maxVoltageErrorPu: maxErr,
    totalActiveLossKw: Math.round(totalLossP * 100) / 100,
    totalReactiveLossKvar: Math.round(totalLossQ * 100) / 100,
    minBusVoltagePu: Math.round(minV * 10000) / 10000,
    maxBusVoltagePu: Math.round(maxV * 10000) / 10000,
    busResults,
    branchResults,
    systemStatus: sysStatus,
  };
}
