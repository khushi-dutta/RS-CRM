import { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Card, Tabs, Table, Button, Modal, Form, Input, InputNumber, Switch,
  Select, Typography, Tag, Row, Col, Statistic, message, Upload,
  Popconfirm, Divider, Alert,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, UploadOutlined,
  SaveOutlined, SettingOutlined, ThunderboltOutlined, CalculatorOutlined,
  FileTextOutlined, DollarOutlined,
} from '@ant-design/icons';
import { api } from '../../lib/api';

const { Title, Text } = Typography;
const { Option } = Select;
const { TextArea } = Input;

function fmt(n: number) { return `₹${Math.round(n).toLocaleString('en-IN')}`; }

// ─── Shared column factory ─────────────────────────────────────────────────────

const editDeleteCols = (onEdit: (r: any) => void, onDelete: (r: any) => void) => ({
  title: 'Actions',
  key: 'actions',
  width: 100,
  render: (_: any, r: any) => (
    <div className="flex gap-1">
      <Button size="small" icon={<EditOutlined />} onClick={() => onEdit(r)} />
      <Popconfirm title="Delete this item?" onConfirm={() => onDelete(r)} okText="Yes" cancelText="No">
        <Button size="small" danger icon={<DeleteOutlined />} />
      </Popconfirm>
    </div>
  ),
});

// ─── Tab: Panels ──────────────────────────────────────────────────────────────

function PanelsTab() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form] = Form.useForm();

  const { data: panelsData, isLoading } = useQuery({
    queryKey: ['admin-panels'],
    queryFn: () => api.get('/admin/solar-config/panels').then(r => r.data.data),
  });
  const panels: any[] = panelsData || [];

  const saveMutation = useMutation({
    mutationFn: (values: any) => api.post('/admin/solar-config/panels', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-panels'] }); setModalOpen(false); message.success('Panel saved!'); },
  });

  const deleteMutation = useMutation({
    mutationFn: (r: any) => api.delete(`/admin/solar-config/panels/${encodeURIComponent(r.id || `${r.brand}-${r.model}`)}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-panels'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); message.success('Panel deleted'); },
    onError: () => message.error('Could not delete panel'),
  });

  const openEdit = (row: any) => { setEditing(row); form.setFieldsValue(row); setModalOpen(true); };
  const openAdd = () => { setEditing(null); form.resetFields(); setModalOpen(true); };

  const handleExcelUpload = async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    try {
      const res = await api.post('/admin/solar-config/panels/import', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const count = res.data?.data?.imported ?? 0;
      message.success(`Imported ${count} panel(s) from spreadsheet.`);
      qc.invalidateQueries({ queryKey: ['admin-panels'] });
      qc.invalidateQueries({ queryKey: ['proposal-config'] });
    } catch (err: any) {
      message.error(err?.response?.data?.error?.message || 'Spreadsheet import failed.');
    }
    return false;
  };

  const columns = [
    { title: 'Brand', dataIndex: 'brand', width: 120, sorter: (a: any, b: any) => a.brand.localeCompare(b.brand) },
    { title: 'Model', dataIndex: 'model' },
    { title: 'Wattage', dataIndex: 'wattage', width: 90, render: (v: number) => `${v}W` },
    { title: 'Voc', dataIndex: 'voc', width: 70, render: (v: number) => `${v}V` },
    { title: 'Efficiency', dataIndex: 'efficiency', width: 90, render: (v: number) => `${(v * 100).toFixed(1)}%` },
    { title: 'Size (mm)', key: 'size', width: 110, render: (_: any, r: any) => `${r.length_mm}×${r.width_mm}` },
    { title: 'DCR', dataIndex: 'isDCR', width: 60, render: (v: boolean) => v ? <Tag color="green">DCR</Tag> : <Tag>Non-DCR</Tag> },
    {
      title: 'Active',
      dataIndex: 'isActive',
      width: 70,
      render: (v: boolean, r: any) => (
        <Switch
          checked={v !== false}
          size="small"
          onChange={(checked) => saveMutation.mutate({ ...r, isActive: checked })}
        />
      ),
    },
    editDeleteCols(openEdit, (r) => deleteMutation.mutate(r)),
  ];

  return (
    <div>
      <div className="flex justify-between items-center mb-4">
        <Text className="text-apple-textMuted">Manage solar panels shown in proposal dropdown</Text>
        <div className="flex gap-2">
          <Upload accept=".xlsx,.xls,.csv" showUploadList={false} beforeUpload={handleExcelUpload}>
            <Button icon={<UploadOutlined />}>Import Excel / CSV</Button>
          </Upload>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>Add Panel</Button>
        </div>
      </div>

      <Table dataSource={panels} columns={columns as any} rowKey={(r: any) => `${r.brand}-${r.model}`}
        loading={isLoading} size="small" pagination={{ pageSize: 15 }} scroll={{ x: 'max-content' }} />

      <Modal open={modalOpen} onCancel={() => setModalOpen(false)} title={editing ? 'Edit Panel' : 'Add Panel'}
        onOk={() => form.submit()} okText="Save" width={640}>
        <Form form={form} layout="vertical" onFinish={v => saveMutation.mutate(v)}>
          <Row gutter={12}>
            <Col xs={24} sm={12}><Form.Item name="brand" label="Brand" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="model" label="Model" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col xs={24} sm={8}><Form.Item name="wattage" label="Wattage (W)" rules={[{ required: true }]}><InputNumber className="w-full" /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="voc" label="Voc (V)"><InputNumber className="w-full" step={0.1} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="vmpp" label="Vmpp (V)"><InputNumber className="w-full" step={0.1} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="isc" label="Isc (A)"><InputNumber className="w-full" step={0.01} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="impp" label="Impp (A)"><InputNumber className="w-full" step={0.01} /></Form.Item></Col>
            <Col xs={24} sm={8}><Form.Item name="efficiency" label="Efficiency (e.g. 0.215)"><InputNumber className="w-full" step={0.001} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="length_mm" label="Length (mm)"><InputNumber className="w-full" /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="width_mm" label="Width (mm)"><InputNumber className="w-full" /></Form.Item></Col>
            <Col xs={24} sm={8}><Form.Item name="tempCoeffVoc" label="TempCoeff Voc"><InputNumber className="w-full" step={0.0001} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="isDCR" label="DCR Compliant" valuePropName="checked"><Switch /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="warranty_years" label="Warranty (years)"><InputNumber className="w-full" /></Form.Item></Col>
          </Row>
        </Form>
      </Modal>
    </div>
  );
}

// ─── Tab: Inverters ───────────────────────────────────────────────────────────

function InvertersTab() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-inverters'],
    queryFn: () => api.get('/admin/solar-config/inverters').then(r => r.data.data),
  });
  const inverters: any[] = data || [];

  const saveMutation = useMutation({
    mutationFn: (values: any) => api.post('/admin/solar-config/inverters', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-inverters'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); setModalOpen(false); message.success('Inverter saved!'); },
  });

  const deleteInverterMutation = useMutation({
    mutationFn: (r: any) => api.delete(`/admin/solar-config/inverters/${encodeURIComponent(r.id || `${r.brand}-${r.model}`)}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-inverters'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); message.success('Inverter deleted'); },
  });

  const columns = [
    { title: 'Brand', dataIndex: 'brand', width: 120 },
    { title: 'Model', dataIndex: 'model' },
    { title: 'Capacity', dataIndex: 'capacityKw', render: (v: number) => `${v} kW` },
    { title: 'Phase', dataIndex: 'phase', render: (v: string) => <Tag color={v === 'Three' ? 'blue' : 'purple'}>{v}-Phase</Tag> },
    { title: 'MPPT', dataIndex: 'mpptCount', render: (v: number) => `${v} trackers` },
    { title: 'Max V', dataIndex: 'maxInputVoltage', render: (v: number) => `${v}V` },
    { title: 'Efficiency', dataIndex: 'efficiency', render: (v: number) => `${(v * 100).toFixed(1)}%` },
    { title: 'Warranty', dataIndex: 'warranty_years', render: (v: number) => `${v} yr` },
    {
      title: 'Active',
      dataIndex: 'isActive',
      width: 70,
      render: (v: boolean, r: any) => (
        <Switch checked={v !== false} size="small" onChange={(checked) => saveMutation.mutate({ ...r, isActive: checked })} />
      ),
    },
    editDeleteCols(
      (r) => { form.setFieldsValue(r); setModalOpen(true); },
      (r) => deleteInverterMutation.mutate(r)
    ),
  ];

  return (
    <div>
      <div className="flex justify-end mb-4">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => { form.resetFields(); setModalOpen(true); }}>Add Inverter</Button>
      </div>
      <Table dataSource={inverters} columns={columns as any} rowKey={(r: any) => `${r.brand}-${r.model}`} loading={isLoading} size="small" scroll={{ x: 'max-content' }} />
      <Modal open={modalOpen} onCancel={() => setModalOpen(false)} title="Add / Edit Inverter" onOk={() => form.submit()}>
        <Form form={form} layout="vertical" onFinish={v => saveMutation.mutate(v)}>
          <Row gutter={12}>
            <Col xs={24} sm={12}><Form.Item name="brand" label="Brand" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item name="model" label="Model" rules={[{ required: true }]}><Input /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="capacityKw" label="Capacity (kW)"><InputNumber className="w-full" /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="maxInputVoltage" label="Max Input V"><InputNumber className="w-full" /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="mpptCount" label="MPPT Count"><InputNumber className="w-full" min={1} max={6} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="efficiency" label="Efficiency (e.g. 0.980)"><InputNumber className="w-full" step={0.001} /></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="phase" label="Phase"><Select><Option value="Single">Single Phase</Option><Option value="Three">Three Phase</Option></Select></Form.Item></Col>
            <Col xs={12} sm={8}><Form.Item name="warranty_years" label="Warranty (years)"><InputNumber className="w-full" /></Form.Item></Col>
          </Row>
        </Form>
      </Modal>
    </div>
  );
}

// ─── Tab: Pricing ─────────────────────────────────────────────────────────────

function PricingTab() {
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const { data, isLoading } = useQuery({
    queryKey: ['admin-pricing'],
    queryFn: () => api.get('/admin/solar-config/pricing').then(r => r.data.data),
  });

  const saveMutation = useMutation({
    mutationFn: (values: any) => api.patch('/admin/solar-config/pricing', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-pricing'] }); message.success('Pricing defaults updated!'); },
  });

  if (data && !form.isFieldsTouched()) form.setFieldsValue(data);

  return (
    <Card bordered={false}>
      <Alert message="These are default rates used when creating new proposals. Salesperson can override per-proposal." type="info" showIcon className="mb-4" />
      <Form form={form} layout="vertical" onFinish={v => saveMutation.mutate(v)} initialValues={data}>
        <Row gutter={[16, 4]}>
          <Col xs={24} sm={12} md={8}><Form.Item name="panelRatePerW" label="Panel Rate (₹/W)"><InputNumber className="w-full" min={0} step={0.5} /></Form.Item></Col>
          <Col xs={24} sm={12} md={8}><Form.Item name="inverterRatePerKw" label="Inverter Rate (₹/kW)"><InputNumber className="w-full" min={0} step={500} /></Form.Item></Col>
          <Col xs={24} sm={12} md={8}><Form.Item name="mountingRatePerKw" label="Mounting Rate (₹/kW)"><InputNumber className="w-full" min={0} step={500} /></Form.Item></Col>
          <Col xs={24} sm={12} md={8}><Form.Item name="cablesRatePerKw" label="Cables Rate (₹/kW)"><InputNumber className="w-full" min={0} step={250} /></Form.Item></Col>
          <Col xs={24} sm={12} md={8}><Form.Item name="installRatePerKw" label="Install Rate (₹/kW)"><InputNumber className="w-full" min={0} step={250} /></Form.Item></Col>
          <Col span={24}><Divider className="!my-2" /></Col>
          <Col xs={24} sm={8}><Form.Item name="gstPanelPct" label="GST on Panels (%)"><InputNumber className="w-full" min={0} max={30} /></Form.Item></Col>
          <Col xs={24} sm={8}><Form.Item name="gstInverterPct" label="GST on Inverter (%)"><InputNumber className="w-full" min={0} max={30} /></Form.Item></Col>
          <Col xs={24} sm={8}><Form.Item name="gstInstallPct" label="GST on Install (%)"><InputNumber className="w-full" min={0} max={30} /></Form.Item></Col>
        </Row>
        <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saveMutation.isPending}>
          Save Pricing Defaults
        </Button>
      </Form>
    </Card>
  );
}

// ─── Tab: Subsidy Slabs ───────────────────────────────────────────────────────

function SubsidyTab() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['admin-subsidy'],
    queryFn: () => api.get('/admin/solar-config/subsidy').then(r => r.data.data),
  });
  const [slabs, setSlabs] = useState<any[]>([]);

  const activeSlabs = slabs.length > 0 ? slabs : (data?.slabs || []);

  const saveMutation = useMutation({
    mutationFn: (nextSlabs: any[]) => api.patch('/admin/solar-config/subsidy', { slabs: nextSlabs }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-subsidy'] });
      qc.invalidateQueries({ queryKey: ['admin-config'] });
      qc.invalidateQueries({ queryKey: ['proposal-config'] });
      message.success('Subsidy slabs updated!');
    },
  });

  return (
    <Card bordered={false}>
      <Alert message="Editable MNRE / State subsidy slabs synced directly with Billing Settings & Proposals." type="info" showIcon className="mb-4" />
      <div className="space-y-2 mb-4">
        {activeSlabs.map((slab: any, idx: number) => (
          <Row key={slab.id || idx} gutter={8} align="middle">
            <Col xs={24} sm={5}>
              <Input
                value={slab.label}
                onChange={(e) => {
                  const copy = [...activeSlabs];
                  copy[idx] = { ...slab, label: e.target.value };
                  setSlabs(copy);
                }}
              />
            </Col>
            <Col xs={12} sm={4}>
              <InputNumber
                className="w-full"
                min={0}
                value={slab.minKw}
                placeholder="Min kW"
                onChange={(v) => {
                  const copy = [...activeSlabs];
                  copy[idx] = { ...slab, minKw: Number(v || 0) };
                  setSlabs(copy);
                }}
              />
            </Col>
            <Col xs={12} sm={4}>
              <InputNumber
                className="w-full"
                min={0}
                value={slab.maxKw}
                placeholder="Max kW"
                onChange={(v) => {
                  const copy = [...activeSlabs];
                  copy[idx] = { ...slab, maxKw: v == null ? null : Number(v) };
                  setSlabs(copy);
                }}
              />
            </Col>
            <Col xs={12} sm={5}>
              <InputNumber
                className="w-full"
                min={0}
                value={slab.ratePerKw}
                placeholder="₹/kW"
                onChange={(v) => {
                  const copy = [...activeSlabs];
                  copy[idx] = { ...slab, ratePerKw: Number(v || 0) };
                  setSlabs(copy);
                }}
              />
            </Col>
            <Col xs={12} sm={6}>
              <InputNumber
                className="w-full"
                min={0}
                value={slab.flatAmount}
                placeholder="Flat Amount ₹"
                onChange={(v) => {
                  const copy = [...activeSlabs];
                  copy[idx] = { ...slab, flatAmount: v == null ? null : Number(v) };
                  setSlabs(copy);
                }}
              />
            </Col>
          </Row>
        ))}
      </div>
      <Button type="primary" icon={<SaveOutlined />} loading={saveMutation.isPending} onClick={() => saveMutation.mutate(activeSlabs)}>
        Save Subsidy Slabs
      </Button>
    </Card>
  );
}

// ─── Tab: Proposal Template ───────────────────────────────────────────────────

function TemplateTab() {
  const qc = useQueryClient();
  const [form] = Form.useForm();
  const { data } = useQuery({
    queryKey: ['admin-template'],
    queryFn: () => api.get('/admin/solar-config/template').then(r => r.data.data),
  });

  const saveMutation = useMutation({
    mutationFn: (vals: any) => api.patch('/admin/solar-config/template', vals),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-template'] }); message.success('Template settings saved!'); },
  });

  if (data && !form.isFieldsTouched()) form.setFieldsValue({
    ...data,
    milestone0: data.paymentMilestones?.[0]?.pct,
    milestone1: data.paymentMilestones?.[1]?.pct,
    milestone2: data.paymentMilestones?.[2]?.pct,
    milestone3: data.paymentMilestones?.[3]?.pct,
  });

  return (
    <Card bordered={false}>
      <Form form={form} layout="vertical" onFinish={v => {
        const { milestone0, milestone1, milestone2, milestone3, ...rest } = v;
        saveMutation.mutate({
          ...rest,
          paymentMilestones: [
            { label: 'Booking', pct: milestone0 || 10 },
            { label: 'Material Delivery', pct: milestone1 || 40 },
            { label: 'Installation Start', pct: milestone2 || 30 },
            { label: 'Commissioning', pct: milestone3 || 20 },
          ],
        });
      }}>
        <Row gutter={[16, 4]}>
          <Col xs={24} sm={12}><Form.Item name="companyName" label="Company Name"><Input /></Form.Item></Col>
          <Col xs={24} sm={12}><Form.Item name="tagline" label="Company Tagline"><Input /></Form.Item></Col>
          <Col span={24}>
            <div className="mb-2">
              <Text strong>Company Logo</Text>
            </div>
            <Upload listType="picture-card" maxCount={1} beforeUpload={() => false}>
              <div><PlusOutlined /><div className="mt-1 text-xs">Upload Logo</div></div>
            </Upload>
          </Col>
          <Col span={24}><Form.Item name="termsText" label="Terms & Conditions Text"><TextArea rows={4} /></Form.Item></Col>
          <Col span={24}><Form.Item name="warrantyText" label="Warranty Text"><TextArea rows={3} /></Form.Item></Col>
          <Col span={24}><Form.Item name="footerText" label="PDF Footer Text"><Input /></Form.Item></Col>
        </Row>

        <Divider>Payment Milestones (%)</Divider>
        <Row gutter={12}>
          {['Booking', 'Material Delivery', 'Installation Start', 'Commissioning'].map((label, i) => (
            <Col key={i} xs={12} sm={6}>
              <Form.Item name={`milestone${i}`} label={label}
                rules={[{ type: 'number', min: 0, max: 100, message: '0–100' }]}>
                <InputNumber className="w-full" min={0} max={100} addonAfter="%" />
              </Form.Item>
            </Col>
          ))}
        </Row>
        <div className="text-xs text-apple-gray mb-4">Milestone percentages should sum to 100%.</div>

        <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saveMutation.isPending}>
          Save Template Settings
        </Button>
      </Form>
    </Card>
  );
}

// ─── Analytics Summary ────────────────────────────────────────────────────────

function AnalyticsCard() {
  const { data } = useQuery({
    queryKey: ['proposal-analytics'],
    queryFn: () => api.get('/proposals/analytics').then(r => r.data.data),
    refetchInterval: 60000,
  });

  if (!data) return null;

  return (
    <Card title="Proposal Analytics" className="mb-4">
      <Row gutter={[16, 16]} className="tabular-nums">
        <Col xs={12} sm={8} md={4}><Statistic title="Total Proposals" value={data.total} /></Col>
        <Col xs={12} sm={8} md={4}><Statistic title="This Month" value={data.thisMonth} /></Col>
        <Col xs={12} sm={8} md={4}><Statistic title="Conversion Rate" value={data.conversionRate} suffix="%" /></Col>
        <Col xs={12} sm={8} md={4}><Statistic title="Avg System" value={data.avgSystemKw} suffix="kW" precision={1} /></Col>
        <Col xs={12} sm={8} md={4}><Statistic title="Avg Deal Value" value={`₹${Math.round(data.avgDealValue / 1000)}k`} /></Col>
        <Col xs={12} sm={8} md={4}><Statistic title="Top Brand" value={data.topBrand} /></Col>
      </Row>
    </Card>
  );
}

// ─── Main Page ─────────────────────────────────────────────────────────────────

const TAB_ITEMS = [
  { key: 'panels', label: <><ThunderboltOutlined />Solar Panels</>, children: <PanelsTab /> },
  { key: 'inverters', label: <><SettingOutlined />Inverters</>, children: <InvertersTab /> },
  { key: 'pricing', label: <><DollarOutlined />Pricing Defaults</>, children: <PricingTab /> },
  { key: 'subsidy', label: <><CalculatorOutlined />Subsidy Slabs</>, children: <SubsidyTab /> },
  { key: 'template', label: <><FileTextOutlined />Proposal Template</>, children: <TemplateTab /> },
];

export default function AdminSolarConfig() {
  return (
    <div className="max-w-[1400px] mx-auto space-y-4">
      <div>
        <Title level={3} className="!mb-1">
          <SettingOutlined className="mr-2 text-blue-600" />
          Solar Engine Configuration
        </Title>
        <Text type="secondary">Manage product database, default pricing, subsidy slabs, and proposal template settings.</Text>
      </div>

      <AnalyticsCard />

      <Card bordered={false} className="shadow-sm">
        <Tabs items={TAB_ITEMS} type="card" size="large" />
      </Card>
    </div>
  );
}

