import { describe, expect, it } from 'vitest';
import { calculateRadialLoadFlow, LoadFlowBranch, LoadFlowBus } from '../LoadFlowEngine';

describe('LoadFlowEngine (Radial Backward-Forward Sweep)', () => {
  it('solves 3-bus radial feeder with voltage drop and active line losses', () => {
    const buses: LoadFlowBus[] = [
      { id: 'grid', name: 'Grid PCC', type: 'slack', nominalVoltageV: 400 },
      { id: 'bus-1', name: 'Main Distribution Board', type: 'pq', nominalVoltageV: 400, activePowerKw: -50, reactivePowerKvar: -15 },
      { id: 'inv-1', name: 'PV Inverter Bus', type: 'inverter-source', nominalVoltageV: 400, activePowerKw: 100, reactivePowerKvar: 0 },
    ];

    const branches: LoadFlowBranch[] = [
      { id: 'br-1', fromBusId: 'grid', toBusId: 'bus-1', resistanceOhms: 0.010, reactanceOhms: 0.005, ratedCurrentA: 300 },
      { id: 'br-2', fromBusId: 'bus-1', toBusId: 'inv-1', resistanceOhms: 0.015, reactanceOhms: 0.008, ratedCurrentA: 200 },
    ];

    const res = calculateRadialLoadFlow({
      buses,
      branches,
      slackBusId: 'grid',
    });

    expect(res.isConverged).toBe(true);
    expect(res.iterations).toBeLessThan(20);
    expect(res.totalActiveLossKw).toBeGreaterThan(0);
    expect(res.minBusVoltagePu).toBeGreaterThan(0.95);
    expect(res.maxBusVoltagePu).toBeLessThan(1.05);
    expect(res.busResults).toHaveLength(3);
    expect(res.branchResults).toHaveLength(2);
  });
});
