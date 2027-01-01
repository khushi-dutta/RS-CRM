import React, { useEffect, useState } from 'react';
import { Alert, AutoComplete, Col, Divider, Input, InputNumber, Result, Row, Select, Spin, Switch, message } from 'antd';
import { Camera, Plus, Trash2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { splitInverterModel } from '@slar-crm/shared';
import { api } from '../../lib/api';
import { errorText, fileProblem, uploadCustomerFiles } from '../../lib/documents';
import { clearDraft, readDraft, saveDraft } from '../../lib/draft';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import dayjs from 'dayjs';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Stepper, StickyStepFooter } from '../../components/ui/Stepper';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const ROOF_TYPES = [
  { value: 'FLAT_RCC', label: 'Flat RCC' },
  { value: 'SLOPING_TIN', label: 'Sloping Tin Shed' },
  { value: 'TILED', label: 'Tiled Roof' },
];
const ROOF_CONDITIONS = [
  { value: 'NEW', label: 'New (under 2 years)' },
  { value: 'GOOD', label: 'Good (2-10 years)' },
  { value: 'NEEDS_REPAIR', label: 'Needs Repair' },
];
const CATEGORIES = [
  { value: 'PANEL', label: 'Panel' },
  { value: 'INVERTER', label: 'Inverter' },
  { value: 'STRUCTURE', label: 'Structure' },
  { value: 'CABLE', label: 'Cable' },
  { value: 'ACCESSORY', label: 'Accessory' },
  { value: 'OTHER', label: 'Other' },
];
const STEPS = [
  { title: 'Roof Details' },
  { title: 'System Sizing' },
  { title: 'Bill of Materials' },
  { title: 'Notes & Photos' },
];

type Part = { key: number; category: string; itemName: string; sku: string; quantity: number | null; unit: string };
let nextKey = 1;
const newPart = (part: Partial<Part> = {}): Part => ({
  category: 'OTHER',
  itemName: '',
  sku: '',
  quantity: 1,
  unit: 'pcs',
  ...part,
  key: nextKey++,
});

function initialForm({ survey, items, proposal, parts }: any) {
  const inverter = splitInverterModel(proposal?.inverterModel);
  const inverterName = [proposal?.inverterBrand, inverter.model].filter(Boolean).join(' ');
  const inStock = (model?: string) => parts.find((p: any) => p.sku.toLowerCase() === model?.trim().toLowerCase())?.sku || '';
  const sold = proposal
    ? [
        newPart({
          category: 'PANEL',
          itemName: [proposal.panelBrand, proposal.panelModel, `${proposal.panelWattage}W`].filter(Boolean).join(' '),
          sku: inStock(proposal.panelModel),
          quantity: proposal.panelCount,
        }),
        newPart({
          category: 'INVERTER',
          itemName: inverterName,
          sku: inStock(inverter.model),
          quantity: inverter.count,
        }),
      ]
    : [newPart()];
  const roof = survey?.roofDimensions || {};
  return {
    roofType: ROOF_TYPES.some((r) => r.value === survey?.roofType) ? survey.roofType : undefined,
    condition: roof.condition || 'GOOD',
    length: roof.length ?? null,
    width: roof.width ?? null,
    shadowArea: roof.shadowArea ?? 0,
    shadowAnalysis: survey?.shadowAnalysis || '',
    panelCount: survey?.panelCount || proposal?.panelCount || null,
    inverterCount: survey?.inverterCount || inverter.count,
    inverterModel: survey?.inverterModel || inverterName,
    structureDetails: survey?.structureDetails || '',
    cableLength: survey?.cableLength ?? null,
    earthingRequired: survey?.earthingRequired ?? true,
    specialNotes: survey?.specialNotes || '',
    items: items.length ? items.map((i: any) => newPart(i)) : sold,
  };
}

function problemOn(step: number, form: any): string | null {
  if (step === 0) {
    if (!form.roofType) return 'Please choose the roof type';
    if (!form.length || !form.width) return 'Please enter the length and width of the roof';
    if (form.shadowArea > form.length * form.width) return 'The shadow area cannot be larger than the roof';
  }
  if (step === 1) {
    if (!form.panelCount) return 'Please enter the number of panels';
    if (!form.inverterCount || !form.inverterModel.trim()) return 'Please enter the inverter';
  }
  if (step === 2) {
    if (!form.items.length) return 'Please add at least one part';
    if (form.items.some((i: Part) => !i.itemName.trim() || !i.sku.trim() || !i.quantity || !i.unit.trim()))
      return 'Please fill in the name, SKU, quantity and unit of every part';
    const skus = form.items.map((i: Part) => i.sku.trim().toLowerCase());
    if (new Set(skus).size < skus.length) return 'The same SKU is listed twice. Put the whole quantity on one line';
  }
  return null;
}

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block">
    <span className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">{label}</span>
    {children}
  </label>
);

const SiteSurveyForm: React.FC = () => {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<any>(null);
  const [photos, setPhotos] = useState<File[]>([]);
  const [draftFrom, setDraftFrom] = useState<string | null>(null);
  const draftName = `survey-${customerId}`;
  // The answers are kept on this device; photos cannot be
  useUnsavedChanges(photos.length > 0);

  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ['site-survey', customerId],
    queryFn: async () => (await api.get(`/site-surveys/${customerId}`)).data.data,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });

  usePageHeader(
    {
      breadcrumbs: ['Installation', 'Site Survey', data?.customer?.name || 'Form'],
      title: 'Site Survey',
      entityId: data?.customer?.customerCode,
    },
    [data?.customer?.name, data?.customer?.customerCode]
  );

  useEffect(() => {
    if (!data) return;
    const draft = readDraft<any>(draftName);
    if (draft && (data.stage === 'SURVEY' || data.stage === 'MATERIAL')) {
      setForm({ ...draft.value, items: draft.value.items.map((i: Part) => newPart(i)) });
      setDraftFrom(draft.savedAt);
    } else {
      setForm(initialForm(data));
    }
  }, [data, draftName]);

  const startOver = () => {
    clearDraft(draftName);
    setDraftFrom(null);
    setForm(initialForm(data));
    setStep(0);
  };

  const submit = useMutation({
    mutationFn: async () => {
      const { length, width, shadowArea, condition, items, ...rest } = form;
      if (photos.length) {
        await uploadCustomerFiles(customerId!, 'SITE_PHOTO', photos);
        setPhotos([]);
      }
      await api.post('/site-surveys', {
        ...rest,
        customerId,
        roofDimensions: { length, width, shadowArea, condition },
        items: items.map(({ category, itemName, sku, quantity, unit }: Part) => ({ category, itemName, sku, quantity, unit })),
      });
    },
    onSuccess: () => {
      clearDraft(draftName);
      message.success('Site survey saved. The warehouse has the parts list.');
      ['installation-my-customers', 'installation-route', 'customer'].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      );
      navigate('/installation/customers');
    },
    onError: (err) => message.error(errorText(err, 'The survey was not saved. Please try again.')),
  });

  if (error) {
    const missing = (error as any).response?.status === 404;
    return (
      <Result
        status={missing ? '404' : 'error'}
        title={missing ? 'Customer not found' : 'The survey could not be loaded'}
        subTitle={missing ? 'It does not exist, or it is not assigned to you.' : undefined}
        extra={
          missing ? (
            <Button variant="secondary" onClick={() => navigate('/installation/customers')}>My Customers</Button>
          ) : (
            <Button variant="primary" onClick={() => refetch()}>Try Again</Button>
          )
        }
      />
    );
  }
  if (isLoading || !data || !form) return <div className="p-20 text-center"><Spin size="large" /></div>;

  if (data.stage !== 'SURVEY' && data.stage !== 'MATERIAL') {
    return (
      <Result
        status="info"
        title={data.stage === 'DOCUMENTS' ? 'The documents are not approved yet' : 'The parts have already been dispatched'}
        subTitle={
          data.stage === 'DOCUMENTS'
            ? `The site survey of ${data.customer.name} can start once the documentation team is done.`
            : 'The survey can no longer be changed.'
        }
        extra={<Button variant="secondary" onClick={() => navigate('/installation/customers')}>My Customers</Button>}
      />
    );
  }

  const set = (changes: any) => {
    const next = { ...form, ...changes };
    setForm(next);
    saveDraft(draftName, next);
  };
  const setPart = (key: number, changes: Partial<Part>) =>
    set({ items: form.items.map((i: Part) => (i.key === key ? { ...i, ...changes } : i)) });
  const totalArea = (form.length || 0) * (form.width || 0);

  const goTo = (target: number) => {
    for (let i = step; i < target; i++) {
      const problem = problemOn(i, form);
      if (problem) {
        message.warning(problem);
        setStep(i);
        return;
      }
    }
    setStep(target);
  };
  const send = () => {
    const bad = [0, 1, 2].find((i) => problemOn(i, form));
    if (bad !== undefined) {
      message.warning(problemOn(bad, form));
      setStep(bad);
      return;
    }
    submit.mutate();
  };

  const addPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...photos, ...Array.from(e.target.files || [])];
    e.target.value = '';
    const problem = fileProblem(files);
    if (problem) message.error(problem);
    else setPhotos(files);
  };

  const stockOptions = data.parts.map((p: any) => ({
    value: p.sku,
    label: (
      <div className="flex justify-between gap-3">
        <span className="truncate">{p.sku} · {p.name}</span>
        <span className="text-[#6E6E73] tabular-nums">{p.quantity} {p.unit}</span>
      </div>
    ),
    search: `${p.sku} ${p.name}`.toLowerCase(),
  }));

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Site Survey — {data.customer.name}
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0 tabular-nums">
          {data.customer.customerCode} · {[data.customer.address, data.customer.city].filter(Boolean).join(', ')}
          {data.proposal && ` · Sold: ${data.proposal.systemSizeKw} kW, ${data.proposal.panelCount} panels`}
        </p>
      </div>

      {draftFrom && (
        <Alert
          type="warning"
          showIcon
          message={`These are your unsent answers from ${dayjs(draftFrom).format('D MMM, h:mm A')}. Add your photos again if you had chosen any.`}
          action={<Button variant="secondary" size="compact" onClick={startOver}>Start Over</Button>}
        />
      )}

      {data.stage === 'MATERIAL' && (
        <Alert type="info" showIcon message="This survey was already submitted. Edits remain open until the warehouse dispatches parts." />
      )}

      <Card>
        <Stepper steps={STEPS} current={step} onChange={goTo} />
      </Card>

      <Card noPadding>
        <div className="p-6 min-h-[360px]">
          {step === 0 && (
            <div className="space-y-5">
              <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Roof Information</h2>
              <Row gutter={[16, 14]}>
                <Col xs={24} sm={12}>
                  <Field label="Roof Type">
                    <Select className="w-full" placeholder="Choose roof type" value={form.roofType} options={ROOF_TYPES} onChange={(v) => set({ roofType: v })} />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="Roof Age / Condition">
                    <Select className="w-full" value={form.condition} options={ROOF_CONDITIONS} onChange={(v) => set({ condition: v })} />
                  </Field>
                </Col>
              </Row>
              <Divider className="my-2" />
              <Row gutter={[16, 14]}>
                <Col xs={12} sm={8}>
                  <Field label="Length (ft)">
                    <InputNumber className="w-full tabular-nums" min={1} value={form.length} onChange={(v) => set({ length: v })} />
                  </Field>
                </Col>
                <Col xs={12} sm={8}>
                  <Field label="Width (ft)">
                    <InputNumber className="w-full tabular-nums" min={1} value={form.width} onChange={(v) => set({ width: v })} />
                  </Field>
                </Col>
                <Col xs={24} sm={8}>
                  <Field label="Shadow Area (sq.ft)">
                    <InputNumber className="w-full tabular-nums" min={0} value={form.shadowArea} onChange={(v) => set({ shadowArea: v ?? 0 })} />
                  </Field>
                </Col>
              </Row>
              <div className="px-3.5 py-2.5 rounded-[8px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.06)] text-[13px] tabular-nums">
                Total area: <strong>{totalArea} sq.ft</strong> · Net usable area:{' '}
                <strong className="text-[#157F3D]">{Math.max(0, totalArea - form.shadowArea)} sq.ft</strong>
              </div>
              <Field label="Shadow Source (optional)">
                <Input
                  maxLength={500}
                  value={form.shadowAnalysis}
                  onChange={(e) => set({ shadowAnalysis: e.target.value })}
                  placeholder="e.g. Water tank on south parapet"
                />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Sizing & Placement</h2>
              <Row gutter={[16, 14]}>
                <Col xs={24} sm={12}>
                  <Field label={`Panel Count${data.proposal ? ` (Sold: ${data.proposal.panelCount})` : ''}`}>
                    <InputNumber className="w-full tabular-nums" min={1} precision={0} value={form.panelCount} onChange={(v) => set({ panelCount: v })} />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="String / Structure Details">
                    <Input maxLength={500} value={form.structureDetails} onChange={(e) => set({ structureDetails: e.target.value })} placeholder="e.g. 2 strings of 5 panels, 10° tilt" />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="Inverter Model">
                    <Input maxLength={200} value={form.inverterModel} onChange={(e) => set({ inverterModel: e.target.value })} />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="Number of Inverters">
                    <InputNumber className="w-full tabular-nums" min={1} precision={0} value={form.inverterCount} onChange={(v) => set({ inverterCount: v })} />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="Cable Length (m, optional)">
                    <InputNumber className="w-full tabular-nums" min={0} value={form.cableLength} onChange={(v) => set({ cableLength: v })} />
                  </Field>
                </Col>
                <Col xs={24} sm={12}>
                  <Field label="Earthing Kit Required">
                    <Switch checked={form.earthingRequired} onChange={(v) => set({ earthingRequired: v })} />
                  </Field>
                </Col>
              </Row>
              {data.proposal && form.panelCount && form.panelCount !== data.proposal.panelCount && (
                <Alert
                  type="warning"
                  showIcon
                  message={`The customer bought ${data.proposal.panelCount} panels. Notify the salesperson of this count delta since the invoice does not auto-adjust.`}
                />
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Bill of Materials</h2>
                  <p className="text-[12.5px] text-[#6E6E73] mt-0.5 mb-0">
                    Select SKUs from warehouse stock. Custom SKUs are flagged to warehouse as unstocked.
                  </p>
                </div>
                <Button variant="secondary" size="compact" icon={<Plus size={14} />} onClick={() => set({ items: [...form.items, newPart()] })}>
                  Add Item
                </Button>
              </div>

              {!form.items.length && <EmptyState title="No parts added" />}
              {form.items.map((item: Part) => {
                const unknown = item.sku.trim() && !data.parts.some((p: any) => p.sku.toLowerCase() === item.sku.trim().toLowerCase());
                return (
                  <div key={item.key} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-start border-b border-[rgba(0,0,0,0.07)] pb-3">
                    <div className="col-span-2 md:col-span-3">
                      <AutoComplete
                        className="w-full"
                        aria-label="SKU"
                        placeholder="SKU"
                        status={unknown ? 'warning' : undefined}
                        value={item.sku}
                        options={stockOptions}
                        popupMatchSelectWidth={360}
                        filterOption={(text, option: any) => option.search.includes(text.trim().toLowerCase())}
                        onChange={(sku) => setPart(item.key, { sku: sku || '' })}
                        onSelect={(sku: string) => {
                          const stock = data.parts.find((p: any) => p.sku === sku);
                          setPart(item.key, { sku, itemName: stock.name, category: stock.category, unit: stock.unit });
                        }}
                      />
                      {unknown && <div className="text-[11.5px] text-[#B45309] mt-1">Not in warehouse stock list</div>}
                    </div>
                    <Input className="col-span-2 md:col-span-4" aria-label="Item name" maxLength={200} placeholder="Item name" value={item.itemName} onChange={(e) => setPart(item.key, { itemName: e.target.value })} />
                    <Select className="md:col-span-2" aria-label="Category" value={item.category} options={CATEGORIES} onChange={(v) => setPart(item.key, { category: v })} />
                    <InputNumber className="w-full tabular-nums" aria-label="Quantity" min={0.01} value={item.quantity} onChange={(v) => setPart(item.key, { quantity: v })} />
                    <Input aria-label="Unit" maxLength={20} placeholder="Unit" value={item.unit} onChange={(e) => setPart(item.key, { unit: e.target.value })} />
                    <Button variant="ghost" size="icon" aria-label="Remove part" icon={<Trash2 size={15} className="text-[#B91C1C]" />} onClick={() => set({ items: form.items.filter((i: Part) => i.key !== item.key) })} />
                  </div>
                );
              })}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0">Photos & Notes</h2>
              <div>
                <div className="text-[12px] font-semibold text-[#6E6E73] mb-2">Site Photos (roof, meter, DB box)</div>
                <label className="inline-flex items-center gap-2 border border-dashed border-[#0071E3]/50 bg-[#EAF3FF]/40 text-[#0062C4] rounded-[8px] px-4 py-2 text-[13px] font-medium cursor-pointer hover:bg-[#EAF3FF] transition-colors">
                  <Camera size={16} strokeWidth={1.5} /> Add Photos
                  <input type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" onChange={addPhotos} />
                </label>
                <div className="mt-3 space-y-1.5">
                  {photos.map((photo, i) => (
                    <div key={`${photo.name}-${i}`} className="flex items-center justify-between gap-2 text-[13px] bg-[#F9FAFB] px-3 py-1.5 rounded-[8px]">
                      <span className="truncate">{photo.name}</span>
                      <Button variant="ghost" size="icon" aria-label={`Remove ${photo.name}`} icon={<Trash2 size={14} className="text-[#B91C1C]" />} onClick={() => setPhotos(photos.filter((_, n) => n !== i))} />
                    </div>
                  ))}
                </div>
              </div>
              <Field label="Special Instructions for Installation Team / Warehouse">
                <Input.TextArea rows={4} maxLength={2000} placeholder="e.g. Needs long ladder, narrow staircase access..." value={form.specialNotes} onChange={(e) => set({ specialNotes: e.target.value })} />
              </Field>
            </div>
          )}
        </div>

        <StickyStepFooter
          onBack={() => setStep(step - 1)}
          backDisabled={step === 0 || submit.isPending}
          onNext={step < STEPS.length - 1 ? () => goTo(step + 1) : send}
          nextLabel={step < STEPS.length - 1 ? 'Continue' : 'Submit Site Survey'}
          nextLoading={submit.isPending}
        />
      </Card>
    </div>
  );
};

export default SiteSurveyForm;
