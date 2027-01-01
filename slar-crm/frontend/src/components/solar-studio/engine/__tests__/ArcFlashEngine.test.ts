import { describe, expect, it } from 'vitest';
import { calculateArcFlashHazard } from '../ArcFlashEngine';

describe('ArcFlashEngine (IEEE 1584 & NFPA 70E)', () => {
  it('calculates incident energy and assigns Category 1 PPE for standard LV board', () => {
    const res = calculateArcFlashHazard({
      equipmentId: 'AC-MAIN-1',
      systemVoltageV: 400,
      boltedFaultCurrentKa: 20,
      clearingTimeSec: 0.08,
      workingDistanceMm: 455,
    });

    expect(res.arcingFaultCurrentKa).toBeLessThan(20);
    expect(res.arcingFaultCurrentKa).toBeGreaterThan(5);
    expect(res.incidentEnergyCalPerCm2).toBeGreaterThan(0.5);
    expect(res.incidentEnergyCalPerCm2).toBeLessThan(4.0);
    expect(res.ppeCategory).toBe('Category 1');
    expect(res.isDangerousAbove40Cal).toBe(false);
  });

  it('assigns DANGEROUS status and warning label for high fault level with slow clearing', () => {
    const res = calculateArcFlashHazard({
      equipmentId: 'MV-SWB-1',
      systemVoltageV: 800,
      boltedFaultCurrentKa: 65,
      clearingTimeSec: 1.5, // slow clearing
      workingDistanceMm: 455,
    });

    expect(res.incidentEnergyCalPerCm2).toBeGreaterThan(40.0);
    expect(res.ppeCategory).toContain('DANGEROUS');
    expect(res.isDangerousAbove40Cal).toBe(true);
    expect(res.warningLabelText).toContain('DO NOT OPEN ENCLOSURE');
  });
});
