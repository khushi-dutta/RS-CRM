process.env.JWT_SECRET = 'test-jwt-secret-quoted-inverters';
process.env.DISABLE_REDIS = 'true';
jest.mock('../lib/clients', () => ({ prisma: {} }));

import { invertersNeeded, joinInverterModel, splitInverterModel } from '@slar-crm/shared';
import { buildInvoice } from '../services/deal.service';

describe('several inverters in one proposal', () => {
  it('counts what a system needs', () => {
    expect(invertersNeeded(25.92, 10)).toBe(3);
    expect(invertersNeeded(12.5, 10)).toBe(1);
    expect(invertersNeeded(3, 5)).toBe(1);
  });

  it('reads back what it wrote, and leaves other names alone', () => {
    expect(splitInverterModel(joinInverterModel('M10A 3PH10K', 3))).toEqual({ model: 'M10A 3PH10K', count: 3 });
    expect(splitInverterModel(joinInverterModel('M10A 3PH10K', 1))).toEqual({ model: 'M10A 3PH10K', count: 1 });
    expect(splitInverterModel('GW5048 x2')).toEqual({ model: 'GW5048 x2', count: 1 });
    expect(splitInverterModel(null)).toEqual({ model: '', count: 1 });
  });

  it('puts the number of inverters on the invoice and still adds up to the net price', () => {
    const { lineItems } = buildInvoice({
      totalCost: 1600000, netCost: 1516000, systemSizeKw: 25.92, panelBrand: 'A', panelModel: 'B', panelWattage: 540, panelCount: 48,
      inverterBrand: 'Delta', inverterModel: 'M10A 3PH10K × 3', inverterCapacity: 30,
    });
    const inverter = lineItems.find((line) => line.description.includes('Inverter'))!;
    expect(inverter).toMatchObject({ description: 'Delta M10A 3PH10K 10kW On-Grid Inverter', qty: 3 });
    expect(Math.abs(inverter.rate * 3 - inverter.amount)).toBeLessThan(1);
    expect(lineItems.reduce((sum, line) => sum + line.total, 0)).toBe(1516000);
  });
});
