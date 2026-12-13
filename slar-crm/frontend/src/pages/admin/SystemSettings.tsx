import React, { useState } from 'react';
import { Form, Input, Switch, Tabs, Table, Upload, message, Row, Col, InputNumber } from 'antd';
import { Bell, Map as MapIcon, UploadCloud, IndianRupee, Save, Building2 } from 'lucide-react';
import MapboxGeofence from '../../components/MapboxGeofence';
import backendApi from '../../lib/axios';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const mockSlabs = [
  { id: 1, capacity: 'Up to 2 kW', maxSubsidy: 30000, perKw: 30000 },
  { id: 2, capacity: 'Additional (> 2 kW to 3 kW)', maxSubsidy: 18000, perKw: 18000 },
  { id: 3, capacity: 'Above 3 kW', maxSubsidy: 78000, perKw: 0 },
];

const SystemSettings: React.FC = () => {
  const [form] = Form.useForm();
  const [savedZones, setSavedZones] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  React.useEffect(() => {
    backendApi
      .get('/system-settings/PETROL_RATE_PER_KM')
      .then((res) => {
        if (res.data.data) {
          form.setFieldsValue({ petrolRate: parseFloat(res.data.data.value) });
        }
      })
      .catch(() => {});
  }, [form]);

  const saveConfig = async () => {
    try {
      setSaving(true);
      const vals = await form.validateFields();
      if (vals.petrolRate !== undefined) {
        await backendApi.post('/system-settings/PETROL_RATE_PER_KM', { value: vals.petrolRate.toString() });
      }
      message.success('System settings saved');
    } catch {
      message.error('Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'System Settings'],
      title: 'System Settings',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          loading={saving}
          icon={<Save size={14} strokeWidth={1.75} />}
          onClick={saveConfig}
        >
          Save Configuration
        </Button>
      ),
    },
    [saving]
  );

  const handleZonesSave = (zones: any[]) => {
    setSavedZones(zones);
    console.log('Zones to save to backend:', zones);
  };

  const dummyUpload = {
    beforeUpload: () => false,
    onChange: () => message.success('Corporate logo updated.'),
  };

  const slabColumns = [
    { title: 'System Capacity Threshold', dataIndex: 'capacity', key: 'capacity' },
    {
      title: 'Base Subsidy / kW',
      dataIndex: 'perKw',
      key: 'perkw',
      render: (v: number) => <span className="tabular-nums font-medium">₹{v.toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Maximum Cap',
      dataIndex: 'maxSubsidy',
      key: 'max',
      render: (v: number) => <span className="tabular-nums font-semibold">₹{v.toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Actions',
      key: 'action',
      align: 'right' as const,
      render: () => <Button variant="ghost" size="compact">Edit Bounds</Button>,
    },
  ];

  const tabItems = [
    {
      key: 'General',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Building2 size={15} strokeWidth={1.5} /> Platform Identity
        </span>
      ),
      children: (
        <Form form={form} layout="vertical" requiredMark={false} className="max-w-3xl pt-2">
          <div className="flex flex-wrap gap-5 items-end mb-6 pb-5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10">
            <div>
              <div className="text-[12px] font-semibold text-[#6E6E73] mb-2">Company Brand Mark</div>
              <div className="w-24 h-24 bg-[#F9FAFB] dark:bg-white/5 border border-dashed border-[rgba(0,0,0,0.12)] rounded-[10px] flex items-center justify-center text-[#6E6E73] font-semibold tracking-wider text-[13px]">
                SLAR
              </div>
            </div>
            <Upload {...dummyUpload} showUploadList={false}>
              <Button variant="secondary" icon={<UploadCloud size={15} strokeWidth={1.5} />}>
                Upload Logo Asset
              </Button>
            </Upload>
          </div>

          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item label="Registered Legal Name">
                <Input defaultValue="Lohia Solar Private Limited" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="GSTIN">
                <Input defaultValue="07AAAAA0000A1Z5" className="tabular-nums font-mono" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="Corporate Registered Address">
                <Input.TextArea defaultValue="Industrial Plot 44, New Delhi, India" rows={3} />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item label="Petrol Rate per km (₹)" name="petrolRate" initialValue={5}>
                <InputNumber prefix="₹" className="w-full tabular-nums" />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      ),
    },
    {
      key: 'Notifications',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <Bell size={15} strokeWidth={1.5} /> Notifications & SLA
        </span>
      ),
      children: (
        <div className="max-w-2xl space-y-3 pt-2">
          {[
            { title: 'WhatsApp Gateway Service', desc: 'Dispatch automated customer notifications via messaging APIs.', checked: true, danger: false },
            { title: 'Email SMTP Service', desc: 'Send welcome credentials, invoice PDFs, and escalation summaries.', checked: true, danger: false },
            { title: 'Two-Day SLA Escalations', desc: 'Warn Project Heads when workflow stages cross the 48-hour threshold.', checked: true, danger: false },
            { title: 'Four-Day Critical SLA Blockers', desc: 'Escalate 4-day delayed customer stages directly to Admin console.', checked: true, danger: true },
          ].map((item) => (
            <div
              key={item.title}
              className={`flex justify-between items-center gap-4 p-4 rounded-[10px] border ${
                item.danger
                  ? 'bg-[#FEECEC]/50 border-[#EF4444]/20'
                  : 'bg-[#F9FAFB] dark:bg-white/5 border-[rgba(0,0,0,0.07)] dark:border-white/10'
              }`}
            >
              <div>
                <h4 className={`text-[14px] font-semibold m-0 ${item.danger ? 'text-[#B91C1C]' : 'text-[#1D1D1F] dark:text-[#F5F5F7]'}`}>
                  {item.title}
                </h4>
                <p className={`text-[12.5px] mt-0.5 mb-0 ${item.danger ? 'text-[#B91C1C]/80' : 'text-[#6E6E73]'}`}>
                  {item.desc}
                </p>
              </div>
              <Switch defaultChecked={item.checked} />
            </div>
          ))}
        </div>
      ),
    },
    {
      key: 'Subsidies',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <IndianRupee size={15} strokeWidth={1.5} /> PM Surya Slabs
        </span>
      ),
      children: (
        <div className="space-y-4 pt-2">
          <div className="flex flex-wrap justify-between items-center gap-3">
            <p className="text-[13px] text-[#6E6E73] m-0">
              Global subsidy slab thresholds applied across proposal and invoice calculations.
            </p>
            <Button variant="secondary" size="compact">Add Slab Rule</Button>
          </div>
          <Table columns={slabColumns} dataSource={mockSlabs} rowKey="capacity" pagination={false} scroll={{ x: 'max-content' }} />
        </div>
      ),
    },
    {
      key: 'Zones',
      label: (
        <span className="inline-flex items-center gap-1.5">
          <MapIcon size={15} strokeWidth={1.5} /> Geofence Zones
        </span>
      ),
      children: (
        <div className="flex flex-col h-[580px] pt-2 space-y-3">
          <div className="px-3.5 py-2.5 rounded-[8px] bg-[#EAF3FF] text-[#0062C4] text-[12.5px]">
            Search locations, draw polygon boundaries to define assignment zones, and save routes for automated lead distribution.
          </div>
          <div className="flex-1 rounded-[10px] overflow-hidden border border-[rgba(0,0,0,0.07)]">
            <MapboxGeofence onZonesSave={handleZonesSave} initialZones={savedZones} />
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          System Settings
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Organization identity, SLA escalation triggers, subsidy rules, and territory geofences
        </p>
      </div>

      <Card>
        <Tabs defaultActiveKey="General" items={tabItems} />
      </Card>
    </div>
  );
};

export default SystemSettings;
