import React, { useState } from 'react';
import { Row, Col, Input, Modal, Form, Select, message } from 'antd';
import { Store, Users, Building2 } from 'lucide-react';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;

const mockDealers = [
  { id: 'DLR-901', name: 'SunTech Solutions Pvt Ltd', admin: 'Amit Desai', staff: 12, customers: 145, revenue: 5800000, status: 'ACTIVE', zone: 'Delhi / NCR' },
  { id: 'DLR-902', name: 'GreenEnergy Regional', admin: 'Priya Joshi', staff: 5, customers: 35, revenue: 1200000, status: 'ACTIVE', zone: 'Jaipur' },
  { id: 'DLR-903', name: 'SolarEdge Enterprise', admin: 'N/A', staff: 0, customers: 0, revenue: 0, status: 'INACTIVE', zone: 'Unassigned' },
];

const DealerManagement: React.FC = () => {
  const [createModal, setCreateModal] = useState(false);
  const [selectedDealer, setSelectedDealer] = useState<any>(null);
  const [dealers, setDealers] = useState(mockDealers);
  const [form] = Form.useForm();

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'Dealer Network'],
      title: 'Dealer Management',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Store size={15} strokeWidth={1.75} />}
          onClick={() => setCreateModal(true)}
        >
          Provision Dealer
        </Button>
      ),
    },
    []
  );

  const handleCreateDealer = () => {
    message.success('Dealer provisioned and invitation dispatched.');
    setCreateModal(false);
    form.resetFields();
  };

  const toggleStatus = (id: string, name: string, current: string) => {
    const next = current === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setDealers((prev) => prev.map((d) => (d.id === id ? { ...d, status: next } : d)));
    message.info(`Dealer ${name} marked ${next.toLowerCase()}`);
  };

  const totalRevenue = dealers.reduce((s, d) => s + d.revenue, 0);
  const totalCustomers = dealers.reduce((s, d) => s + d.customers, 0);
  const activeCount = dealers.filter((d) => d.status === 'ACTIVE').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Network Dealer Hub
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage authorized partner franchises, regional administrators, and revenue caps
        </p>
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Total Dealers" value={dealers.length} hint={`${activeCount} currently active`} icon={<Building2 size={16} strokeWidth={1.5} />} />
        <KpiCard label="Active Branches" value={activeCount} trend="Operational" trendVariant="success" icon={<Store size={16} strokeWidth={1.5} />} />
        <KpiCard label="Partner Customers" value={totalCustomers.toLocaleString('en-IN')} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard label="Network Revenue" value={`₹${(totalRevenue / 100000).toFixed(1)}L`} trendVariant="info" trend="YTD Channel" />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {dealers.map((d) => (
          <Card
            key={d.id}
            onClick={() => setSelectedDealer(d)}
            className={d.status === 'INACTIVE' ? 'opacity-75' : ''}
          >
            <div className="flex justify-between items-start gap-3 mb-4">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0 truncate">
                  {d.name}
                </h3>
                <span className="font-mono text-[11.5px] text-[#6E6E73] tabular-nums">{d.id} · {d.zone}</span>
              </div>
              <StatusBadge status={d.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div className="bg-[#F9FAFB] dark:bg-white/5 p-3 rounded-[8px] border border-[rgba(0,0,0,0.06)] dark:border-white/10">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-1">
                  Master Admin
                </div>
                <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{d.admin}</div>
              </div>
              <div className="bg-[#F9FAFB] dark:bg-white/5 p-3 rounded-[8px] border border-[rgba(0,0,0,0.06)] dark:border-white/10">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-1">
                  Acquired Customers
                </div>
                <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                  {d.customers} <span className="text-[#6E6E73] font-normal">customers</span>
                </div>
              </div>
            </div>

            <div className="pt-3.5 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[12px] text-[#6E6E73] mr-2">Revenue Cap:</span>
                <span className="text-[13.5px] font-semibold text-[#157F3D] tabular-nums">
                  ₹{d.revenue.toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <Button variant="secondary" size="compact" icon={<Users size={13} strokeWidth={1.5} />} onClick={() => setSelectedDealer(d)}>
                  Staff ({d.staff})
                </Button>
                <Button
                  variant={d.status === 'ACTIVE' ? 'destructive' : 'secondary'}
                  size="compact"
                  onClick={() => toggleStatus(d.id, d.name, d.status)}
                >
                  {d.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <SlideOverDrawer
        open={!!selectedDealer}
        onClose={() => setSelectedDealer(null)}
        title={selectedDealer?.name || ''}
        subtitle={
          selectedDealer ? (
            <>
              <span className="font-mono tabular-nums">{selectedDealer.id}</span>
              <StatusBadge status={selectedDealer.status} />
            </>
          ) : null
        }
      >
        {selectedDealer && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="p-3.5 rounded-[8px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Staff Count</div>
                <div className="text-[20px] font-semibold mt-1">{selectedDealer.staff}</div>
              </div>
              <div className="p-3.5 rounded-[8px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Customers</div>
                <div className="text-[20px] font-semibold mt-1">{selectedDealer.customers}</div>
              </div>
            </div>
            <div className="p-4 rounded-[8px] border border-[rgba(0,0,0,0.07)] space-y-2 text-[13.5px]">
              <div className="flex justify-between"><span className="text-[#6E6E73]">Master Admin</span><span className="font-medium">{selectedDealer.admin}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Territory</span><span className="font-medium">{selectedDealer.zone}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Revenue</span><span className="font-semibold tabular-nums">₹{selectedDealer.revenue.toLocaleString('en-IN')}</span></div>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <Modal
        title="Provision Authorized Dealer"
        open={createModal}
        onCancel={() => setCreateModal(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false}>
          <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-3 pb-1.5 border-b border-[rgba(0,0,0,0.07)]">
            Company Profile
          </div>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label="Incorporation Name" name="companyName" rules={[{ required: true, message: 'Company name is required' }]}>
                <Input placeholder="Legal firm name" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Registered Zone" name="zone">
                <Select placeholder="Select primary footprint">
                  <Option value="NCR">Delhi / NCR</Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mt-2 mb-3 pb-1.5 border-b border-[rgba(0,0,0,0.07)]">
            Master Administrator
          </div>
          <div className="text-[12.5px] text-[#0062C4] bg-[#EAF3FF] px-3.5 py-2.5 rounded-[8px] mb-4">
            This profile acts as the root administrator for the newly provisioned dealer portal.
          </div>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label="Admin Full Name" name="adminName" rules={[{ required: true, message: 'Admin name is required' }]}>
                <Input placeholder="Primary point of contact" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Admin Email" name="adminEmail" rules={[{ required: true, type: 'email', message: 'Valid email required' }]}>
                <Input type="email" placeholder="admin@dealer.com" />
              </Form.Item>
            </Col>
          </Row>

          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setCreateModal(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreateDealer}>
              Provision Dealer
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default DealerManagement;
