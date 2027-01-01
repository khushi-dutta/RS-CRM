import { describe, expect, it } from 'vitest';
import {
  runDesignRulesCheck,
  UndoRedoHistory,
  PROJECT_PRESETS,
} from '../ProductizationEngine';

describe('ProductizationEngine (DRC, Undo/Redo, Presets)', () => {
  describe('Design Rules Check (DRC) Inspector', () => {
    it('flags voltage and sizing errors when inverter maximum input is exceeded', () => {
      const rep = runDesignRulesCheck({
        systemVoltageDC: 1000,
        inverterMaxInputVoltageV: 1000,
        inverterMpptMinV: 200,
        inverterMpptMaxV: 850,
        stringVocMaxV: 1150, // exceeds 1000V!
        stringVmpMinV: 350,
        stringVmpMaxV: 750,
        dcAcRatio: 1.25,
        maxVoltageDropPct: 1.8,
      });

      expect(rep.isValid).toBe(false);
      expect(rep.errorsCount).toBeGreaterThan(0);
      expect(rep.items.find(i => i.id === 'drc-volt-max')).toBeDefined();
    });

    it('passes clean configuration with info summary', () => {
      const rep = runDesignRulesCheck({
        systemVoltageDC: 1500,
        inverterMaxInputVoltageV: 1500,
        inverterMpptMinV: 585,
        inverterMpptMaxV: 1300,
        stringVocMaxV: 1380,
        stringVmpMinV: 650,
        stringVmpMaxV: 1150,
        dcAcRatio: 1.35,
        maxVoltageDropPct: 1.5,
        maxTouchVoltageV: 25.0,
        maxArcFlashIncidentEnergyCal: 2.5,
      });

      expect(rep.isValid).toBe(true);
      expect(rep.errorsCount).toBe(0);
      expect(rep.items[0].id).toBe('drc-pass');
    });

    it('flags warnings/errors for cross-discipline spacing, voltage mismatch, and cable withstand issues', () => {
      const rep = runDesignRulesCheck({
        systemVoltageDC: 1000,
        inverterMaxInputVoltageV: 1000,
        inverterMpptMinV: 200,
        inverterMpptMaxV: 850,
        stringVocMaxV: 900,
        stringVmpMinV: 350,
        stringVmpMaxV: 750,
        dcAcRatio: 1.25,
        maxVoltageDropPct: 1.5,
        moduleCantileverOverhangRatio: 1.65, // too high! (over 150%)
        inverterNominalAcV: 400,
        transformerNominalLvV: 690, // mismatch!
        breakerCableShortCircuitWithstandKA: 15.0,
        prospectiveGridFaultLevelKA: 25.0, // cable withstand too low!
      });

      expect(rep.isValid).toBe(false);
      expect(rep.errorsCount).toBe(2); // voltage mismatch and cable withstand
      expect(rep.warningsCount).toBe(1); // cantilever overhang ratio
      expect(rep.items.find(i => i.id === 'drc-struct-cantilever')).toBeDefined();
      expect(rep.items.find(i => i.id === 'drc-volt-mismatch')).toBeDefined();
      expect(rep.items.find(i => i.id === 'drc-cable-short-circuit')).toBeDefined();
    });
  });

  describe('Undo/Redo State History Manager', () => {
    it('pushes state, undoes, and redoes seamlessly', () => {
      const history = new UndoRedoHistory<{ count: number; name: string }>({ count: 1, name: 'Step 1' }, 10);
      expect(history.canUndo).toBe(false);

      history.pushState({ count: 2, name: 'Step 2' });
      expect(history.state.count).toBe(2);
      expect(history.canUndo).toBe(true);
      expect(history.canRedo).toBe(false);

      history.undo();
      expect(history.state.count).toBe(1);
      expect(history.canRedo).toBe(true);

      history.redo();
      expect(history.state.count).toBe(2);
    });
  });

  describe('Project Presets', () => {
    it('provides standard commercial and utility-scale templates', () => {
      expect(PROJECT_PRESETS.length).toBeGreaterThanOrEqual(3);
      expect(PROJECT_PRESETS[1].name).toContain('Tracker');
      expect(PROJECT_PRESETS[1].systemVoltageDC).toBe(1500);
    });
  });
});
