import React, { useMemo, useState } from 'react';
import { Modal, Select, Form, Input, Row, Col, message, Popconfirm } from 'antd';
import { UserPlus, Key, EyeOff, UserCheck, Edit, Mail, Phone, MapPin, Shield, Building2 } from 'lucide-react';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { errorText } from '../../lib/documents';
import { ROLE_OPTIONS, roleLabel, rolesFor } from '../../lib/roles';
import TemporaryPasswordModal, { TemporaryPassword } from '../../components/TemporaryPasswordModal';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { DataTable } from '../../components/ui/DataTable';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;

const loginTime = (at?: string | null) => (at ? dayjs(at).format('DD MMM YYYY, h:mm A') : null);

const UserManagement: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [statusTab, setStatusTab] = useState('ALL');
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [createModal, setCreateModal] = useState(false);
  const [deactivateModal, setDeactivateModal] = useState<any>(null);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [form] = Form.useForm();
  const [editForm] = Form.useForm();
  const [editingUser, setEditingUser] = useState<any>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<TemporaryPassword | null>(null);
  const [saving, setSaving] = useState(false);
  const [reassignUserId, setReassignUserId] = useState<string | undefined>(undefined);
  const [deactivating, setDeactivating] = useState(false);

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'User Management'],
      title: 'User Management',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<UserPlus size={15} strokeWidth={1.75} />}
          onClick={() => setCreateModal(true)}
        >
          Provision Profile
        </Button>
      ),
    },
    []
  );

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: async () => {
      const res = await backendApi.get('/admin/users', { params: { limit: 1000 } });
      return res.data.data || [];
    },
  });

  const { data: users = [], isLoading, refetch } = usersQuery;

  const { data: zones = [] } = useQuery({
    queryKey: ['zones'],
    queryFn: async () => {
      const res = await backendApi.get('/zones');
      return res.data.data || [];
    },
  });

  const { data: dealers = [] } = useQuery<any[]>({
    queryKey: ['admin-dealers'],
    queryFn: async () => (await backendApi.get('/admin/dealers')).data?.data || [],
  });
  const companyOptions = dealers.filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.name }));

  const createRole = Form.useWatch('role', form);
  const createDealerId = Form.useWatch('dealerId', form);
  const editDealerId = Form.useWatch('dealerId', editForm);
  const editRole = Form.useWatch('role', editForm);

  const filteredUsers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return users.filter((u: any) => {
      const matchSearch =
        !q ||
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.role?.toLowerCase().includes(q);
      const matchStatus =
        statusTab === 'ALL' ||
        (statusTab === 'ACTIVE' && u.isActive) ||
        (statusTab === 'INACTIVE' && !u.isActive);
      const matchRole = roleFilter === 'ALL' || u.role === roleFilter;
      return matchSearch && matchStatus && matchRole;
    });
  }, [users, searchText, statusTab, roleFilter]);

  const handleCreate = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const { data: res } = await backendApi.post('/admin/users', values);
      setTemporaryPassword({ name: res.data.name, email: res.data.email, password: res.temporaryPassword });
      setCreateModal(false);
      form.resetFields();
      refetch();
    } catch (error: any) {
      if (error.errorFields) return;
      message.error(errorText(error, 'Failed to create user'));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = async () => {
    try {
      const values = await editForm.validateFields();
      setSaving(true);
      // A cleared box is sent as empty, not left out
      await backendApi.put(`/admin/users/${editingUser.id}`, {
        ...values,
        zoneId: values.zoneId ?? null,
        dealerId: values.dealerId ?? null,
        monthlySalary: values.monthlySalary || 0,
      });
      message.success('User profile updated');
      setEditingUser(null);
      refetch();
    } catch (error: any) {
      if (error.errorFields) return;
      message.error(errorText(error, 'Failed to update user'));
    } finally {
      setSaving(false);
    }
  };

  const fallbackCandidates = useMemo(() => {
    if (!deactivateModal) return [];
    return users.filter(
      (u: any) =>
        u.isActive &&
        u.id !== deactivateModal.id &&
        u.role === deactivateModal.role &&
        (deactivateModal.dealerId ? u.dealerId === deactivateModal.dealerId : !u.dealerId)
    );
  }, [users, deactivateModal]);

  const handleDeactivate = async () => {
    if (!deactivateModal) return;

    try {
      setDeactivating(true);
      const { data: res } = await backendApi.delete(`/admin/users/${deactivateModal.id}`, { data: { reassignToId: reassignUserId } });
      message.success(`${deactivateModal.name}: ${res.message || 'User deactivated'}`);
      setDeactivateModal(null);
      setReassignUserId(undefined);
      refetch();
    } catch (error: any) {
      message.error(errorText(error, 'Failed to deactivate user'));
    } finally {
      setDeactivating(false);
    }
  };

  const reactivate = async (record: any) => {
    try {
      await backendApi.put(`/admin/users/${record.id}`, { isActive: true });
      message.success(`${record.name} can sign in again`);
      setSelectedUser(null);
      refetch();
    } catch (error) {
      message.error(errorText(error, 'The user was not reactivated'));
    }
  };

  const openEditor = (record: any) => {
    editForm.resetFields();
    editForm.setFieldsValue(record);
    setEditingUser(record);
  };

  const resetPassword = async (record: any) => {
    try {
      const { data: res } = await backendApi.post(`/admin/users/${record.id}/reset-password`);
      setTemporaryPassword({ name: record.name, email: record.email, password: res.temporaryPassword });
    } catch (error: any) {
      message.error(errorText(error, 'Failed to reset the password'));
    }
  };

  const columns = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      render: (t: string, r: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</div>
          <div className="text-[12px] text-[#6E6E73]">{r.email}</div>
          {r.dealer && <div className="text-[11.5px] text-[#86868B]">{r.dealer.companyName}</div>}
        </div>
      ),
    },
    {
      title: 'Role',
      dataIndex: 'role',
      key: 'role',
      render: (t: string) => <StatusBadge status={t} label={roleLabel(t)} dot={false} />,
    },
    {
      title: 'Zone',
      dataIndex: 'zone',
      key: 'zone',
      render: (z: any) => <span className="text-[#6E6E73]">{z?.name || (typeof z === 'string' ? z : '—')}</span>,
    },
    {
      title: 'Status',
      dataIndex: 'isActive',
      key: 'status',
      render: (isActive: boolean) => (
        <StatusBadge status={isActive ? 'ACTIVE' : 'INACTIVE'} label={isActive ? 'Active' : 'Inactive'} />
      ),
    },
    {
      title: 'Monthly Salary',
      dataIndex: 'monthlySalary',
      key: 'monthlySalary',
      align: 'right' as const,
      render: (val: number) => (
        <span className="tabular-nums font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
          ₹{(val || 0).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      title: 'Last Login',
      dataIndex: 'lastLoginAt',
      key: 'lastLoginAt',
      render: (t: string) => <span className="text-[#6E6E73] tabular-nums">{loginTime(t) || 'Never'}</span>,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: unknown, r: any) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit user"
            onClick={() => openEditor(r)}
            icon={<Edit size={14} strokeWidth={1.5} />}
          />
          <Popconfirm
            title={`Reset password for ${r.name}?`}
            description="Their existing password will immediately stop working."
            okText="Reset"
            onConfirm={() => resetPassword(r)}
          >
            <Button variant="ghost" size="icon" aria-label="Reset password" icon={<Key size={14} strokeWidth={1.5} />} />
          </Popconfirm>
          {!r.isActive && (
            <Popconfirm title={`Let ${r.name} sign in again?`} okText="Reactivate" onConfirm={() => reactivate(r)}>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Reactivate user"
                icon={<UserCheck size={14} strokeWidth={1.5} className="text-[#157F3D]" />}
              />
            </Popconfirm>
          )}
          {r.isActive && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Deactivate user"
              onClick={() => {
                setReassignUserId(undefined);
                setDeactivateModal(r);
              }}
              icon={<EyeOff size={14} strokeWidth={1.5} className="text-[#B91C1C]" />}
            />
          )}
        </div>
      ),
    },
  ];

  const activeCount = users.filter((u: any) => u.isActive).length;
  const inactiveCount = users.length - activeCount;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            User Configuration Console
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Manage employee access roles, operational zones, and credentials
          </p>
        </div>
      </div>

      <LoadError queries={[usersQuery]} message="The users could not be loaded" />

      <DataTable
        columns={columns}
        dataSource={filteredUsers}
        loading={isLoading}
        failed={usersQuery.isLoadingError}
        rowKey="id"
        onRowClick={(record) => setSelectedUser(record)}
        emptyTitle="No matching users"
        emptyDescription="Adjust your search or role filters to view employee profiles."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search name, email, or role...',
          activeTab: statusTab,
          onTabChange: setStatusTab,
          tabs: [
            { key: 'ALL', label: 'All', count: users.length },
            { key: 'ACTIVE', label: 'Active', count: activeCount },
            { key: 'INACTIVE', label: 'Inactive', count: inactiveCount },
          ],
          filters: (
            <Select
              value={roleFilter}
              onChange={setRoleFilter}
              style={{ minWidth: 160 }}
              options={[{ value: 'ALL', label: 'All Roles' }, ...ROLE_OPTIONS]}
            />
          ),
        }}
      />

      {/* User Detail Slide-Over Drawer */}
      <SlideOverDrawer
        open={!!selectedUser}
        onClose={() => setSelectedUser(null)}
        title={selectedUser?.name || ''}
        subtitle={selectedUser ? <StatusBadge status={selectedUser.isActive ? 'ACTIVE' : 'INACTIVE'} /> : null}
        headerExtra={
          selectedUser ? (
            <Button
              variant="secondary"
              size="compact"
              onClick={() => {
                openEditor(selectedUser);
                setSelectedUser(null);
              }}
            >
              Edit Profile
            </Button>
          ) : null
        }
        tabs={
          selectedUser
            ? [
                {
                  key: 'overview',
                  label: 'Overview',
                  content: (
                    <div className="space-y-4">
                      <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] dark:border-white/10 space-y-3">
                        <div className="flex items-center gap-2.5 text-[13.5px]">
                          <Mail size={15} strokeWidth={1.5} className="text-[#86868B]" />
                          <span>{selectedUser.email}</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[13.5px] tabular-nums">
                          <Phone size={15} strokeWidth={1.5} className="text-[#86868B]" />
                          <span>{selectedUser.phone || 'Not provided'}</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[13.5px]">
                          <MapPin size={15} strokeWidth={1.5} className="text-[#86868B]" />
                          <span>Zone: {selectedUser.zone?.name || (typeof selectedUser.zone === 'string' ? selectedUser.zone : 'Unassigned')}</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[13.5px]">
                          <Shield size={15} strokeWidth={1.5} className="text-[#86868B]" />
                          <span>Role: {roleLabel(selectedUser.role)}</span>
                        </div>
                        <div className="flex items-center gap-2.5 text-[13.5px]">
                          <Building2 size={15} strokeWidth={1.5} className="text-[#86868B]" />
                          <span>Company: {selectedUser.dealer?.companyName || 'Main company'}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 tabular-nums">
                        <div className="p-3.5 rounded-[10px] border border-[rgba(0,0,0,0.07)] dark:border-white/10">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Monthly Salary</div>
                          <div className="text-[18px] font-semibold mt-1">₹{(selectedUser.monthlySalary || 0).toLocaleString('en-IN')}</div>
                        </div>
                        <div className="p-3.5 rounded-[10px] border border-[rgba(0,0,0,0.07)] dark:border-white/10">
                          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Last Login</div>
                          <div className="text-[14px] font-medium mt-1.5">{loginTime(selectedUser.lastLoginAt) || 'Never'}</div>
                        </div>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'audit',
                  label: 'Security',
                  content: (
                    <div className="space-y-3">
                      <p className="text-[13px] text-[#6E6E73]">
                        Resetting the password generates a one-time temporary credential and revokes the existing password immediately.
                      </p>
                      <Popconfirm
                        title={`Reset password for ${selectedUser.name}?`}
                        description="Their existing password will immediately stop working."
                        okText="Reset"
                        onConfirm={() => resetPassword(selectedUser)}
                      >
                        <Button variant="secondary" icon={<Key size={14} />}>
                          Generate Temporary Password
                        </Button>
                      </Popconfirm>
                    </div>
                  ),
                },
              ]
            : undefined
        }
      />

      {/* CREATE MODAL */}
      <Modal
        title="Provision Employee Profile"
        open={createModal}
        onCancel={() => setCreateModal(false)}
        footer={null}
        width={640}
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false}>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label="Full Name" name="name" rules={[{ required: true, message: 'Full name is required' }]}>
                <Input placeholder="Legal name" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Corporate Email" name="email" rules={[{ required: true, type: 'email', message: 'Valid email is required' }]}>
                <Input type="email" placeholder="name@company.com" />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item label="Phone Number" name="phone">
                <Input placeholder="+91 ..." className="tabular-nums" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Authorization Role" name="role" rules={[{ required: true, message: 'Select a role' }]}>
                <Select placeholder="Select role" options={rolesFor(createDealerId)} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="Company" name="dealerId" extra="Leave empty for the main company.">
            <Select allowClear showSearch optionFilterProp="label" placeholder="Main company" options={companyOptions} />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item
                label="Operational Zone"
                name="zoneId"
                rules={createRole === 'SALESPERSON' ? [{ required: true, message: 'Zone is required for salespeople' }] : undefined}
              >
                <Select allowClear placeholder="Assign zone">
                  {zones.map((z: any) => (
                    <Option key={z.id} value={z.id}>
                      {z.name}{z.city ? ` (${z.city})` : ''}
                    </Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Monthly Salary (₹)" name="monthlySalary">
                <Input type="number" placeholder="0" className="tabular-nums" />
              </Form.Item>
            </Col>
          </Row>
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setCreateModal(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleCreate}>
              Create Account
            </Button>
          </div>
        </Form>
      </Modal>

      {/* EDIT MODAL */}
      <Modal
        title="Edit Employee Profile"
        open={!!editingUser}
        onCancel={() => setEditingUser(null)}
        footer={null}
        width={640}
      >
        <Form form={editForm} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false}>
          <Row gutter={16}>
            <Col xs={24} sm={12}><Form.Item label="Full Name" name="name" rules={[{ required: true, whitespace: true, message: 'Full name is required' }]}><Input /></Form.Item></Col>
            <Col xs={24} sm={12}><Form.Item label="Corporate Email" name="email" rules={[{ required: true, type: 'email', message: 'Valid email is required' }]}><Input type="email" /></Form.Item></Col>
          </Row>
          <Row gutter={16}>
            <Col xs={24} sm={12}><Form.Item label="Phone Number" name="phone"><Input className="tabular-nums" /></Form.Item></Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Authorization Role" name="role" rules={[{ required: true, message: 'Select a role' }]}>
                <Select options={rolesFor(editDealerId)} />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item label="Company" name="dealerId" extra="Leave empty for the main company.">
            <Select allowClear showSearch optionFilterProp="label" placeholder="Main company" options={companyOptions} />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item
                label="Operational Zone"
                name="zoneId"
                rules={editRole === 'SALESPERSON' ? [{ required: true, message: 'Zone is required for salespeople' }] : undefined}
              >
                <Select allowClear placeholder="Assign zone">
                  {zones.map((z: any) => (
                    <Option key={z.id} value={z.id}>
                      {z.name}{z.city ? ` (${z.city})` : ''}
                    </Option>
                  ))}
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item label="Monthly Salary (₹)" name="monthlySalary">
                <Input type="number" className="tabular-nums" />
              </Form.Item>
            </Col>
          </Row>
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setEditingUser(null)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={handleEdit}>
              Save Changes
            </Button>
          </div>
        </Form>
      </Modal>

      {/* DEACTIVATE & REASSIGN MODAL */}
      <Modal
        title={`Deactivate User — ${deactivateModal?.name || ''}`}
        open={!!deactivateModal}
        onCancel={() => {
          if (deactivating) return;
          setDeactivateModal(null);
          setReassignUserId(undefined);
        }}
        footer={null}
        width={480}
      >
        <div className="bg-[#FEECEC] text-[#B91C1C] px-3.5 py-2.5 rounded-[8px] text-[12.5px] mb-4">
          <strong className="block mb-0.5">Session & Access Revocation</strong>
          This signs them out at once and blocks sign-in. Their open leads, visits, customers and tasks go to a colleague with the same role.
        </div>

        {deactivateModal && (
          <Form layout="vertical" requiredMark={false}>
            <Form.Item
              label="Who takes over their open work?"
              extra={fallbackCandidates.length ? 'Leave empty and the colleague with the least open work gets it.' : undefined}
            >
              <Select
                showSearch
                optionFilterProp="label"
                allowClear
                placeholder={fallbackCandidates.length ? 'Least busy colleague' : 'Nobody else has this role'}
                value={reassignUserId}
                onChange={(val) => setReassignUserId(val)}
                disabled={fallbackCandidates.length === 0}
                options={fallbackCandidates.map((u: any) => ({
                  value: u.id,
                  label: `${u.name} (${u.email})`,
                }))}
              />
            </Form.Item>
          </Form>
        )}

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
          <Button
            variant="secondary"
            disabled={deactivating}
            onClick={() => {
              setDeactivateModal(null);
              setReassignUserId(undefined);
            }}
          >
            Cancel
          </Button>
          <Button variant="destructive-solid" loading={deactivating} onClick={handleDeactivate}>
            Confirm Deactivation
          </Button>
        </div>
      </Modal>

      <TemporaryPasswordModal account={temporaryPassword} onClose={() => setTemporaryPassword(null)} />
    </div>
  );
};

export default UserManagement;
