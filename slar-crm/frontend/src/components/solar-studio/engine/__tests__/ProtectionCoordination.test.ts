import { describe, expect, it } from 'vitest';
import { checkSelectivity, generateTCCCurve, ProtectionDeviceSpec } from '../ProtectionCoordination';

describe('ProtectionCoordination Engine', () => {
  const downDevice: ProtectionDeviceSpec = {
    id: 'fuse-1',
    name: 'String Combiner Fuse',
    type: 'fuse-gpv',
    nominalCurrentA: 20,
    breakingCapacityKa: 30,
  };

  const upDevice: ProtectionDeviceSpec = {
    id: 'mccb-1',
    name: 'Inverter Main MCCB',
    type: 'mccb-thermal-mag',
    nominalCurrentA: 100,
    thermalPickupIr: 1.0,
    magneticPickupIm: 15.0,
    breakingCapacityKa: 36,
  };

  it('generates TCC points for solar fuse and MCCB', () => {
    const downCurve = generateTCCCurve(downDevice);
    const upCurve = generateTCCCurve(upDevice);

    expect(downCurve.length).toBeGreaterThan(0);
    expect(upCurve.length).toBeGreaterThan(0);
    // At high fault current (e.g. 5x In = 100A for fuse), fuse clears much faster than breaker at 500A
    expect(downCurve[4].maxTimeSec).toBeLessThan(upCurve[4].minTimeSec);
  });

  it('confirms selectivity between string fuse and main MCCB', () => {
    const res = checkSelectivity({
      downstreamDevice: downDevice,
      upstreamDevice: upDevice,
      maxFaultCurrentA: 1000,
      requiredTimeMarginSec: 0.05,
    });

    expect(res.isSelective).toBe(true);
    expect(res.selectivityLimitCurrentA).toBeGreaterThanOrEqual(1000);
  });

  it('detects loss of selectivity when devices are too close in rating', () => {
    const closeUp: ProtectionDeviceSpec = {
      id: 'mccb-close',
      name: 'Close Breaker',
      type: 'mccb-thermal-mag',
      nominalCurrentA: 25,
      thermalPickupIr: 1.0,
      magneticPickupIm: 5.0,
      breakingCapacityKa: 25,
    };

    const res = checkSelectivity({
      downstreamDevice: downDevice,
      upstreamDevice: closeUp,
      maxFaultCurrentA: 500,
    });

    expect(res.isSelective).toBe(false);
    expect(res.coordinationStatus).toContain('Partial selectivity');
  });
});
