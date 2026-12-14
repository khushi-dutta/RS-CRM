import React, { useEffect, useState } from 'react';
import {
  Alert,
  Form,
  Input,
  InputNumber,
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
  Plus,
  Receipt,
  Save,
  Trash2,
  Upload as UploadIcon,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Badge, Button, Card, DataTable, EmptyState, usePageHeader } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';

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

interface StageSlaLimit {
  warningDays: number;
  criticalDays: number;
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

const STAGE_LABELS: Record<'DOCUMENTS' | 'SURVEY' | 'MATERIAL' | 'INSTALLATION' | 'PAYMENT', string> = {
  DOCUMENTS: 'Documents Verification',
  SURVEY: 'Site Survey',
  MATERIAL: 'Material Dispatch',
  INSTALLATION: 'Installation & Commissioning',
  PAYMENT: 'Payment Collection',
};

const SystemSettings: React.FC = () => {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'ADMIN';
  const queryClient = useQueryClient();

  const [companyForm] = Form.useForm();
  const [financeForm] = Form.useForm();
  const [payrollSlaForm] = Form.useForm();
  const [zoneForm] = Form.useForm();

  const [logoDataUrl, setLogoDataUrl] = useState<string>('');
  const [subsidySlabs, setSubsidySlabs] = useState<SubsidySlabRule[]>([]);
  const [milestones, setMilestones] = useState<PaymentMilestoneConfig[]>([]);

  const { data: configData, isLoading } = useQuery({
    queryKey: ['admin-config'],
    queryFn: async () => {
      const res = await api.get('/admin/config');
      return res.data?.data;
    },
  });

  const { data: zones = [], isLoading: zonesLoading } = useQuery({
    queryKey: ['zones'],
    queryFn: async () => {
      const res = await api.get('/zones');
      return res.data?.data || [];
    },
  });

  useEffect(() => {
    if (!configData) return;
    if (configData.company) {
      companyForm.setFieldsValue(configData.company);
      setLogoDataUrl(configData.company.logoDataUrl || '');
    }
    if (configData.finance) {
      financeForm.setFieldsValue({
        gstPanelPct: configData.finance.gstPanelPct,
        gstInverterPct: configData.finance.gstInverterPct,
        gstStructurePct: configData.finance.gstStructurePct,
        gstCablePct: configData.finance.gstCablePct,
        gstInstallPct: configData.finance.gstInstallPct,
        deductSubsidyOnInvoice: configData.finance.deductSubsidyOnInvoice,
        invoiceDueDays: configData.finance.invoiceDueDays,
        petrolRatePerKm: configData.petrolRatePerKm ?? 8,
      });
      setSubsidySlabs(Array.isArray(configData.finance.subsidySlabs) ? configData.finance.subsidySlabs : []);
      setMilestones(Array.isArray(configData.finance.paymentMilestones) ? configData.finance.paymentMilestones : []);
    }
    if (configData.payroll || configData.sla) {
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
    onSuccess: () => {
      message.success('System settings saved');
      queryClient.invalidateQueries({ queryKey: ['admin-config'] });
      queryClient.invalidateQueries({ queryKey: ['subsidy-slabs'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not save system settings.')),
  });

  const createZoneMutation = useMutation({
    mutationFn: async (values: { name: string; city?: string; centerLat: number; centerLng: number; radiusKm: number }) => {
      const dLat = (values.radiusKm || 5) / 111;
      const dLng = (values.radiusKm || 5) / 111;
      const lat = Number(values.centerLat);
      const lng = Number(values.centerLng);
      const coordinates = [
        [lat + dLat, lng - dLng],
        [lat + dLat, lng + dLng],
        [lat - dLat, lng + dLng],
        [lat - dLat, lng - dLng],
      ];
      return api.post('/zones', {
        name: values.name,
        city: values.city,
        coordinates,
      });
    },
    onSuccess: () => {
      message.success('Geofence zone created');
      zoneForm.resetFields();
      queryClient.invalidateQueries({ queryKey: ['zones'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not create zone.')),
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
    const values = await companyForm.validateFields();
    await saveConfigMutation.mutateAsync({
      company: {
        ...values,
        logoDataUrl,
      },
    });
  };

  const handleSaveFinance = async () => {
    const values = await financeForm.validateFields();
    const milestoneSum = milestones.reduce((sum, m) => sum + Number(m.pct || 0), 0);
    if (milestones.length > 0 && Math.abs(milestoneSum - 100) > 0.01) {
      message.error(`Payment milestones must sum to 100% (currently ${milestoneSum}%).`);
      return;
    }
    const { petrolRatePerKm, ...financeValues } = values;
    await saveConfigMutation.mutateAsync({
      petrolRatePerKm,
      finance: {
        ...financeValues,
        paymentMilestones: milestones,
        subsidySlabs,
      },
    });
  };

  const handleSavePayrollAndSla = async () => {
    const values = await payrollSlaForm.validateFields();
    await saveConfigMutation.mutateAsync({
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

      {missingCompanyCount > 0 && (
        <Alert
          type="warning"
          showIcon
          message="Company & bank details incomplete"
          description={`Complete all ${missingCompanyCount} missing company, GSTIN/PAN, bank, and UPI fields before closing deals or issuing invoices.`}
        />
      )}

      <Card loading={isLoading}>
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
              children: (
                <Form form={companyForm} layout="vertical" disabled={!isAdmin} className="pt-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Form.Item name="name" label="Legal Company Name" rules={[{ required: true }]}>
                      <Input placeholder="e.g. Sungrid Energy Pvt. Ltd." />
                    </Form.Item>
                    <Form.Item name="gstin" label="GSTIN" rules={[{ required: true }]}>
                      <Input placeholder="27AABCS1429B1ZS" className="uppercase font-mono" />
                    </Form.Item>
                    <Form.Item name="pan" label="PAN" rules={[{ required: true }]}>
                      <Input placeholder="AABCS1429B" className="uppercase font-mono" />
                    </Form.Item>
                    <Form.Item name="phone" label="Contact Phone" rules={[{ required: true }]}>
                      <Input placeholder="+91 98765 43210" />
                    </Form.Item>
                    <Form.Item name="email" label="Billing Email" rules={[{ required: true, type: 'email' }]}>
                      <Input placeholder="billing@company.in" />
                    </Form.Item>
                    <Form.Item name="upiId" label="Company UPI ID" rules={[{ required: true }]}>
                      <Input placeholder="company@icici" className="font-mono" />
                    </Form.Item>
                    <Form.Item name="bankName" label="Bank Name" rules={[{ required: true }]}>
                      <Input placeholder="HDFC Bank / SBI" />
                    </Form.Item>
                    <Form.Item name="accountNo" label="Account Number" rules={[{ required: true }]}>
                      <Input placeholder="Account number" className="font-mono" />
                    </Form.Item>
                    <Form.Item name="ifsc" label="IFSC Code" rules={[{ required: true }]}>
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
                          <Button variant="ghost" size="compact" onClick={() => setLogoDataUrl('')}>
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
              ),
            },
            {
              key: 'finance',
              label: (
                <span className="flex items-center gap-1.5">
                  <Receipt size={14} /> GST, Subsidies &amp; Billing
                </span>
              ),
              children: (
                <Form form={financeForm} layout="vertical" disabled={!isAdmin} className="pt-2 space-y-6">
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
                          onClick={() => setMilestones((prev) => [...prev, { label: 'New Milestone', pct: 0 }])}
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
                              setMilestones((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                              )
                            }
                          />
                          <InputNumber
                            min={0}
                            max={100}
                            disabled={!isAdmin}
                            value={m.pct}
                            addonAfter="%"
                            className="w-32 shrink-0"
                            onChange={(val) =>
                              setMilestones((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, pct: Number(val || 0) } : item))
                              )
                            }
                          />
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove milestone"
                              onClick={() => setMilestones((prev) => prev.filter((_, i) => i !== idx))}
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
                            setSubsidySlabs((prev) => [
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
                          className="grid grid-cols-2 md:grid-cols-8 gap-2 items-center p-2.5 rounded-[8px] border border-[rgba(0,0,0,0.07)]"
                        >
                          <Select
                            value={slab.scheme}
                            disabled={!isAdmin}
                            onChange={(v) =>
                              setSubsidySlabs((prev) => prev.map((s, i) => (i === idx ? { ...s, scheme: v } : s)))
                            }
                            options={[
                              { value: 'PM_SURYA_GHAR', label: 'PM Surya Ghar' },
                              { value: 'CM_SCHEME', label: 'State Scheme' },
                            ]}
                          />
                          <Input
                            value={slab.label}
                            disabled={!isAdmin}
                            placeholder="Label"
                            onChange={(e) =>
                              setSubsidySlabs((prev) =>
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
                            addonBefore="≥"
                            onChange={(v) =>
                              setSubsidySlabs((prev) =>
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
                            addonBefore="≤"
                            onChange={(v) =>
                              setSubsidySlabs((prev) =>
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
                              setSubsidySlabs((prev) =>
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
                              setSubsidySlabs((prev) =>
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
                              setSubsidySlabs((prev) =>
                                prev.map((s, i) => (i === idx ? { ...s, maxCap: v == null ? null : Number(v) } : s))
                              )
                            }
                          />
                          {isAdmin && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label="Remove slab"
                              onClick={() => setSubsidySlabs((prev) => prev.filter((_, i) => i !== idx))}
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
              children: (
                <Form form={payrollSlaForm} layout="vertical" disabled={!isAdmin} className="pt-2 space-y-6">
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
                      <Form.Item name="escalation2DayEnabled" label="In-App Escalation Alerts (Warning)" valuePropName="checked">
                        <Switch />
                      </Form.Item>
                      <Form.Item name="escalation4DayEnabled" label="Management Escalation Alerts (Critical)" valuePropName="checked">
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
                      <Form.Item name="city">
                        <Input placeholder="City" />
                      </Form.Item>
                      <Form.Item name="centerLat" rules={[{ required: true, message: 'Lat' }]}>
                        <InputNumber placeholder="Center Lat" step={0.01} />
                      </Form.Item>
                      <Form.Item name="centerLng" rules={[{ required: true, message: 'Lng' }]}>
                        <InputNumber placeholder="Center Lng" step={0.01} />
                      </Form.Item>
                      <Form.Item name="radiusKm" initialValue={5}>
                        <InputNumber min={1} max={100} addonAfter="km" />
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

                  {zones.length === 0 && !zonesLoading ? (
                    <EmptyState title="No zones configured" description="Create geographic zones for salesperson assignment." />
                  ) : (
                    <DataTable
                      rowKey="id"
                      loading={zonesLoading}
                      dataSource={zones}
                      columns={[
                        { title: 'Zone Name', dataIndex: 'name', key: 'name' },
                        { title: 'City', dataIndex: 'city', key: 'city', render: (v: string) => v || '—' },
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
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label="Delete zone"
                                loading={deleteZoneMutation.isPending}
                                onClick={() => deleteZoneMutation.mutate(r.id)}
                                icon={<Trash2 size={14} className="text-[#B91C1C]" />}
                              />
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
    </div>
  );
};

export default SystemSettings;
