import { describe, expect, it } from 'vitest';
import {
  generateSLDSchema,
  exportCADLayout,
  generateUnifiedBOM,
  generateEngineeringReport,
  UnifiedBOMItem,
} from '../DeliverablesExportEngine';

describe('DeliverablesExportEngine (SLD, CAD Layout, BOM, Report)', () => {
  describe('Automated SLD Generation', () => {
    it('creates a complete hierarchical SLD schema with SVG rendering', () => {
      const sld = generateSLDSchema(10, 2, 100, 1000, 400);

      expect(sld.nodes.length).toBeGreaterThan(10);
      expect(sld.svgMarkup).toContain('<svg');
      expect(sld.svgMarkup).toContain('SOLAR PV SINGLE-LINE DIAGRAM');
      expect(sld.nodes.find(n => n.type === 'grid-pcc')).toBeDefined();
    });
  });

  describe('CAD DXF / GeoJSON Layout Exporter', () => {
    it('exports vector layers to valid GeoJSON and DXF strings', () => {
      const res = exportCADLayout([
        {
          layerName: 'PV-TABLES',
          colorHex: '#238636',
          entityType: 'polygon',
          coordinates: [[[0, 0], [10, 0], [10, 5], [0, 5], [0, 0]]],
        },
      ]);

      expect(res.geoJsonString).toContain('FeatureCollection');
      expect(res.dxfString).toContain('LWPOLYLINE');
      expect(res.dxfString).toContain('PV-TABLES');
      expect(res.layersCount).toBe(1);
    });
  });

  describe('Unified BOM & Engineering Report', () => {
    const bom: UnifiedBOMItem[] = [
      { category: 'Modules', partNumber: 'SOL-550W', description: '550W Bifacial Module', quantity: 2000, unit: 'Pcs', unitPriceEstimateUsd: 110 },
      { category: 'Inverters', partNumber: 'INV-100KW', description: '100kW String Inverter', quantity: 10, unit: 'Pcs', unitPriceEstimateUsd: 4500 },
    ];

    it('generates CSV BOM schedule and full markdown engineering report with LCOE', () => {
      const csv = generateUnifiedBOM(bom);
      expect(csv).toContain('Category,Part Number');
      expect(csv).toContain('SOL-550W');

      const rep = generateEngineeringReport({
        projectName: 'Solar Studio Demo Plant',
        location: 'Phoenix, AZ',
        systemCapacityKwp: 1100,
        inverterCapacityKw: 1000,
        annualYieldKwh: 2000000,
        performanceRatioPct: 82.5,
        bomItems: bom,
      });

      expect(rep.title).toContain('Engineering Report');
      expect(rep.markdownContent).toContain('# Comprehensive Solar Engineering & Feasibility Report');
      expect(rep.totalEstimatedCapitalCostUsd).toBeGreaterThan(200000);
      expect(rep.levelizedCostOfEnergyUsdPerKwh).toBeGreaterThan(0.01);
    });
  });
});
