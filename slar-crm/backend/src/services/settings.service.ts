import { prisma } from '../lib/clients';
import { HttpError } from '../utils/access';

export interface CompanyProfile {
  name: string;
  address: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  upiId: string;
  logoDataUrl?: string;
}

export interface SubsidySlabRule {
  id: string;
  scheme: 'PM_SURYA_GHAR' | 'CM_SCHEME';
  label: string;
  minKw: number;
  maxKw: number | null;
  ratePerKw: number;
  flatAmount: number | null;
  maxCap: number | null;
}

export interface PaymentMilestoneConfig {
  label: string;
  pct: number;
}

export interface FinanceSettings {
  gstPanelPct: number;
  gstInverterPct: number;
  gstStructurePct: number;
  gstCablePct: number;
  gstInstallPct: number;
  deductSubsidyOnInvoice: boolean;
  invoiceDueDays: number;
  /** Days from signing to a finished installation, printed on the agreement */
  installDays: number;
  paymentMilestones: PaymentMilestoneConfig[];
  subsidySlabs: SubsidySlabRule[];
}

export interface PayrollSettings {
  halfDayCredit: number;
  paidLeaveDaysPerMonth: number;
  weekendWorkMultiplier: number;
}

export interface StageSlaLimit {
  warningDays: number;
  criticalDays: number;
}

export interface SlaAndPlatformSettings {
  whatsappEnabled: boolean;
  emailEnabled: boolean;
  escalation2DayEnabled: boolean;
  escalation4DayEnabled: boolean;
  stageLimits: Record<'DOCUMENTS' | 'SURVEY' | 'MATERIAL' | 'INSTALLATION' | 'PAYMENT', StageSlaLimit>;
}

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  name: '',
  address: '',
  gstin: '',
  pan: '',
  phone: '',
  email: '',
  bankName: '',
  accountNo: '',
  ifsc: '',
  upiId: '',
  logoDataUrl: '',
};

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  gstPanelPct: 12,
  gstInverterPct: 18,
  gstStructurePct: 12,
  gstCablePct: 18,
  gstInstallPct: 18,
  deductSubsidyOnInvoice: true,
  invoiceDueDays: 15,
  installDays: 15,
  paymentMilestones: [
    { label: 'Booking Advance', pct: 10 },
    { label: 'Material Procurement', pct: 40 },
    { label: 'Installation Commencement', pct: 30 },
    { label: 'Commissioning & Handover', pct: 20 },
  ],
  subsidySlabs: [
    { id: 'pm-1', scheme: 'PM_SURYA_GHAR', label: '0–2 kW', minKw: 0, maxKw: 2, ratePerKw: 30000, flatAmount: null, maxCap: 78000 },
    { id: 'pm-2', scheme: 'PM_SURYA_GHAR', label: '> 2–3 kW', minKw: 2, maxKw: 3, ratePerKw: 18000, flatAmount: null, maxCap: 78000 },
    { id: 'pm-3', scheme: 'PM_SURYA_GHAR', label: '> 3 kW (Cap)', minKw: 3, maxKw: null, ratePerKw: 0, flatAmount: 78000, maxCap: 78000 },
    { id: 'cm-1', scheme: 'CM_SCHEME', label: 'State ≤ 3 kW', minKw: 0, maxKw: 3, ratePerKw: 2000, flatAmount: null, maxCap: null },
    { id: 'cm-2', scheme: 'CM_SCHEME', label: 'State > 3 kW', minKw: 3, maxKw: null, ratePerKw: 0, flatAmount: 6000, maxCap: null },
  ],
};

export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = {
  halfDayCredit: 0.5,
  paidLeaveDaysPerMonth: 1,
  weekendWorkMultiplier: 1,
};

export const DEFAULT_SLA_SETTINGS: SlaAndPlatformSettings = {
  whatsappEnabled: false,
  emailEnabled: false,
  escalation2DayEnabled: true,
  escalation4DayEnabled: true,
  stageLimits: {
    DOCUMENTS: { warningDays: 2, criticalDays: 4 },
    SURVEY: { warningDays: 2, criticalDays: 4 },
    MATERIAL: { warningDays: 2, criticalDays: 4 },
    INSTALLATION: { warningDays: 3, criticalDays: 6 },
    PAYMENT: { warningDays: 5, criticalDays: 10 },
  },
};

async function readJsonSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const rec = await prisma.systemSetting.findUnique({ where: { key } });
    if (!rec?.value) return fallback;
    const parsed = JSON.parse(rec.value);
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

async function writeJsonSetting<T>(key: string, value: T, updatedBy?: string): Promise<T> {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value: JSON.stringify(value), updatedBy },
    create: { key, value: JSON.stringify(value), updatedBy },
  });
  return value;
}

export async function getCompanyProfile(): Promise<CompanyProfile> {
  return readJsonSetting('COMPANY_PROFILE', { ...DEFAULT_COMPANY_PROFILE });
}

const REQUIRED_COMPANY_FIELDS: Array<[keyof CompanyProfile, string]> = [
  ['name', 'Company Name'],
  ['address', 'Company Address'],
  ['gstin', 'GSTIN'],
  ['pan', 'PAN'],
  ['phone', 'Company Phone'],
  ['email', 'Company Email'],
  ['bankName', 'Bank Name'],
  ['accountNo', 'Account Number'],
  ['ifsc', 'IFSC Code'],
  ['upiId', 'UPI ID'],
];

export async function requireCompanyProfile(): Promise<CompanyProfile> {
  const profile = await getCompanyProfile();
  const missing = REQUIRED_COMPANY_FIELDS
    .filter(([field]) => !String(profile[field] || '').trim())
    .map(([, label]) => label);

  if (missing.length > 0) {
    throw new HttpError(
      409,
      'COMPANY_SETTINGS_MISSING',
      `Configure company and bank details in Admin → System Settings before generating an invoice (missing: ${missing.join(', ')})`
    );
  }
  return profile;
}

/** The formats the tax office and the banks use. Empty values are checked elsewhere. */
const COMPANY_FORMATS: Array<[keyof CompanyProfile, RegExp, string]> = [
  ['gstin', /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'GSTIN must be 15 characters, like 27AABCS1429B1ZS'],
  ['pan', /^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must be 10 characters, like AABCS1429B'],
  ['ifsc', /^[A-Z]{4}0[A-Z\d]{6}$/, 'IFSC must be 11 characters, like HDFC0001234'],
  ['phone', /^(\+?91)?0?\d{10}$/, 'Enter a 10-digit phone number'],
  ['email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address'],
  ['accountNo', /^\d{9,18}$/, 'A bank account number has 9 to 18 digits'],
  ['upiId', /^[\w.-]{2,}@[A-Za-z][A-Za-z\d.-]+$/, 'A UPI ID looks like company@icici'],
];

export async function saveCompanyProfile(input: Partial<CompanyProfile>, updatedBy?: string): Promise<CompanyProfile> {
  const current = await getCompanyProfile();
  const next: CompanyProfile = {
    name: String(input.name ?? current.name ?? '').trim(),
    address: String(input.address ?? current.address ?? '').trim(),
    gstin: String(input.gstin ?? current.gstin ?? '').trim().toUpperCase(),
    pan: String(input.pan ?? current.pan ?? '').trim().toUpperCase(),
    phone: String(input.phone ?? current.phone ?? '').trim(),
    email: String(input.email ?? current.email ?? '').trim(),
    bankName: String(input.bankName ?? current.bankName ?? '').trim(),
    accountNo: String(input.accountNo ?? current.accountNo ?? '').trim(),
    ifsc: String(input.ifsc ?? current.ifsc ?? '').trim().toUpperCase(),
    upiId: String(input.upiId ?? current.upiId ?? '').trim(),
    logoDataUrl: input.logoDataUrl !== undefined ? String(input.logoDataUrl || '') : (current.logoDataUrl || ''),
  };
  for (const [field, format, problem] of COMPANY_FORMATS) {
    const value = field === 'phone' ? next.phone.replace(/[\s-]/g, '') : String(next[field] ?? '');
    // A value saved before these checks stays until somebody changes it
    if (value && next[field] !== current[field] && !format.test(value)) {
      throw new HttpError(400, 'VALIDATION_ERROR', problem);
    }
  }
  return writeJsonSetting('COMPANY_PROFILE', next, updatedBy);
}

export async function getFinanceSettings(): Promise<FinanceSettings> {
  const stored = await readJsonSetting('FINANCE_SETTINGS', DEFAULT_FINANCE_SETTINGS);
  return {
    ...DEFAULT_FINANCE_SETTINGS,
    ...stored,
    paymentMilestones: Array.isArray(stored.paymentMilestones) && stored.paymentMilestones.length > 0
      ? stored.paymentMilestones
      : DEFAULT_FINANCE_SETTINGS.paymentMilestones,
    subsidySlabs: Array.isArray(stored.subsidySlabs) && stored.subsidySlabs.length > 0
      ? stored.subsidySlabs
      : DEFAULT_FINANCE_SETTINGS.subsidySlabs,
  };
}

function pctOr(val: any, fallback: number, label: string): number {
  if (val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new HttpError(400, 'VALIDATION_ERROR', `${label} must be between 0 and 100`);
  }
  return n;
}

export async function saveFinanceSettings(input: Partial<FinanceSettings>, updatedBy?: string): Promise<FinanceSettings> {
  const current = await getFinanceSettings();
  const invoiceDueDays = input.invoiceDueDays !== undefined ? Number(input.invoiceDueDays) : current.invoiceDueDays;
  if (!Number.isFinite(invoiceDueDays) || invoiceDueDays < 0 || invoiceDueDays > 365) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Invoice due days must be between 0 and 365');
  }

  const installDays = input.installDays !== undefined ? Number(input.installDays) : current.installDays;
  if (!Number.isFinite(installDays) || installDays < 1 || installDays > 365) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Installation days must be between 1 and 365');
  }

  let paymentMilestones = current.paymentMilestones;
  if (input.paymentMilestones !== undefined) {
    if (!Array.isArray(input.paymentMilestones) || input.paymentMilestones.length === 0) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'At least one payment milestone is required');
    }
    const clean = input.paymentMilestones.map((m) => ({
      label: String(m.label || '').trim(),
      pct: Number(m.pct),
    }));
    if (clean.some((m) => !m.label || !Number.isFinite(m.pct) || m.pct <= 0)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Each milestone needs a label and positive percentage');
    }
    const totalPct = clean.reduce((sum, m) => sum + m.pct, 0);
    if (Math.abs(totalPct - 100) > 0.01) {
      throw new HttpError(400, 'VALIDATION_ERROR', `Payment milestones must add up to 100% (got ${totalPct}%)`);
    }
    paymentMilestones = clean;
  }

  let subsidySlabs = current.subsidySlabs;
  if (input.subsidySlabs !== undefined) {
    if (!Array.isArray(input.subsidySlabs)) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'subsidySlabs must be an array');
    }
    subsidySlabs = input.subsidySlabs.map((s, idx) => ({
      id: String(s.id || `slab-${idx + 1}`),
      scheme: s.scheme === 'CM_SCHEME' ? 'CM_SCHEME' : 'PM_SURYA_GHAR',
      label: String(s.label || `Slab ${idx + 1}`),
      minKw: Number(s.minKw || 0),
      maxKw: s.maxKw === null || s.maxKw === undefined || s.maxKw === ('' as any) ? null : Number(s.maxKw),
      ratePerKw: Number(s.ratePerKw || 0),
      flatAmount: s.flatAmount === null || s.flatAmount === undefined || s.flatAmount === ('' as any) ? null : Number(s.flatAmount),
      maxCap: s.maxCap === null || s.maxCap === undefined || s.maxCap === ('' as any) ? null : Number(s.maxCap),
    }));
  }

  const next: FinanceSettings = {
    gstPanelPct: pctOr(input.gstPanelPct, current.gstPanelPct, 'Panel GST %'),
    gstInverterPct: pctOr(input.gstInverterPct, current.gstInverterPct, 'Inverter GST %'),
    gstStructurePct: pctOr(input.gstStructurePct, current.gstStructurePct, 'Structure GST %'),
    gstCablePct: pctOr(input.gstCablePct, current.gstCablePct, 'Cable GST %'),
    gstInstallPct: pctOr(input.gstInstallPct, current.gstInstallPct, 'Installation GST %'),
    deductSubsidyOnInvoice: input.deductSubsidyOnInvoice !== undefined
      ? Boolean(input.deductSubsidyOnInvoice)
      : current.deductSubsidyOnInvoice,
    invoiceDueDays: Math.round(invoiceDueDays),
    installDays: Math.round(installDays),
    paymentMilestones,
    subsidySlabs,
  };
  return writeJsonSetting('FINANCE_SETTINGS', next, updatedBy);
}

// ─── Office location ──────────────────────────────────────────────────────────

export interface OfficeLocation {
  lat: number;
  lng: number;
}

/** The main company keeps its office under OFFICE_LAT and OFFICE_LNG; each dealer has its own pair. */
const officeKeys = (dealerId: string | null) => {
  const suffix = dealerId ? `_${dealerId}` : '';
  return { lat: `OFFICE_LAT${suffix}`, lng: `OFFICE_LNG${suffix}` };
};

/** The office of a dealer, or of the main company when dealerId is null. Null until somebody saved it. */
export async function getOfficeLocation(dealerId: string | null): Promise<OfficeLocation | null> {
  const keys = officeKeys(dealerId);
  const [latSetting, lngSetting] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: keys.lat } }),
    prisma.systemSetting.findUnique({ where: { key: keys.lng } }),
  ]);
  const lat = parseFloat(latSetting?.value ?? '');
  const lng = parseFloat(lngSetting?.value ?? '');
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

export async function saveOfficeLocation(
  dealerId: string | null,
  input: { lat?: unknown; lng?: unknown },
  updatedBy?: string
): Promise<OfficeLocation> {
  const read = (value: unknown) => (typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN);
  const office = { lat: read(input?.lat), lng: read(input?.lng) };
  if (!(Math.abs(office.lat) <= 90) || !(Math.abs(office.lng) <= 180)) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Enter a valid latitude and longitude for the office');
  }
  const keys = officeKeys(dealerId);
  await prisma.$transaction(
    (['lat', 'lng'] as const).map((part) =>
      prisma.systemSetting.upsert({
        where: { key: keys[part] },
        update: { value: String(office[part]), updatedBy },
        create: { key: keys[part], value: String(office[part]), updatedBy },
      })
    )
  );
  return office;
}

export async function getPayrollSettings(): Promise<PayrollSettings> {
  return readJsonSetting('PAYROLL_SETTINGS', { ...DEFAULT_PAYROLL_SETTINGS });
}

export async function savePayrollSettings(input: Partial<PayrollSettings>, updatedBy?: string): Promise<PayrollSettings> {
  const current = await getPayrollSettings();
  const halfDayCredit = input.halfDayCredit !== undefined ? Number(input.halfDayCredit) : current.halfDayCredit;
  const paidLeaveDaysPerMonth = input.paidLeaveDaysPerMonth !== undefined ? Number(input.paidLeaveDaysPerMonth) : current.paidLeaveDaysPerMonth;
  const weekendWorkMultiplier = input.weekendWorkMultiplier !== undefined ? Number(input.weekendWorkMultiplier) : current.weekendWorkMultiplier;

  if (!Number.isFinite(halfDayCredit) || halfDayCredit < 0 || halfDayCredit > 1) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'halfDayCredit must be between 0 and 1');
  }
  if (!Number.isFinite(paidLeaveDaysPerMonth) || paidLeaveDaysPerMonth < 0 || paidLeaveDaysPerMonth > 31) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'paidLeaveDaysPerMonth must be between 0 and 31');
  }
  if (!Number.isFinite(weekendWorkMultiplier) || weekendWorkMultiplier < 0 || weekendWorkMultiplier > 5) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'weekendWorkMultiplier must be between 0 and 5');
  }

  return writeJsonSetting('PAYROLL_SETTINGS', { halfDayCredit, paidLeaveDaysPerMonth, weekendWorkMultiplier }, updatedBy);
}

export async function getSlaSettings(): Promise<SlaAndPlatformSettings> {
  const stored = await readJsonSetting('SLA_SETTINGS', DEFAULT_SLA_SETTINGS);
  return {
    ...DEFAULT_SLA_SETTINGS,
    ...stored,
    stageLimits: {
      ...DEFAULT_SLA_SETTINGS.stageLimits,
      ...(stored.stageLimits || {}),
    },
  };
}

export async function saveSlaSettings(input: Partial<SlaAndPlatformSettings>, updatedBy?: string): Promise<SlaAndPlatformSettings> {
  const current = await getSlaSettings();
  const nextStageLimits = { ...current.stageLimits };
  if (input.stageLimits) {
    for (const stage of Object.keys(DEFAULT_SLA_SETTINGS.stageLimits) as Array<keyof SlaAndPlatformSettings['stageLimits']>) {
      const incoming = input.stageLimits[stage];
      if (incoming) {
        const warningDays = Number(incoming.warningDays);
        const criticalDays = Number(incoming.criticalDays);
        if (!Number.isFinite(warningDays) || warningDays < 1 || !Number.isFinite(criticalDays) || criticalDays < warningDays) {
          throw new HttpError(400, 'VALIDATION_ERROR', `Invalid SLA days for ${stage}`);
        }
        nextStageLimits[stage] = { warningDays, criticalDays };
      }
    }
  }
  const next: SlaAndPlatformSettings = {
    whatsappEnabled: input.whatsappEnabled !== undefined ? Boolean(input.whatsappEnabled) : current.whatsappEnabled,
    emailEnabled: input.emailEnabled !== undefined ? Boolean(input.emailEnabled) : current.emailEnabled,
    escalation2DayEnabled: input.escalation2DayEnabled !== undefined ? Boolean(input.escalation2DayEnabled) : current.escalation2DayEnabled,
    escalation4DayEnabled: input.escalation4DayEnabled !== undefined ? Boolean(input.escalation4DayEnabled) : current.escalation4DayEnabled,
    stageLimits: nextStageLimits,
  };
  return writeJsonSetting('SLA_SETTINGS', next, updatedBy);
}

export function calculateSubsidyFromSlabs(
  systemKw: number,
  scheme: 'PM_SURYA_GHAR' | 'CM_SCHEME' | 'BOTH' | 'NONE',
  slabs: SubsidySlabRule[],
  state = 'DELHI'
) {
  let pmSuryaGharAmount = 0;
  let cmSchemeAmount = 0;
  const slabBreakdown: Array<{ label: string; kwCovered: number; ratePerKw: number; amount: number }> = [];

  if (scheme === 'PM_SURYA_GHAR' || scheme === 'BOTH') {
    const pmSlabs = slabs
      .filter((s) => s.scheme === 'PM_SURYA_GHAR')
      .sort((a, b) => a.minKw - b.minKw);

    let total = 0;
    let cap: number | null = null;
    for (const slab of pmSlabs) {
      if (slab.maxCap !== null) cap = slab.maxCap;
      if (systemKw <= slab.minKw) continue;
      if (slab.flatAmount !== null && (slab.maxKw === null || systemKw > slab.minKw)) {
        // Flat cap/amount tier (e.g. >3kW)
        total = Math.max(total, slab.flatAmount);
        slabBreakdown.push({ label: slab.label, kwCovered: systemKw, ratePerKw: slab.ratePerKw, amount: slab.flatAmount });
        break;
      }
      const upper = slab.maxKw ?? systemKw;
      const covered = Math.max(0, Math.min(systemKw, upper) - slab.minKw);
      if (covered > 0) {
        const amount = covered * slab.ratePerKw;
        total += amount;
        slabBreakdown.push({ label: slab.label, kwCovered: covered, ratePerKw: slab.ratePerKw, amount });
      }
    }
    pmSuryaGharAmount = cap !== null ? Math.min(total, cap) : total;
  }

  if ((scheme === 'CM_SCHEME' || scheme === 'BOTH') && state.toUpperCase() === 'DELHI') {
    const cmSlabs = slabs
      .filter((s) => s.scheme === 'CM_SCHEME')
      .sort((a, b) => a.minKw - b.minKw);
    for (const slab of cmSlabs) {
      const withinMax = slab.maxKw === null ? systemKw > slab.minKw : systemKw <= slab.maxKw && systemKw >= slab.minKw;
      if (!withinMax) continue;
      if (slab.flatAmount !== null) {
        cmSchemeAmount = slab.flatAmount;
      } else {
        cmSchemeAmount = systemKw * slab.ratePerKw;
      }
      slabBreakdown.push({ label: slab.label, kwCovered: systemKw, ratePerKw: slab.ratePerKw, amount: cmSchemeAmount });
      break;
    }
  }

  return {
    pmSuryaGharAmount,
    cmSchemeAmount,
    totalSubsidy: pmSuryaGharAmount + cmSchemeAmount,
    slabBreakdown,
  };
}
