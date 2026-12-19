import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { HttpError } from '../utils/access';
import { parseSpreadsheetBuffer } from '../utils/spreadsheet';
import { SOLAR_PANELS } from '../services/solar-engine/panel-database';
import { SOLAR_INVERTERS } from '../services/solar-engine/inverter-database';
import {
  getFinanceSettings,
  saveFinanceSettings,
} from '../services/settings.service';

const KEY_PANELS = 'SOLAR_CONFIG_PANELS';
const KEY_INVERTERS = 'SOLAR_CONFIG_INVERTERS';
const CONFIG_PRICING = 'pricing_defaults';
const CONFIG_SUBSIDY = 'subsidy_slabs';
const CONFIG_TEMPLATE = 'proposal_template';

const DEFAULT_PRICING = {
  panelRatePerW: 28,
  inverterRatePerKw: 9000,
  mountingRatePerKw: 7000,
  cablesRatePerKw: 3500,
  installRatePerKw: 4000,
  gstPanelPct: 12,
  gstInverterPct: 18,
  gstStructurePct: 12,
  gstCablePct: 18,
  gstInstallPct: 18,
};

const DEFAULT_TEMPLATE = {
  companyName: '',
  companyTagline: 'Clean Energy. Real Savings.',
  warrantyText:
    '25 Years linear power output warranty on solar panels | 5-10 Years warranty on inverter | 5 Years installation workmanship warranty',
  termsText:
    'Proposal valid for 15 days. Prices include standard mounting structure and AC/DC cabling up to 15m. Net metering approval subject to DISCOM norms.',
  validityDays: 15,
  footerText: '',
};

/** The texts shown on the proposal page a customer opens. */
export async function getProposalTemplate(): Promise<typeof DEFAULT_TEMPLATE> {
  return { ...DEFAULT_TEMPLATE, ...(await readSetting(CONFIG_TEMPLATE, DEFAULT_TEMPLATE)) };
}

async function readSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const row = await prisma.systemSetting.findUnique({ where: { key } });
    return row ? (JSON.parse(row.value) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function writeSetting(key: string, value: any, userId?: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value: JSON.stringify(value), updatedBy: userId },
    create: { key, value: JSON.stringify(value), updatedBy: userId },
  });
}

const makePanelId = (brand: string, model: string) =>
  `${String(brand).trim()}::${String(model).trim()}`.toLowerCase();

export async function getPersistedPanels() {
  const stored = await readSetting<any[] | null>(KEY_PANELS, null);
  const base = Array.isArray(stored) && stored.length > 0 ? stored : SOLAR_PANELS;
  return base.map((p: any) => ({
    ...p,
    id: p.id || makePanelId(p.brand, p.model),
    isActive: p.isActive !== false,
  }));
}

export async function getPersistedInverters() {
  const stored = await readSetting<any[] | null>(KEY_INVERTERS, null);
  const base = Array.isArray(stored) && stored.length > 0 ? stored : SOLAR_INVERTERS;
  return base.map((i: any) => ({
    ...i,
    id: i.id || makePanelId(i.brand, i.model),
    isActive: i.isActive !== false,
  }));
}

export async function getPersistedPricing() {
  const [stored, finance] = await Promise.all([
    readSetting<Record<string, any>>(CONFIG_PRICING, DEFAULT_PRICING),
    getFinanceSettings(),
  ]);
  return {
    ...DEFAULT_PRICING,
    ...stored,
    gstPanelPct: finance.gstPanelPct,
    gstInverterPct: finance.gstInverterPct,
    gstStructurePct: finance.gstStructurePct,
    gstCablePct: finance.gstCablePct,
    gstInstallPct: finance.gstInstallPct,
  };
}

// ── Panels ────────────────────────────────────────────────────────────────────

export const listConfigPanels = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const panels = await getPersistedPanels();
    res.json({ success: true, data: panels });
  } catch (err) {
    next(err);
  }
};

export const upsertConfigPanel = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id, brand, model, wattage, ...rest } = req.body;
    if (!brand || !model || !wattage) {
      return res.status(400).json({ success: false, error: { message: 'brand, model, and wattage are required' } });
    }

    const panels = await getPersistedPanels();
    const targetId = id || makePanelId(brand, model);
    const entry = {
      id: targetId,
      brand: String(brand).trim(),
      model: String(model).trim(),
      wattage: Number(wattage),
      voc: Number(rest.voc ?? 49.5),
      vmpp: Number(rest.vmpp ?? 41.5),
      isc: Number(rest.isc ?? 13.8),
      impp: Number(rest.impp ?? 13.0),
      efficiency: Number(rest.efficiency ?? 0.21),
      length_mm: Number(rest.length_mm ?? 2278),
      width_mm: Number(rest.width_mm ?? 1134),
      tempCoeffVoc: Number(rest.tempCoeffVoc ?? -0.0027),
      isDCR: rest.isDCR !== undefined ? Boolean(rest.isDCR) : true,
      warranty_years: Number(rest.warranty_years ?? 25),
      isActive: rest.isActive !== undefined ? Boolean(rest.isActive) : true,
    };

    const idx = panels.findIndex((p) => p.id === targetId || (p.brand === entry.brand && p.model === entry.model));
    if (idx >= 0) panels[idx] = { ...panels[idx], ...entry };
    else panels.push(entry);

    await writeSetting(KEY_PANELS, panels, (req as any).user?.id);
    res.json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
};

export const deleteConfigPanel = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const targetId = decodeURIComponent(req.params.id);
    const panels = await getPersistedPanels();
    const filtered = panels.filter((p) => p.id !== targetId && `${p.brand}-${p.model}` !== targetId);
    if (filtered.length === panels.length) {
      return res.status(404).json({ success: false, error: { message: 'Panel not found' } });
    }
    await writeSetting(KEY_PANELS, filtered, (req as any).user?.id);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
};

export const importConfigPanels = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { message: 'No spreadsheet file uploaded' } });
    }
    const { rows } = await parseSpreadsheetBuffer(req.file.buffer, req.file.originalname);
    if (!rows.length) {
      return res.status(400).json({ success: false, error: { message: 'Uploaded file contains no rows' } });
    }

    const panels = await getPersistedPanels();
    let imported = 0;
    const errors: Array<{ row: number; reason: string }> = [];

    rows.forEach((r, idx) => {
      const brand = String(r.brand || r.Brand || '').trim();
      const model = String(r.model || r.Model || '').trim();
      const wattage = Number(r.wattage ?? r.Wattage);
      if (!brand || !model || !Number.isFinite(wattage) || wattage <= 0) {
        errors.push({ row: idx + 2, reason: 'Missing valid brand, model, or wattage' });
        return;
      }
      const targetId = makePanelId(brand, model);
      const entry = {
        id: targetId,
        brand,
        model,
        wattage,
        voc: Number(r.voc ?? r.Voc ?? 49.5),
        vmpp: Number(r.vmpp ?? r.Vmpp ?? 41.5),
        isc: Number(r.isc ?? r.Isc ?? 13.8),
        impp: Number(r.impp ?? r.Impp ?? 13.0),
        efficiency: Number(r.efficiency ?? r.Efficiency ?? 0.21),
        length_mm: Number(r.length_mm ?? 2278),
        width_mm: Number(r.width_mm ?? 1134),
        tempCoeffVoc: Number(r.tempCoeffVoc ?? -0.0027),
        isDCR: r.isDCR !== undefined ? Boolean(r.isDCR) : true,
        warranty_years: Number(r.warranty_years ?? 25),
        isActive: true,
      };
      const existingIdx = panels.findIndex((p) => p.id === targetId);
      if (existingIdx >= 0) panels[existingIdx] = { ...panels[existingIdx], ...entry };
      else panels.push(entry);
      imported++;
    });

    await writeSetting(KEY_PANELS, panels, (req as any).user?.id);
    res.json({ success: true, data: { imported, totalPanels: panels.length, errors } });
  } catch (err) {
    next(err);
  }
};

// ── Inverters ─────────────────────────────────────────────────────────────────

export const listConfigInverters = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const inverters = await getPersistedInverters();
    res.json({ success: true, data: inverters });
  } catch (err) {
    next(err);
  }
};

export const upsertConfigInverter = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id, brand, model, capacityKw, ...rest } = req.body;
    if (!brand || !model || !capacityKw) {
      return res.status(400).json({ success: false, error: { message: 'brand, model, and capacityKw are required' } });
    }

    const inverters = await getPersistedInverters();
    const targetId = id || makePanelId(brand, model);
    const entry = {
      id: targetId,
      brand: String(brand).trim(),
      model: String(model).trim(),
      capacityKw: Number(capacityKw),
      maxInputVoltage: Number(rest.maxInputVoltage ?? 1000),
      mpptCount: Number(rest.mpptCount ?? 2),
      efficiency: Number(rest.efficiency ?? 0.98),
      phase: rest.phase || (Number(capacityKw) > 5 ? 'Three' : 'Single'),
      warranty_years: Number(rest.warranty_years ?? 10),
      isActive: rest.isActive !== undefined ? Boolean(rest.isActive) : true,
    };

    const idx = inverters.findIndex((i) => i.id === targetId || (i.brand === entry.brand && i.model === entry.model));
    if (idx >= 0) inverters[idx] = { ...inverters[idx], ...entry };
    else inverters.push(entry);

    await writeSetting(KEY_INVERTERS, inverters, (req as any).user?.id);
    res.json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
};

export const deleteConfigInverter = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const targetId = decodeURIComponent(req.params.id);
    const inverters = await getPersistedInverters();
    const filtered = inverters.filter((i) => i.id !== targetId && `${i.brand}-${i.model}` !== targetId);
    if (filtered.length === inverters.length) {
      return res.status(404).json({ success: false, error: { message: 'Inverter not found' } });
    }
    await writeSetting(KEY_INVERTERS, filtered, (req as any).user?.id);
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
};

// ── Pricing, Subsidy Slabs & Proposal Template ────────────────────────────────

export const getPricing = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getPersistedPricing() });
  } catch (err) {
    next(err);
  }
};

export const updatePricing = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user?.id;
    const current = await getPersistedPricing();
    const nextPricing = { ...current, ...req.body };
    await writeSetting(CONFIG_PRICING, nextPricing, userId);

    // Sync GST fields with central FINANCE_SETTINGS so proposals & invoices agree
    await saveFinanceSettings(
      {
        gstPanelPct: nextPricing.gstPanelPct,
        gstInverterPct: nextPricing.gstInverterPct,
        gstStructurePct: nextPricing.gstStructurePct,
        gstCablePct: nextPricing.gstCablePct,
        gstInstallPct: nextPricing.gstInstallPct,
      },
      userId
    );

    res.json({ success: true, data: await getPersistedPricing() });
  } catch (err) {
    next(err);
  }
};

export const getSubsidyConfig = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const finance = await getFinanceSettings();
    res.json({ success: true, data: { slabs: finance.subsidySlabs, deductSubsidyOnInvoice: finance.deductSubsidyOnInvoice } });
  } catch (err) {
    next(err);
  }
};

export const updateSubsidyConfig = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user?.id;
    const payload = Array.isArray(req.body?.slabs) ? { subsidySlabs: req.body.slabs } : req.body;
    const updated = await saveFinanceSettings(payload, userId);
    await writeSetting(CONFIG_SUBSIDY, updated.subsidySlabs, userId);
    res.json({ success: true, data: { slabs: updated.subsidySlabs, deductSubsidyOnInvoice: updated.deductSubsidyOnInvoice } });
  } catch (err) {
    next(err);
  }
};

export const getTemplateConfig = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getProposalTemplate() });
  } catch (err) {
    next(err);
  }
};

export const updateTemplateConfig = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const current = await getProposalTemplate();
    const days = req.body.validityDays;
    if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 365)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'A proposal can be valid for 1 to 365 days');
    }
    const updated = { ...current, ...req.body };
    await writeSetting(CONFIG_TEMPLATE, updated, (req as any).user?.id);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
};
