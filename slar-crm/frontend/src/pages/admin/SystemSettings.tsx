import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Switch,
  Tabs,
  Upload,
  message,
} from 'antd';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  Coins,
  MapPin,
  Pencil,
  Plus,
  Receipt,
  Save,
  Trash2,
  Upload as UploadIcon,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Badge, Button, Card, DataTable, EmptyState, LoadError, usePageHeader } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { OfficeLocationForm } from '../../components/OfficeLocationForm';

interface SubsidySlabRule {
  id: string;
  scheme: 'PM_SURYA_GHAR' | 'CM_SCHEME';
  label: string;
  minKw: number;
  maxKw: number | null;
  ratePerKw: number;
  flatAmount: number | null;
  maxCap: number | null;
}

interface PaymentMilestoneConfig {
  label: string;
  pct: number;
}

const REQUIRED_COMPANY_KEYS = [
  'name',
  'address',
  'gstin',
  'pan',
  'phone',
  'email',
  'bankName',
  'accountNo',
  'ifsc',
  'upiId',
] as const;

// The server checks the same formats when it saves
const COMPANY_FORMATS: Record<string, [RegExp, string]> = {
  gstin: [/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'GSTIN must be 15 characters, like 27AABCS1429B1ZS'],
  pan: [/^[A-Z]{5}\d{4}[A-Z]$/, 'PAN must be 10 characters, like AABCS1429B'],
  ifsc: [/^[A-Z]{4}0[A-Z\d]{6}$/, 'IFSC must be 11 characters, like HDFC0001234'],
  phone: [/^(\+?91)?0?\d{10}$/, 'Enter a 10-digit phone number'],
  accountNo: [/^\d{9,18}$/, 'A bank account number has 9 to 18 digits'],
  upiId: [/^[\w.-]{2,}@[A-Za-z][A-Za-z\d.-]+$/, 'A UPI ID looks like company@icici'],
};
const upperCase = (value?: string) => (value || '').toUpperCase().trim();

type SettingsPart = 'company' | 'finance' | 'payroll';

const STAGE_LABELS: Record<'DOCUMENTS' | 'SURVEY' | 'MATERIAL' | 'INSTALLATION' | 'PAYMENT', string> = {
  DOCUMENTS: 'Documents Verification',
  SURVEY: 'Site Survey',
  MATERIAL: 'Material Dispatch',
  INSTALLATION: 'Installation & Commissioning',
  PAYMENT: 'Payment Collection',
};

interface ZoneArea {
  centerLat: number;
  centerLng: number;
  radiusKm: number;
}

const KM_PER_DEGREE = 111;

/** The square a zone covers, as [lat, lng] corners. */
const cornersOf = ({ centerLat, centerLng, radiusKm }: ZoneArea): [number, number][] => {
  const d = (radiusKm || 5) / KM_PER_DEGREE;
  const lat = Number(centerLat);
  const lng = Number(centerLng);
  return [[lat + d, lng - d], [lat + d, lng + d], [lat - d, lng + d], [lat - d, lng - d]];
};

/** The centre and size of a saved zone, or null when no area was saved for it. */
const areaOf = (coordinates: unknown): ZoneArea | null => {
  if (!Array.isArray(coordinates) || coordinates.length < 3) return null;
  const lats = coordinates.map((c) => Number(c?.[0]));
  const lngs = coordinates.map((c) => Number(c?.[1]));
  if (![...lats, ...lngs].every(Number.isFinite)) return null;
  const round = (n: number, digits: number) => Number(n.toFixed(digits));
  return {
    centerLat: round((Math.min(...lats) + Math.max(...lats)) / 2, 5),
    centerLng: round((Math.min(...lngs) + Math.max(...lngs)) / 2, 5),
    radiusKm: round(((Math.max(...lats) - Math.min(...lats)) / 2) * KM_PER_DEGREE, 1),
  };
};

const SystemSettings: React.FC = () => {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'ADMIN';
  const queryClient = useQueryClient();

  const [companyForm] = Form.useForm();
  const [financeForm] = Form.useForm();
  const [payrollSlaForm] = Form.useForm();
  const [zoneForm] = Form.useForm();
  const [editZoneForm] = Form.useForm();
  const [editingZone, setEditingZone] = useState<any>(null);

  const [logoDataUrl, setLogoDataUrl] = useState<string>('');
  const [subsidySlabs, setSubsidySlabs] = useState<SubsidySlabRule[]>([]);
  const [milestones, setMilestones] = useState<PaymentMilestoneConfig[]>([]);

  const configQuery = useQuery({
    queryKey: ['admin-config'],
    queryFn: async () => {
      const res = await api.get('/admin/config');
      return res.data?.data;
    },
  });

  const zonesQuery = useQuery({
    queryKey: ['zones'],
    queryFn: async () => {
      const res = await api.get('/zones');
      return res.data?.data || [];
    },
  });

  const { data: configData, isLoading } = configQuery;
  const { data: zones = [], isLoading: zonesLoading } = zonesQuery;

  // The parts with changes that are not saved. Loading the settings again leaves those parts alone.
  const dirty = useRef(new Set<SettingsPart>());
  const [hasChanges, setHasChanges] = useState(false);
  const markDirty = (part: SettingsPart, isDirty = true) => {
    if (isDirty) dirty.current.add(part);
    else dirty.current.delete(part);
    setHasChanges(dirty.current.size > 0);
  };
  useUnsavedChanges(hasChanges);

  const editMilestones = (change: React.SetStateAction<PaymentMilestoneConfig[]>) => {
    markDirty('finance');
    setMilestones(change);
  };
  const editSlabs = (change: React.SetStateAction<SubsidySlabRule[]>) => {
    markDirty('finance');
    setSubsidySlabs(change);
  };

  const formatRule = (field: string) => ({
    validator: (_: unknown, value?: string) => {
      const [format, problem] = COMPANY_FORMATS[field];
      const text = field === 'phone' ? String(value || '').replace(/[\s-]/g, '') : String(value || '').trim();
      // A value saved before these checks stays until somebody changes it
      const unchanged = value === configData?.company?.[field];
      return !text || unchanged || format.test(text) ? Promise.resolve() : Promise.reject(new Error(problem));
    },
  });

  useEffect(() => {
    if (!configData) return;
    if (configData.company && !dirty.current.has('company')) {
      companyForm.setFieldsValue(configData.company);
      setLogoDataUrl(configData.company.logoDataUrl || '');
    }
    if (configData.finance && !dirty.current.has('finance')) {
      financeForm.setFieldsValue({
        gstPanelPct: configData.finance.gstPanelPct,
        gstInverterPct: configData.finance.gstInverterPct,
        gstStructurePct: configData.finance.gstStructurePct,
        gstCablePct: configData.finance.gstCablePct,
        gstInstallPct: configData.finance.gstInstallPct,
        deductSubsidyOnInvoice: configData.finance.deductSubsidyOnInvoice,
        invoiceDueDays: configData.finance.invoiceDueDays,
        installDays: configData.finance.installDays ?? 15,
        petrolRatePerKm: configData.petrolRatePerKm ?? 8,
      });
      setSubsidySlabs(Array.isArray(configData.finance.subsidySlabs) ? configData.finance.subsidySlabs : []);
      setMilestones(Array.isArray(configData.finance.paymentMilestones) ? configData.finance.paymentMilestones : []);
    }
    if ((configData.payroll || configData.sla) && !dirty.current.has('payroll')) {
      payrollSlaForm.setFieldsValue({
        halfDayCredit: configData.payroll?.halfDayCredit ?? 0.5,
        paidLeaveDaysPerMonth: configData.payroll?.paidLeaveDaysPerMonth ?? 1,
        weekendWorkMultiplier: configData.payroll?.weekendWorkMultiplier ?? 1,
        escalation2DayEnabled: configData.sla?.escalation2DayEnabled ?? true,
        escalation4DayEnabled: configData.sla?.escalation4DayEnabled ?? true,
        stageLimits: configData.sla?.stageLimits || {},
      });
    }
  }, [configData, companyForm, financeForm, payrollSlaForm]);

  const saveConfigMutation = useMutation({
    mutationFn: async (payload: Record<string, any>) => {
      const res = await api.put('/admin/config', payload);
      return res.data?.data;
    },
    onSuccess: (_, payload) => {
      (['company', 'finance', 'payroll'] as const).forEach((part) => payload[part] && markDirty(part, false));
      message.success('System settings saved');
      queryClient.invalidateQueries({ queryKey: ['admin-config'] });
      queryClient.invalidateQueries({ queryKey: ['subsidy-slabs'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not save system settings.')),
  });

  const createZoneMutation = useMutation({
    mutationFn: async (values: { name: string; city: string } & ZoneArea) =>
      api.post('/zones', { name: values.name, city: values.city, coordinates: cornersOf(values) }),
    onSuccess: () => {
      message.success('Geofence zone created');
      zoneForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['zones'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not create zone.')),
  });

  const openZoneEditor = (zone: any) => {
    editZoneForm.resetFields();
    editZoneForm.setFieldsValue({ name: zone.name, city: zone.city, radiusKm: 5, ...areaOf(zone.coordinates) });
    setEditingZone(zone);
  };

  const updateZoneMutation = useMutation({
    mutationFn: async (values: { name: string; city: string } & ZoneArea) => {
      const saved = areaOf(editingZone.coordinates);
      const hasArea = values.centerLat != null && values.centerLng != null;
      // Left alone, the saved outline is kept exactly as it is
      const areaChanged =
        hasArea &&
        (!saved || (['centerLat', 'centerLng', 'radiusKm'] as const).some((key) => values[key] !== saved[key]));
      return api.put(`/zones/${editingZone.id}`, {
        name: values.name,
        city: values.city,
        ...(areaChanged && { coordinates: cornersOf(values) }),
      });
    },
    onSuccess: () => {
      message.success('Zone saved');
      setEditingZone(null);
      queryClient.invalidateQueries({ queryKey: ['zones'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not save the zone.')),
  });

  const deleteZoneMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/zones/${id}`),
    onSuccess: () => {
      message.success('Zone deleted');
      queryClient.invalidateQueries({ queryKey: ['zones'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not delete zone.')),
  });

  const handleSaveCompany = async () => {
    const values = await companyForm.validateFields().catch(() => null);
    if (!values) return;
    saveConfigMutation.mutate({
      company: {
        ...values,
        logoDataUrl,
      },
    });
  };

  const handleSaveFinance = async () => {
    const values = await financeForm.validateFields().catch(() => null);
    if (!values) return;
    const milestoneSum = milestones.reduce((sum, m) => sum + Number(m.pct || 0), 0);
    if (milestones.length > 0 && Math.abs(milestoneSum - 100) > 0.01) {
      message.error(`Payment milestones must sum to 100% (currently ${milestoneSum}%).`);
      return;
    }
    const { petrolRatePerKm, ...financeValues } = values;
    saveConfigMutation.mutate({
      petrolRatePerKm,
      finance: {
        ...financeValues,
        paymentMilestones: milestones,
        subsidySlabs,
      },
    });
  };

  const handleSavePayrollAndSla = async () => {
    const values = await payrollSlaForm.validateFields().catch(() => null);
    if (!values) return;
    saveConfigMutation.mutate({
      payroll: {
        halfDayCredit: values.halfDayCredit,
        paidLeaveDaysPerMonth: values.paidLeaveDaysPerMonth,
        weekendWorkMultiplier: values.weekendWorkMultiplier,
      },
      sla: {
        escalation2DayEnabled: values.escalation2DayEnabled,
        escalation4DayEnabled: values.escalation4DayEnabled,
        stageLimits: values.stageLimits,
      },
    });
  };

  const handleLogoUpload = (file: File) => {
    if (file.size > 512 * 1024) {
      message.error('Logo must be 512 KB or smaller.');
      return Upload.LIST_IGNORE;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
        markDirty('company');
      }
    };
    reader.readAsDataURL(file);
    return false;
  };

  const missingCompanyCount = REQUIRED_COMPANY_KEYS.filter(
    (key) => !String(configData?.company?.[key] ?? '').trim()
  ).length;

  const milestoneSum = milestones.reduce((sum, m) => sum + Number(m.pct || 0), 0);

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'Settings'],
      title: 'System Settings',
    },
    []
  );

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          System Settings
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Configure company identity, GST rates, subsidy handling, payment milestones, payroll rules, stage SLAs, and zones
        </p>
      </div>

      {configData && missingCompanyCount > 0 && (
        <Alert
          type="warning"
          showIcon
          message="Company & bank details incomplete"
          description={`Complete all ${missingCompanyCount} missing company, GSTIN/PAN, bank, and UPI fields before closing deals or issuing invoices.`}
        />
      )}

      <LoadError queries={[configQuery, zonesQuery]} message="The settings could not be loaded" />

      {/* Never an empty form: saving it would wipe the settings */}
      <Card loading={isLoading} failed={configQuery.isLoadingError}>
        <Tabs
          defaultActiveKey="company"
          items={[
            {
              key: 'company',
              label: (
                <span className="flex items-center gap-1.5">
                  <Building2 size={14} /> Company &amp; Bank
                </span>
              ),
              // Drawn at once: the saved values are filled in before anybody opens this tab
              forceRender: true,
              children: (
                <>
                <Form form={companyForm} layout="vertical" onValuesChange={() => markDirty('company')} disabled={!isAdmin} className="pt-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Form.Item name="name" label="Legal Company Name" rules={[{ required: true }]}>
                      <Input placeholder="e.g. Sungrid Energy Pvt. Ltd." />
                    </Form.Item>
                    <Form.Item name="gstin" label="GSTIN" normalize={upperCase} rules={[{ required: true }, formatRule('gstin')]}>
                      <Input placeholder="27AABCS1429B1ZS" className="uppercase font-mono" />
                    </Form.Item>
                    <Form.Item name="pan" label="PAN" normalize={upperCase} rules={[{ required: true }, formatRule('pan')]}>
                      <Input placeholder="AABCS1429B" className="uppercase font-mono" />
                    </Form.Item>
                    <Form.Item name="phone" label="Contact Phone" rules={[{ required: true }, formatRule('phone')]}>
                      <Input placeholder="+91 98765 43210" />
                    </Form.Item>
                    <Form.Item name="email" label="Billing Email" rules={[{ required: true, type: 'email' }]}>
                      <Input placeholder="billing@company.in" />
                    </Form.Item>
                    <Form.Item name="upiId" label="Company UPI ID" rules={[{ required: true }, formatRule('upiId')]}>
                      <Input placeholder="company@icici" className="font-mono" />
                    </Form.Item>
                    <Form.Item name="bankName" label="Bank Name" rules={[{ required: true }]}>
                      <Input placeholder="HDFC Bank / SBI" />
                    </Form.Item>
                    <Form.Item name="accountNo" label="Account Number" rules={[{ required: true }, formatRule('accountNo')]}>
                      <Input placeholder="Account number" className="font-mono" />
                    </Form.Item>
                    <Form.Item name="ifsc" label="IFSC Code" normalize={upperCase} rules={[{ required: true }, formatRule('ifsc')]}>
                      <Input placeholder="HDFC0001234" className="uppercase font-mono" />
                    </Form.Item>
                    <Form.Item name="address" label="Registered Office Address" rules={[{ required: true }]} className="md:col-span-2">
                      <Input.TextArea rows={2} placeholder="Full billing address printed on invoices & agreements" />
                    </Form.Item>
                  </div>

                  <div className="mt-2 p-4 rounded-[10px] border border-[rgba(0,0,0,0.08)] flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      {logoDataUrl ? (
                        <img
                          src={logoDataUrl}
                          alt="Company Logo"
                          className="h-12 w-auto max-w-[160px] object-contain rounded border border-[rgba(0,0,0,0.08)] p-1 bg-white"
                        />
                      ) : (
                        <div className="h-12 w-24 rounded border border-dashed border-[rgba(0,0,0,0.2)] flex items-center justify-center text-[11px] text-[#86868B]">
                          No logo
                        </div>
                      )}
                      <div>
                        <div className="text-[13px] font-medium">Company Logo (Optional)</div>
                        <div className="text-[12px] text-[#6E6E73]">PNG/JPG up to 512 KB</div>
                      </div>
                    </div>
                    {isAdmin && (
                      <div className="flex items-center gap-2">
                        <Upload accept="image/*" showUploadList={false} beforeUpload={handleLogoUpload}>
                          <Button variant="secondary" size="compact" icon={<UploadIcon size={14} />}>
                            Upload Logo
                          </Button>
                        </Upload>
                        {logoDataUrl && (
                          <Button variant="ghost" size="compact" onClick={() => { setLogoDataUrl(''); markDirty('company'); }}>
                            Clear
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="mt-5 flex justify-end">
                      <Button
                        variant="primary"
                        loading={saveConfigMutation.isPending}
                        icon={<Save size={14} />}
                        onClick={handleSaveCompany}
                      >
                        Save Company &amp; Bank Details
                      </Button>
                    </div>
                  )}
                </Form>
                <div className="mt-6 pt-5 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
                  <OfficeLocationForm
                    office={configData?.office}
                    disabled={!isAdmin}
                    saving={saveConfigMutation.isPending}
                    onSave={(office) => saveConfigMutation.mutate({ office })}
                  />
                </div>
                </>
              ),
            },
            {
              key: 'finance',
              label: (
                <span className="flex items-center gap-1.5">
                  <Receipt size={14} /> GST, Subsidies &amp; Billing
                </span>
              ),
              forceRender: true,
              children: (
                <Form form={financeForm} layout="vertical" onValuesChange={() => markDirty('finance')} disabled={!isAdmin} className="pt-2 space-y-6">
                  <div>
                    <h3 className="text-[14px] font-semibold mb-3">Per-Item GST Rates (%)</h3>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      <Form.Item name="gstPanelPct" label="Solar Panels %" rules={[{ required: true }]}>
                        <InputNumber min={0} max={28} className="w-full" />
                      </Form.Item>
                      <Form.Item name="gstInverterPct" label="Inverter %" rules={[{ required: true }]}>
                        <InputNumber min={0} max={28} className="w-full" />
                      </Form.Item>
                      <Form.Item name="gstStructurePct" label="Mounting Structure %" rules={[{ required: true }]}>
                        <InputNumber min={0} max={28} className="w-full" />
                      </Form.Item>
                      <Form.Item name="gstCablePct" label="Cables &amp; BoS %" rules={[{ required: true }]}>
                        <InputNumber min={0} max={28} className="w-full" />
                      </Form.Item>
                      <Form.Item name="gstInstallPct" label="Installation &amp; Services %" rules={[{ required: true }]}>
                        <InputNumber min={0} max={28} className="w-full" />
                      </Form.Item>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[rgba(0,0,0,0.06)] pt-4">
                    <Form.Item
                      name="deductSubsidyOnInvoice"
                      label="Deduct Subsidy From Invoice"
                      valuePropName="checked"
                      extra="On: customer invoice nets off subsidy. Off: customer pays gross invoice and receives subsidy directly."
                    >
                      <Switch />
                    </Form.Item>
                    <Form.Item name="invoiceDueDays" label="Invoice Payment Due (Days)" rules={[{ required: true }]}>
                      <InputNumber min={1} max={180} className="w-full" />
                    </Form.Item>
                    <Form.Item
                      name="installDays"
                      label="Installation Time (Days)"
                      rules={[{ required: true }]}
                      extra="Printed on each new agreement as the time to finish the installation."
                    >
                      <InputNumber min={1} max={365} className="w-full" />
                    </Form.Item>
                    <Form.Item name="petrolRatePerKm" label="Petrol Allowance (₹ / km)" rules={[{ required: true }]}>
                      <InputNumber min={1} max={100} step={0.5} className="w-full" />
                    </Form.Item>
                  </div>

                  <div className="border-t border-[rgba(0,0,0,0.06)] pt-4">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-[14px] font-semibold m-0">Payment Milestones</h3>
                        <span className="text-[12px] text-[#6E6E73]">
                          Printed on customer agreements. Total must equal 100% (currently {milestoneSum}%).
                        </span>
                      </div>
                      {isAdmin && (
                        <Button
                          variant="secondary"
                          size="compact"
                          icon={<Plus size={13} />}
                          onClick={() => editMilestones((prev) => [...prev, { label: 'New Milestone', pct: 0 }])}
                        >
                          Add Milestone
                        </Button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {milestones.map((m, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <Input
                            value={m.label}
                            disabled={!isAdmin}
                            placeholder="Milestone name"
                            onChange={(e) =>
                              editMilestones((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                              )
                            }
                          />
                          <InputNumber
                            min={0}
                            max={100}
                            disabled={!isAdmin}
                            value={m.pct}
                            suffix="%"
                            className="w-32 shrink-0"
                            onChange={(val) =>
                              editMilestones((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, pct: Number(val || 0) } : item))
                              )
                            }
                          />
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove milestone"
                              onClick={() => editMilestones((prev) => prev.filter((_, i) => i !== idx))}
                              icon={<Trash2 size={14} className="text-[#B91C1C]" />}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[rgba(0,0,0,0.06)] pt-4">
                    <div className="flex items-center justify-between mb-3">
                      <div>
                        <h3 className="text-[14px] font-semibold m-0">Subsidy Slab Rules</h3>
                        <span className="text-[12px] text-[#6E6E73]">
                          Editable PM Surya Ghar &amp; State subsidy calculation brackets
                        </span>
                      </div>
                      {isAdmin && (
                        <Button
                          variant="secondary"
                          size="compact"
                          icon={<Plus size={13} />}
                          onClick={() =>
                            editSlabs((prev) => [
                              ...prev,
                              {
                                id: `slab-${Date.now()}`,
                                scheme: 'PM_SURYA_GHAR',
                                label: 'New Bracket',
                                minKw: 0,
                                maxKw: 3,
                                ratePerKw: 0,
                                flatAmount: null,
                                maxCap: null,
                              },
                            ])
                          }
                        >
                          Add Slab
                        </Button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {subsidySlabs.map((slab, idx) => (
                        <div
                          key={slab.id || idx}
                          className="grid grid-cols-2 md:grid-cols-6 xl:grid-cols-10 gap-2 items-center p-2.5 rounded-[8px] border border-[rgba(0,0,0,0.07)]"
                        >
                          <Select
                            className="md:col-span-3 xl:col-span-2"
                            value={slab.scheme}
                            disabled={!isAdmin}
                            onChange={(v) =>
                              editSlabs((prev) => prev.map((s, i) => (i === idx ? { ...s, scheme: v } : s)))
                            }
                            options={[
                              { value: 'PM_SURYA_GHAR', label: 'PM Surya Ghar' },
                              { value: 'CM_SCHEME', label: 'State Scheme' },
                            ]}
                          />
                          <Input
                            className="md:col-span-3 xl:col-span-2"
                            value={slab.label}
                            disabled={!isAdmin}
                            placeholder="Label"
                            onChange={(e) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, label: e.target.value } : s))
                              )
                            }
                          />
                          <InputNumber
                            value={slab.minKw}
                            disabled={!isAdmin}
                            placeholder="Min kW"
                            min={0}
                            className="w-full"
                            prefix="≥"
                            onChange={(v) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, minKw: Number(v || 0) } : s))
                              )
                            }
                          />
                          <InputNumber
                            value={slab.maxKw}
                            disabled={!isAdmin}
                            placeholder="Max kW"
                            min={0}
                            className="w-full"
                            prefix="≤"
                            onChange={(v) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, maxKw: v == null ? null : Number(v) } : s))
                              )
                            }
                          />
                          <InputNumber
                            value={slab.ratePerKw}
                            disabled={!isAdmin}
                            placeholder="₹/kW"
                            min={0}
                            className="w-full"
                            onChange={(v) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, ratePerKw: Number(v || 0) } : s))
                              )
                            }
                          />
                          <InputNumber
                            value={slab.flatAmount}
                            disabled={!isAdmin}
                            placeholder="Flat ₹"
                            min={0}
                            className="w-full"
                            onChange={(v) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, flatAmount: v == null ? null : Number(v) } : s))
                              )
                            }
                          />
                          <InputNumber
                            value={slab.maxCap}
                            disabled={!isAdmin}
                            placeholder="Cap ₹"
                            min={0}
                            className="w-full"
                            onChange={(v) =>
                              editSlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, maxCap: v == null ? null : Number(v) } : s))
                              )
                            }
                          />
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove slab"
                              onClick={() => editSlabs((prev) => prev.filter((_, i) => i !== idx))}
                              icon={<Trash2 size={14} className="text-[#B91C1C]" />}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {isAdmin && (
                    <div className="flex justify-end">
                      <Button
                        variant="primary"
                        loading={saveConfigMutation.isPending}
                        icon={<Save size={14} />}
                        onClick={handleSaveFinance}
                      >
                        Save Taxes, Subsidies &amp; Billing
                      </Button>
                    </div>
                  )}
                </Form>
              ),
            },
            {
              key: 'payroll-sla',
              label: (
                <span className="flex items-center gap-1.5">
                  <CalendarClock size={14} /> Payroll, SLA &amp; Channels
                </span>
              ),
              forceRender: true,
              children: (
                <Form form={payrollSlaForm} layout="vertical" onValuesChange={() => markDirty('payroll')} disabled={!isAdmin} className="pt-2 space-y-6">
                  <div>
                    <h3 className="text-[14px] font-semibold mb-3 flex items-center gap-2">
                      <Coins size={15} /> Payroll Rules
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <Form.Item name="halfDayCredit" label="Half-Day Credit (0 to 1)">
                        <InputNumber min={0} max={1} step={0.1} className="w-full" />
                      </Form.Item>
                      <Form.Item name="paidLeaveDaysPerMonth" label="Paid Leave Days / Month">
                        <InputNumber min={0} max={15} step={0.5} className="w-full" />
                      </Form.Item>
                      <Form.Item name="weekendWorkMultiplier" label="Weekend / Holiday Work Multiplier">
                        <InputNumber min={0} max={3} step={0.25} className="w-full" />
                      </Form.Item>
                    </div>
                  </div>

                  <div className="border-t border-[rgba(0,0,0,0.06)] pt-4">
                    <h3 className="text-[14px] font-semibold mb-3">Stage SLA Thresholds (Days)</h3>
                    <div className="space-y-3">
                      {(Object.keys(STAGE_LABELS) as Array<keyof typeof STAGE_LABELS>).map((stage) => (
                        <div
                          key={stage}
                          className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center p-3 rounded-[8px] border border-[rgba(0,0,0,0.07)]"
                        >
                          <div className="text-[13px] font-medium">{STAGE_LABELS[stage]}</div>
                          <Form.Item name={['stageLimits', stage, 'warningDays']} label="Warning After (Days)" className="mb-0">
                            <InputNumber min={1} max={90} className="w-full" />
                          </Form.Item>
                          <Form.Item name={['stageLimits', stage, 'criticalDays']} label="Critical After (Days)" className="mb-0">
                            <InputNumber min={1} max={120} className="w-full" />
                          </Form.Item>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                      <Form.Item
                        name="escalation2DayEnabled"
                        label="2-Day Escalation Alerts (Warning)"
                        valuePropName="checked"
                        extra="Tasks 2 days late, and customers with no progress for 2 days, are raised to the manager."
                      >
                        <Switch />
                      </Form.Item>
                      <Form.Item
                        name="escalation4DayEnabled"
                        label="4-Day Escalation Alerts (Critical)"
                        valuePropName="checked"
                        extra="Tasks 4 days late are raised again, as critical."
                      >
                        <Switch />
                      </Form.Item>
                    </div>
                  </div>

                  <div className="border-t border-[rgba(0,0,0,0.06)] pt-4 flex flex-wrap gap-4 items-center justify-between">
                    <div className="space-y-1">
                      <div className="text-[13.5px] font-medium flex items-center gap-2">
                        WhatsApp &amp; Email Dispatch <Badge variant="neutral">Coming soon</Badge>
                      </div>
                      <div className="text-[12px] text-[#6E6E73]">
                        External WhatsApp/Email automation is paused; in-app notifications &amp; manual status tracking remain active.
                      </div>
                    </div>
                    {isAdmin && (
                      <Button
                        variant="primary"
                        loading={saveConfigMutation.isPending}
                        icon={<Save size={14} />}
                        onClick={handleSavePayrollAndSla}
                      >
                        Save Payroll &amp; SLA Rules
                      </Button>
                    )}
                  </div>
                </Form>
              ),
            },
            {
              key: 'zones',
              label: (
                <span className="flex items-center gap-1.5">
                  <MapPin size={14} /> Geofence Zones
                </span>
              ),
              children: (
                <div className="space-y-5 pt-2">
                  {isAdmin && (
                    <Form
                      form={zoneForm}
                      layout="inline"
                      onFinish={(vals) => createZoneMutation.mutate(vals)}
                      className="flex flex-wrap gap-2"
                    >
                      <Form.Item name="name" rules={[{ required: true, message: 'Zone name' }]}>
                        <Input placeholder="Zone name (e.g. Pune West)" />
                      </Form.Item>
                      <Form.Item name="city" rules={[{ required: true, whitespace: true, message: 'City' }]}>
                        <Input placeholder="City" />
                      </Form.Item>
                      <Form.Item name="centerLat" rules={[{ required: true, message: 'Lat' }]}>
                        <InputNumber placeholder="Center Lat" step={0.01} min={-90} max={90} />
                      </Form.Item>
                      <Form.Item name="centerLng" rules={[{ required: true, message: 'Lng' }]}>
                        <InputNumber placeholder="Center Lng" step={0.01} min={-180} max={180} />
                      </Form.Item>
                      <Form.Item name="radiusKm" initialValue={5}>
                        <InputNumber min={1} max={100} suffix="km" />
                      </Form.Item>
                      <Button
                        variant="primary"
                        type="submit"
                        loading={createZoneMutation.isPending}
                        icon={<CheckCircle2 size={14} />}
                      >
                        Add Zone
                      </Button>
                    </Form>
                  )}

                  {zones.length === 0 && !zonesLoading && !zonesQuery.isLoadingError ? (
                    <EmptyState title="No zones configured" description="Create geographic zones for salesperson assignment." />
                  ) : (
                    <DataTable
                      rowKey="id"
                      loading={zonesLoading}
                      failed={zonesQuery.isLoadingError}
                      dataSource={zones}
                      columns={[
                        { title: 'Zone Name', dataIndex: 'name', key: 'name' },
                        { title: 'City', dataIndex: 'city', key: 'city', render: (v: string) => v || '—' },
                        {
                          title: 'Area',
                          key: 'area',
                          render: (_: any, r: any) => {
                            const area = areaOf(r.coordinates);
                            return area ? (
                              <span className="tabular-nums">{area.centerLat}, {area.centerLng} · {area.radiusKm} km</span>
                            ) : (
                              <Badge variant="warning">Not set</Badge>
                            );
                          },
                        },
                        {
                          title: 'Active Salespersons',
                          dataIndex: 'salespersonCount',
                          key: 'salespersonCount',
                          render: (v: number) => <span className="tabular-nums font-medium">{v ?? 0}</span>,
                        },
                        {
                          title: 'Actions',
                          key: 'actions',
                          render: (_: any, r: any) =>
                            isAdmin ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Edit zone ${r.name}`}
                                  onClick={() => openZoneEditor(r)}
                                  icon={<Pencil size={14} />}
                                />
                                <Popconfirm
                                  title={`Delete zone ${r.name}?`}
                                  description="This cannot be undone."
                                  okText="Delete"
                                  onConfirm={() => deleteZoneMutation.mutate(r.id)}
                                >
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Delete zone ${r.name}`}
                                    loading={deleteZoneMutation.isPending && deleteZoneMutation.variables === r.id}
                                    icon={<Trash2 size={14} className="text-[#B91C1C]" />}
                                  />
                                </Popconfirm>
                              </div>
                            ) : null,
                        },
                      ]}
                    />
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <Modal
        title={`Edit zone${editingZone ? ` — ${editingZone.name}` : ''}`}
        open={!!editingZone}
        onCancel={() => setEditingZone(null)}
        footer={null}
        width={480}
        forceRender
      >
        <Form form={editZoneForm} layout="vertical" requiredMark={false} onFinish={(vals) => updateZoneMutation.mutate(vals)}>
          <div className="grid grid-cols-2 gap-x-3">
            <Form.Item name="name" label="Zone name" rules={[{ required: true, whitespace: true, message: 'Enter the zone name' }]}>
              <Input />
            </Form.Item>
            <Form.Item name="city" label="City" rules={[{ required: true, whitespace: true, message: 'Enter the city' }]}>
              <Input />
            </Form.Item>
            {(['centerLat', 'centerLng'] as const).map((key) => {
              const isLat = key === 'centerLat';
              const other = isLat ? 'centerLng' : 'centerLat';
              return (
                <Form.Item
                  key={key}
                  name={key}
                  label={isLat ? 'Center latitude' : 'Center longitude'}
                  dependencies={[other]}
                  rules={[
                    ({ getFieldValue }) => ({
                      // A zone may stay without an area, but half a centre is a mistake
                      required: getFieldValue(other) != null || !!areaOf(editingZone?.coordinates),
                      message: `Enter the ${isLat ? 'latitude' : 'longitude'}`,
                    }),
                  ]}
                >
                  <InputNumber className="!w-full" step={0.01} min={isLat ? -90 : -180} max={isLat ? 90 : 180} placeholder={isLat ? 'e.g. 28.61' : 'e.g. 77.21'} />
                </Form.Item>
              );
            })}
          </div>
          <Form.Item name="radiusKm" label="Distance from the center to each side" rules={[{ required: true, message: 'Enter a distance' }]}>
            <InputNumber min={1} max={100} suffix="km" />
          </Form.Item>
          <div className="flex justify-end gap-2 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
            <Button variant="secondary" onClick={() => setEditingZone(null)} disabled={updateZoneMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={updateZoneMutation.isPending}>
              Save Zone
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default SystemSettings;
