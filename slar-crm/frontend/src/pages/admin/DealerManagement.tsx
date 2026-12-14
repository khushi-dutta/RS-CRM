import React, { useState } from 'react';
import { Row, Col, Input, Modal, Form, message, Alert } from 'antd';
import { Store, Users, Building2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const DealerManagement: React.FC = () => {
  const [createModal, setCreateModal] = useState(false);
  const [selectedDealer, setSelectedDealer] = useState<any>(null);
  const [tempPasswordInfo, setTempPasswordInfo] = useState<{ email: string; password: string } | null>(null);
  const [form] = Form.useForm();
  const queryClient = useQueryClient();

  const { data: dealers = [], isLoading } = useQuery<any[]>({
    queryKey: ['admin-dealers'],
    queryFn: async () => (await api.get('/admin/dealers')).data?.data || [],
  });

  const createDealerMutation = useMutation({
    mutationFn: (payload: any) => api.post('/admin/dealers', payload),
    onSuccess: (res: any) => {
      const created = res.data?.data;
      const tempPw = res.data?.temporaryPassword;
      message.success(`Dealer ${created?.name || ''} provisioned.`);
      setCreateModal(false);
      form.resetFields();
      queryClient.invalidateQueries({ queryKey: ['admin-dealers'] });
      if (tempPw && created?.adminEmail) {
        setTempPasswordInfo({ email: created.adminEmail, password: tempPw });
      }
    },
    onError: (err) => message.error(errorText(err, 'Could not provision dealer.')),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch(`/admin/dealers/${id}`, { isActive }),
    onSuccess: (_res, vars) => {
      message.info(`Dealer ${vars.isActive ? 'reactivated' : 'deactivated'}`);
      queryClient.invalidateQueries({ queryKey: ['admin-dealers'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not update dealer status.')),
  });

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

  const handleCreateDealer = async () => {
    const values = await form.validateFields();
    createDealerMutation.mutate(values);
  };

  const totalRevenue = dealers.reduce((s, d) => s + Number(d.revenue || 0), 0);
  const totalCustomers = dealers.reduce((s, d) => s + Number(d.customers || 0), 0);
  const activeCount = dealers.filter((d) => d.status === 'ACTIVE').length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Network Dealer Hub
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage authorized partner franchises, regional administrators, and collected revenue
        </p>
      </div>

      {tempPasswordInfo && (
        <Alert
          type="info"
          showIcon
          closable
          onClose={() => setTempPasswordInfo(null)}
          message={`Temporary password generated for ${tempPasswordInfo.email}`}
          description={
            <span>
              Share this one-time password securely with the Dealer Admin: <strong className="font-mono select-all">{tempPasswordInfo.password}</strong> (they will be required to change it on first login).
            </span>
          }
        />
      )}

      <KpiStrip cols={4}>
        <KpiCard label="Total Dealers" value={dealers.length} loading={isLoading} hint={`${activeCount} currently active`} icon={<Building2 size={16} strokeWidth={1.5} />} />
        <KpiCard label="Active Branches" value={activeCount} loading={isLoading} trend="Operational" trendVariant="success" icon={<Store size={16} strokeWidth={1.5} />} />
        <KpiCard label="Partner Customers" value={totalCustomers.toLocaleString('en-IN')} loading={isLoading} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard label="Network Revenue" value={`₹${(totalRevenue / 100000).toFixed(1)}L`} loading={isLoading} trendVariant="info" trend="Realized" />
      </KpiStrip>

      {!isLoading && dealers.length === 0 ? (
        <Card>
          <EmptyState
            title="No dealers provisioned yet"
            description="Provision an authorized dealer branch and its master administrator account."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {dealers.map((d) => (
            <Card
              key={d.id}
              loading={isLoading}
              onClick={() => setSelectedDealer(d)}
              className={d.status === 'INACTIVE' ? 'opacity-75' : ''}
            >
              <div className="flex justify-between items-start gap-3 mb-4">
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0 truncate">
                    {d.name}
                  </h3>
                  <span className="font-mono text-[11.5px] text-[#6E6E73] tabular-nums">{d.id.slice(0, 8)} · {d.zone}</span>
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
                  <span className="text-[12px] text-[#6E6E73] mr-2">Collected Revenue:</span>
                  <span className="text-[13.5px] font-semibold text-[#157F3D] tabular-nums">
                    ₹{Number(d.revenue || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <Button variant="secondary" size="compact" icon={<Users size={13} strokeWidth={1.5} />} onClick={() => setSelectedDealer(d)}>
                    Staff ({d.staff})
                  </Button>
                  <Button
                    variant={d.status === 'ACTIVE' ? 'destructive' : 'secondary'}
                    size="compact"
                    loading={toggleMutation.isPending}
                    onClick={() => toggleMutation.mutate({ id: d.id, isActive: d.status !== 'ACTIVE' })}
                  >
                    {d.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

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
              <div className="flex justify-between"><span className="text-[#6E6E73]">Admin Email</span><span className="font-medium">{selectedDealer.adminEmail}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Address / Territory</span><span className="font-medium">{selectedDealer.zone}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Revenue</span><span className="font-semibold tabular-nums">₹{Number(selectedDealer.revenue || 0).toLocaleString('en-IN')}</span></div>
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
              <Form.Item label="Phone" name="phone" rules={[{ required: true, message: 'Phone is required' }]}>
                <Input placeholder="+91 98765 43210" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="Territory / Office Address" name="address" rules={[{ required: true, message: 'Address is required' }]}>
                <Input placeholder="City / Region / Address" />
              </Form.Item>
            </Col>
          </Row>

          <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mt-2 mb-3 pb-1.5 border-b border-[rgba(0,0,0,0.07)]">
            Master Administrator
          </div>
          <div className="text-[12.5px] text-[#0062C4] bg-[#EAF3FF] px-3.5 py-2.5 rounded-[8px] mb-4">
            Creates the dealer organization and a Dealer Admin login with a one-time temporary password.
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
            <Button variant="primary" loading={createDealerMutation.isPending} onClick={handleCreateDealer}>
              Provision Dealer
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default DealerManagement;
