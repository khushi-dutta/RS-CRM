import { describe, expect, it } from 'vitest';
import { calculateCableRoute, calculateTrenchingAndConduit } from '../CableRoutingEngine';

describe('CableRoutingEngine (Auto-Routing & Trenching)', () => {
  describe('Manhattan Auto-Routing with Exclusion Zones', () => {
    it('diverts orthogonal route around an obstacle and adds vertical/termination allowance', () => {
      const res = calculateCableRoute({
        startPoint: { x: 0, y: 0 },
        endPoint: { x: 100, y: 100 },
        verticalRiserM: 3.5,
        terminationAllowanceM: 3.0,
        routingMethod: 'manhattan',
        exclusionZones: [
          { id: 'bldg-1', name: 'Inverter Building', minX: 40, minY: -10, maxX: 60, maxY: 50 },
        ],
      });

      expect(res.horizontalLengthM).toBe(200); // |100-0| + |100-0|
      expect(res.allowanceLengthM).toBe(6.5); // 3.5 + 3.0
      expect(res.totalLengthM).toBe(206.5);
      expect(res.didDivertAroundExclusion).toBe(true);
      expect(res.waypoints.length).toBeGreaterThan(2);
    });
  });

  describe('Trenching & NEC Chapter 9 Conduit Sizing', () => {
    it('sizes conduit for 4 string cables and calculates sand/excavation volumes', () => {
      const res = calculateTrenchingAndConduit({
        trenchLengthM: 150,
        trenchWidthMm: 300,
        trenchDepthMm: 600,
        conductors: [
          { name: '6mm2 PV String Cable (+)', quantity: 4, outerDiameterMm: 6.5 },
          { name: '6mm2 PV String Cable (-)', quantity: 4, outerDiameterMm: 6.5 },
          { name: '16mm2 Bare Cu Earth Cable', quantity: 1, outerDiameterMm: 5.5 },
        ],
        maxConduitFillPct: 40.0,
      });

      expect(res.minimumConduitDiameterMm).toBeGreaterThan(15);
      expect(res.actualConduitFillPct).toBeLessThanOrEqual(40.0);
      expect(res.isConduitFillCompliant).toBe(true);
      expect(res.excavationVolumeM3).toBeCloseTo(27.0, 1); // 0.3 * 0.6 * 150
      expect(res.sandBeddingVolumeM3).toBeCloseTo(9.0, 1); // 0.3 * 0.2 * 150
      expect(res.bom.length).toBe(4);
    });
  });
});
