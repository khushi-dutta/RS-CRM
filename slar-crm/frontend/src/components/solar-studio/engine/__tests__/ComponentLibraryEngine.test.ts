import { describe, expect, it } from 'vitest';
import { parsePanFile, parseOndFile, exportPanFile, exportOndFile, ComponentLibraryDatabase } from '../ComponentLibraryEngine';

describe('ComponentLibraryEngine (.pan/.ond Parser & Storage)', () => {
  describe('PVsyst .PAN & .OND File Parsing', () => {
    it('parses PVsyst .pan module parameters accurately', () => {
      const panText = `
        Manufacturer = CanadianSolar
        Model = CS7N-660MS
        Technology = Bifacial Mono
        NCells = 132
        Pmax = 660
        Voc = 45.8
        Isc = 18.4
        Vmp = 38.5
        Imp = 17.14
        mu_Pmax = -0.34
      `;

      const mod = parsePanFile(panText);
      expect(mod.manufacturer).toBe('CanadianSolar');
      expect(mod.model).toBe('CS7N-660MS');
      expect(mod.technology).toBe('bifacial-mono');
      expect(mod.pmpStcW).toBe(660);
      expect(mod.cellsCount).toBe(132);
    });

    it('parses PVsyst .ond inverter parameters accurately', () => {
      const ondText = `
        Manufacturer = SMA
        Model = Sunny Highpower PEAK3 150kW
        PnomAC = 150000
        PmaxDC = 225000
        VdcMax = 1500
        VmppMin = 585
        VmppMax = 1000
        NMppt = 1
        EffMax = 99.1
      `;

      const inv = parseOndFile(ondText);
      expect(inv.manufacturer).toBe('SMA');
      expect(inv.model).toContain('PEAK3');
      expect(inv.nominalAcPowerKw).toBe(150);
      expect(inv.maxDcVoltageV).toBe(1500);
      expect(inv.nominalEfficiencyPct).toBe(99.1);
    });

    it('generates standard .pan and .ond file outputs successfully (round-trip)', () => {
      const modText = `
        Model = CS7N-660MS
        Manufacturer = CanadianSolar
        Technology = Bifacial Mono
        Pmax = 660
        Voc = 45.8
      `;
      const mod = parsePanFile(modText);
      const panFileText = exportPanFile(mod);
      expect(panFileText).toContain('Model=CS7N-660MS');
      expect(panFileText).toContain('Manufacturer=CanadianSolar');
      expect(panFileText).toContain('Pmax=660.0');

      const invText = `
        Model = Sunny Highpower PEAK3
        Manufacturer = SMA
        PnomAC = 150000
        VdcMax = 1500
      `;
      const inv = parseOndFile(invText);
      const ondFileText = exportOndFile(inv);
      expect(ondFileText).toContain('Model=Sunny Highpower PEAK3');
      expect(ondFileText).toContain('Manufacturer=SMA');
      expect(ondFileText).toContain('PnomAC=150.0');
    });
  });

  describe('Component Library Database Storage', () => {
    it('stores, queries, and serializes custom components to JSON', () => {
      const db = new ComponentLibraryDatabase();
      const mod = parsePanFile('Model=Test-Panel; Pmax=500;');
      const inv = parseOndFile('Model=Test-Inverter; PnomAC=100;');

      db.saveModule(mod);
      db.saveInverter(inv);

      expect(db.listModules('test').length).toBe(1);
      expect(db.listInverters('test').length).toBe(1);

      const json = db.exportToJson();
      const db2 = new ComponentLibraryDatabase();
      const counts = db2.importFromJson(json);

      expect(counts.modulesCount).toBe(1);
      expect(counts.invertersCount).toBe(1);
      expect(db2.listModules()[0].pmpStcW).toBe(500);
    });
  });
});
