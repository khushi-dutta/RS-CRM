import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Card, Tabs, Button, Modal, Form, Input, InputNumber, Switch,
  Select, Typography, Tag, Row, Col, Statistic, message, Upload,
  Popconfirm, Divider, Alert,
} from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined, UploadOutlined,
  SaveOutlined, SettingOutlined, ThunderboltOutlined, CalculatorOutlined,
  FileTextOutlined, DollarOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { DataTable } from '../../components/ui/DataTable';
import { LoadError } from '../../components/ui/LoadError';

const failed = (fallback: string) => (err: unknown) => message.error(errorText(err, fallback));

const { Title, Text } = Typography;
const { Option } = Select;
const { TextArea } = Input;

// ─── Shared column factory ─────────────────────────────────────────────────────

const editDeleteCols = (onEdit: (r: any) => void, onDelete: (r: any) => void) => ({
  title: 'Actions',
  key: 'actions',
  width: 100,
  render: (_: any, r: any) => (
    <div className="flex gap-1">
      <Button size="small" aria-label={`Edit ${r.brand} ${r.model}`} icon={<EditOutlined />} onClick={() => onEdit(r)} />
      <Popconfirm title="Delete this item?" onConfirm={() => onDelete(r)} okText="Yes" cancelText="No">
        <Button size="small" danger aria-label={`Delete ${r.brand} ${r.model}`} icon={<DeleteOutlined />} />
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

  const panelsQuery = useQuery({
    queryKey: ['admin-panels'],
    queryFn: () => api.get('/admin/solar-config/panels').then(r => r.data.data),
  });
  const { data: panelsData, isLoading } = panelsQuery;
  const panels: any[] = panelsData || [];

  const saveMutation = useMutation({
    mutationFn: (values: any) => api.post('/admin/solar-config/panels', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-panels'] }); setModalOpen(false); message.success('Panel saved!'); },
    onError: failed('The panel was not saved'),
  });

  const deleteMutation = useMutation({
    mutationFn: (r: any) => api.delete(`/admin/solar-config/panels/${encodeURIComponent(r.id || `${r.brand}-${r.model}`)}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-panels'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); message.success('Panel deleted'); },
    onError: failed('Could not delete panel'),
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
      message.error(errorText(err, 'Spreadsheet import failed.'));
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
          aria-label={`${r.brand} ${r.model} active`}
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
      <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
        <Text className="text-apple-textMuted">Manage solar panels shown in proposal dropdown</Text>
        <div className="flex flex-wrap gap-2">
          <Upload accept=".xlsx,.xls,.csv" showUploadList={false} beforeUpload={handleExcelUpload}>
            <Button icon={<UploadOutlined />}>Import Excel / CSV</Button>
          </Upload>
          <Button type="primary" icon={<PlusOutlined />} onClick={openAdd}>Add Panel</Button>
        </div>
      </div>

      <LoadError className="mb-4" queries={[panelsQuery]} message="The panels could not be loaded" />
      <DataTable dataSource={panels} columns={columns as any} rowKey={(r: any) => `${r.brand}-${r.model}`}
        loading={isLoading} failed={panelsQuery.isLoadingError} emptyTitle="No panels yet" size="small" />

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

  const invertersQuery = useQuery({
    queryKey: ['admin-inverters'],
    queryFn: () => api.get('/admin/solar-config/inverters').then(r => r.data.data),
  });  const { data, isLoading } = invertersQuery;

  const inverters: any[] = data || [];

  const saveMutation = useMutation({
    mutationFn: (values: any) => api.post('/admin/solar-config/inverters', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-inverters'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); setModalOpen(false); message.success('Inverter saved!'); },
    onError: failed('The inverter was not saved'),
  });

  const deleteInverterMutation = useMutation({
    mutationFn: (r: any) => api.delete(`/admin/solar-config/inverters/${encodeURIComponent(r.id || `${r.brand}-${r.model}`)}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-inverters'] }); qc.invalidateQueries({ queryKey: ['proposal-config'] }); message.success('Inverter deleted'); },
    onError: failed('Could not delete inverter'),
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
        <Switch aria-label={`${r.brand} ${r.model} active`} checked={v !== false} size="small" onChange={(checked) => saveMutation.mutate({ ...r, isActive: checked })} />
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
      <LoadError className="mb-4" queries={[invertersQuery]} message="The inverters could not be loaded" />
      <DataTable dataSource={inverters} columns={columns as any} rowKey={(r: any) => `${r.brand}-${r.model}`}
        loading={isLoading} failed={invertersQuery.isLoadingError} emptyTitle="No inverters yet" size="small" />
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
  const pricingQuery = useQuery({
    queryKey: ['admin-pricing'],
    queryFn: () => api.get('/admin/solar-config/pricing').then(r => r.data.data),
  });  const { data, isLoading } = pricingQuery;


  const saveMutation = useMutation({
    mutationFn: (values: any) => api.patch('/admin/solar-config/pricing', values),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-pricing'] }); message.success('Pricing defaults updated!'); },
    onError: failed('The pricing was not saved'),
  });

  if (data && !form.isFieldsTouched()) form.setFieldsValue(data);

  if (pricingQuery.isLoadingError) return <LoadError queries={[pricingQuery]} message="The pricing could not be loaded" />;

  return (
    <Card variant="borderless">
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
  const subsidyQuery = useQuery({
    queryKey: ['admin-subsidy'],
    queryFn: () => api.get('/admin/solar-config/subsidy').then(r => r.data.data),
  });  const { data } = subsidyQuery;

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
    onError: failed('The subsidy slabs were not saved'),
  });

  if (subsidyQuery.isLoadingError) return <LoadError queries={[subsidyQuery]} message="The subsidy slabs could not be loaded" />;

  return (
    <Card variant="borderless">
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
  const templateQuery = useQuery({
    queryKey: ['admin-template'],
    queryFn: () => api.get('/admin/solar-config/template').then(r => r.data.data),
  });  const { data } = templateQuery;


  const saveMutation = useMutation({
    mutationFn: (vals: any) => api.patch('/admin/solar-config/template', vals),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-template'] }); message.success('Template settings saved!'); },
    onError: failed('The template was not saved'),
  });

  if (data && !form.isFieldsTouched()) form.setFieldsValue(data);

  if (templateQuery.isLoadingError) return <LoadError queries={[templateQuery]} message="The template could not be loaded" />;

  return (
    <Card variant="borderless">
      <Alert
        type="info"
        showIcon
        className="mb-4"
        message={<>These texts are shown on the proposal page your customers open. The company name, the logo and the payment milestones are set once, in <Link to="/admin/settings">System Settings</Link>.</>}
      />
      <Form form={form} layout="vertical" onFinish={(values) => saveMutation.mutate(values)}>
        <Row gutter={[16, 4]}>
          <Col xs={24} sm={16}><Form.Item name="companyTagline" label="Company Tagline"><Input /></Form.Item></Col>
          <Col xs={24} sm={8}>
            <Form.Item name="validityDays" label="Proposal Valid For" rules={[{ required: true, message: 'Enter the number of days' }]}>
              <InputNumber className="w-full" min={1} max={365} precision={0} suffix="days" />
            </Form.Item>
          </Col>
          <Col span={24}><Form.Item name="termsText" label="Terms & Conditions Text"><TextArea rows={4} /></Form.Item></Col>
          <Col span={24}><Form.Item name="warrantyText" label="Warranty Text" extra="Separate the points with | or a new line."><TextArea rows={3} /></Form.Item></Col>
          <Col span={24}><Form.Item name="footerText" label="Footer Text"><Input /></Form.Item></Col>
        </Row>

        <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={saveMutation.isPending}>
          Save Template Settings
        </Button>
      </Form>
    </Card>
  );
}

// ─── Analytics Summary ────────────────────────────────────────────────────────

function AnalyticsCard() {
  const analyticsQuery = useQuery({
    queryKey: ['proposal-analytics'],
    queryFn: () => api.get('/proposals/analytics').then(r => r.data.data),
    refetchInterval: 60000,
  });  const { data } = analyticsQuery;


  if (!data) return <LoadError queries={[analyticsQuery]} message="The proposal figures could not be loaded" />;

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

      <Card variant="borderless" className="shadow-sm">
        <Tabs items={TAB_ITEMS} type="card" size="large" />
      </Card>
    </div>
  );
}

