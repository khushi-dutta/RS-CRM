import React, { useMemo, useState } from 'react';
import { Modal, Form, Input, Select, message, Popconfirm } from 'antd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Plus, Trash2, Edit2, Key } from 'lucide-react';
import { roleLabel } from '../../lib/roles';
import TemporaryPasswordModal, { TemporaryPassword } from '../../components/TemporaryPasswordModal';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;

export const DealerTeam: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any>(null);
  const [temporaryPassword, setTemporaryPassword] = useState<TemporaryPassword | null>(null);
  const [form] = Form.useForm();

  const openAdd = () => {
    setEditingUser(null);
    form.resetFields();
    setIsModalOpen(true);
  };

  usePageHeader(
    {
      breadcrumbs: ['Dealer Portal', 'Manage Team'],
      title: 'Team Management',
      primaryAction: (
        <Button variant="primary" size="compact" icon={<Plus size={14} strokeWidth={1.75} />} onClick={openAdd}>
          Add Staff
        </Button>
      ),
    },
    []
  );

  const teamQuery = useQuery({
    queryKey: ['dealerTeam'],
    queryFn: async () => {
      const res = await api.get(`/dealer/team`);
      return res.data.data;
    },
  });

  const { data: team = [], isLoading } = teamQuery;

  const saveMutation = useMutation({
    mutationFn: async (values: any) => {
      if (editingUser) {
        return api.put(`/dealer/team/${editingUser.id}`, values);
      }
      return api.post(`/dealer/team`, values);
    },
    onSuccess: (res) => {
      if (editingUser) {
        message.success('Team member updated');
      } else {
        const { data, temporaryPassword: password, reactivated } = res.data;
        if (reactivated) message.success(`${data.name} is back on the team with a new temporary password`);
        setTemporaryPassword({ name: data.name, email: data.email, password });
      }
      queryClient.invalidateQueries({ queryKey: ['dealerTeam'] });
      setIsModalOpen(false);
      form.resetFields();
    },
    onError: (err: any) => {
      message.error(errorText(err, 'Failed to save'));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) =>
      api.delete(`/dealer/team/${id}`),
    onSuccess: () => {
      message.success('User access revoked');
      queryClient.invalidateQueries({ queryKey: ['dealerTeam'] });
    },
    onError: (err: any) => message.error(errorText(err, 'The user could not be removed')),
  });

  const resetPassword = async (record: any) => {
    try {
      const { data: res } = await api.post(`/dealer/team/${record.id}/reset-password`);
      setTemporaryPassword({ name: record.name, email: record.email, password: res.temporaryPassword });
    } catch (err) {
      message.error(errorText(err, 'The password was not reset'));
    }
  };

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return team;
    return team.filter(
      (u: any) => u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q) || u.role?.toLowerCase().includes(q)
    );
  }, [team, searchText]);

  const columns = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    { title: 'Email', dataIndex: 'email', key: 'email', render: (t: string) => <span className="text-[#6E6E73]">{t}</span> },
    { title: 'Phone', dataIndex: 'phone', key: 'phone', render: (t: string) => <span className="tabular-nums text-[#6E6E73]">{t || '—'}</span> },
    {
      title: 'Role',
      dataIndex: 'role',
      key: 'role',
      render: (role: string) => <StatusBadge status="INFO" dot={false} label={roleLabel(role)} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, record: any) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Edit staff"
            icon={<Edit2 size={14} strokeWidth={1.5} />}
            onClick={() => {
              setEditingUser(record);
              form.setFieldsValue(record);
              setIsModalOpen(true);
            }}
          />
          <Popconfirm
            title={`Reset password for ${record.name}?`}
            description="Their existing password will immediately stop working."
            okText="Reset"
            disabled={record.role === 'DEALER_ADMIN'}
            onConfirm={() => resetPassword(record)}
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Reset password"
              icon={<Key size={14} strokeWidth={1.5} />}
              disabled={record.role === 'DEALER_ADMIN'}
            />
          </Popconfirm>
          <Popconfirm
            title="Revoke access for this user?"
            description="Their open leads, visits and tasks go to a colleague with the same role."
            disabled={record.role === 'DEALER_ADMIN'}
            onConfirm={() => deleteMutation.mutate(record.id)}
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Revoke access"
              icon={<Trash2 size={14} strokeWidth={1.5} className="text-[#B91C1C]" />}
              disabled={record.role === 'DEALER_ADMIN'}
            />
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Team Management
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage dealership staff across calling, sales, and field operations
        </p>
      </div>

      <LoadError queries={[teamQuery]} message="Your team could not be loaded" />

      <DataTable
        dataSource={filtered}
        columns={columns}
        rowKey="id"
        loading={isLoading}
        failed={teamQuery.isLoadingError}
        emptyTitle="No team members"
        emptyDescription="Add staff members to collaborate within your dealer workspace."
        emptyActionLabel="Add Staff"
        onEmptyAction={openAdd}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search team member...',
        }}
      />

      <Modal
        title={editingUser ? 'Edit Staff Member' : 'Add Staff Member'}
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        footer={null}
        width={460}
      >
        <Form
          form={form}
          layout="vertical"
          validateTrigger={['onBlur', 'onSubmit']}
          requiredMark={false}
          onFinish={(values) => saveMutation.mutate(values)}
        >
          <Form.Item name="name" label="Full Name" rules={[{ required: true, message: 'Name is required' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="email" label="Email Address" rules={[{ required: true, type: 'email', message: 'Valid email required' }]}>
            <Input type="email" />
          </Form.Item>
          <Form.Item name="phone" label="Phone Number" rules={[{ required: true, message: 'Phone is required' }]}>
            <Input className="tabular-nums" />
          </Form.Item>
          <Form.Item name="role" label="Role" rules={[{ required: true, message: 'Role is required' }]}>
            <Select disabled={editingUser?.role === 'DEALER_ADMIN'}>
              {editingUser?.role === 'DEALER_ADMIN' && <Option value="DEALER_ADMIN">Dealer Admin</Option>}
              <Option value="DEALER_STAFF">General Staff</Option>
              <Option value="CALLING_STAFF">Calling / Lead Gen</Option>
              <Option value="SALESPERSON">Field Salesperson</Option>
              <Option value="DOCUMENTATION">Documentation Agent</Option>
              <Option value="INSTALLATION">Installation Engineer</Option>
              <Option value="WAREHOUSE">Warehouse Manager</Option>
              <Option value="ACCOUNTANT">Accountant</Option>
            </Select>
          </Form.Item>
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setIsModalOpen(false)} disabled={saveMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={saveMutation.isPending}>
              {editingUser ? 'Save Changes' : 'Create Staff'}
            </Button>
          </div>
        </Form>
      </Modal>

      <TemporaryPasswordModal account={temporaryPassword} onClose={() => setTemporaryPassword(null)} />
    </div>
  );
};

export default DealerTeam;
