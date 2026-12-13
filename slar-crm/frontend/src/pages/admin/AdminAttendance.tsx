import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Table, DatePicker, Select, Modal, Form, Input, List, Popconfirm, message } from 'antd';
import dayjs from 'dayjs';
import backendApi from '../../lib/axios';
import { CheckCircle2, XCircle, Calendar, Trash2, Plus } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;

const AdminAttendance: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState<dayjs.Dayjs>(dayjs());
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [isHolidayModalVisible, setIsHolidayModalVisible] = useState(false);
  const [form] = Form.useForm();

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'Attendance Logs'],
      title: 'Attendance Tracker',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Calendar size={14} strokeWidth={1.75} />}
          onClick={() => setIsHolidayModalVisible(true)}
        >
          Manage Holidays
        </Button>
      ),
    },
    []
  );

  const month = selectedMonth.month() + 1;
  const year = selectedMonth.year();
  const daysInMonth = selectedMonth.daysInMonth();

  const { data: matrixData, isLoading } = useQuery({
    queryKey: ['attendance-matrix', month, year],
    queryFn: async () => {
      const res = await backendApi.get('/attendance/matrix', {
        params: { month, year },
      });
      return res.data.data;
    },
  });

  const { data: holidays, refetch: refetchHolidays } = useQuery({
    queryKey: ['holidays', month, year],
    queryFn: async () => {
      const res = await backendApi.get('/holidays', { params: { month, year } });
      return res.data.data;
    },
  });

  const filteredData = React.useMemo(() => {
    if (!matrixData) return [];
    if (roleFilter === 'ALL') return matrixData;
    return matrixData.filter((row: any) => row.user.role === roleFilter);
  }, [matrixData, roleFilter]);

  const handleAddHoliday = async (values: any) => {
    try {
      await backendApi.post('/holidays', {
        date: values.date.format('YYYY-MM-DD'),
        name: values.name,
      });
      message.success('Holiday added');
      form.resetFields();
      refetchHolidays();
    } catch (error: any) {
      message.error(error.response?.data?.message || 'Failed to add holiday');
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await backendApi.delete(`/holidays/${id}`);
      message.success('Holiday removed');
      refetchHolidays();
    } catch {
      message.error('Failed to remove holiday');
    }
  };

  const columns: any[] = [
    {
      title: 'Team Member',
      dataIndex: 'user',
      key: 'user',
      fixed: 'left',
      width: 190,
      render: (user: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{user.name}</div>
          <div className="text-[11.5px] text-[#6E6E73]">{user.role?.replace(/_/g, ' ')}</div>
        </div>
      ),
    },
  ];

  for (let i = 1; i <= daysInMonth; i++) {
    const date = selectedMonth.date(i);
    const dateStr = date.format('YYYY-MM-DD');
    const isWeekend = date.day() === 0 || date.day() === 6;
    const isHoliday = holidays?.some((h: any) => h.date === dateStr);

    columns.push({
      title: i.toString(),
      dataIndex: ['records', i],
      key: `day_${i}`,
      width: 52,
      align: 'center' as const,
      className: isWeekend || isHoliday ? 'bg-[#F9FAFB] dark:bg-white/5' : '',
      render: (record: any) => {
        if (!record) {
          if (isHoliday) {
            return <span className="text-[11px] text-[#B45309] font-semibold">H</span>;
          }
          return <span className="text-[#86868B]/50">—</span>;
        }
        if (record.status === 'PRESENT') {
          return (
            <div className="flex flex-col items-center justify-center">
              <CheckCircle2 size={15} strokeWidth={1.75} className="text-[#157F3D]" />
              <span className="text-[9.5px] text-[#157F3D] font-semibold leading-none mt-0.5" title={record.locationType}>
                {record.locationType?.charAt(0)}
              </span>
            </div>
          );
        }
        return <XCircle size={15} strokeWidth={1.75} className="text-[#B91C1C] mx-auto" />;
      },
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Attendance Tracker
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Monthly presence matrix and geofenced check-in verification
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          <Select value={roleFilter} onChange={setRoleFilter} className="w-full sm:w-[170px]">
            <Option value="ALL">All Roles</Option>
            <Option value="SALESPERSON">Salespersons</Option>
            <Option value="INSTALLATION">Installation</Option>
            <Option value="DOCUMENTATION">Documentation</Option>
            <Option value="CALLING_STAFF">Calling Staff</Option>
            <Option value="PROJECT_HEAD">Project Heads</Option>
          </Select>
          <DatePicker
            picker="month"
            value={selectedMonth}
            onChange={(d) => d && setSelectedMonth(d)}
            allowClear={false}
            className="w-full sm:w-auto"
          />
        </div>
      </div>

      <Card noPadding>
        <Table
          columns={columns}
          dataSource={filteredData}
          rowKey={(record) => record.user.id}
          loading={isLoading}
          scroll={{ x: 'max-content' }}
          pagination={false}
          size="middle"
        />
        <div className="px-5 py-3 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 bg-[#F9FAFB] dark:bg-white/5 flex flex-wrap gap-5 text-[12px] text-[#6E6E73]">
          <div className="flex items-center gap-1.5">
            <CheckCircle2 size={14} strokeWidth={1.75} className="text-[#157F3D]" />
            <span>Present</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#157F3D]">O</span>
            <span>Office Geofence</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#157F3D]">S</span>
            <span>Site Geofence</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#B45309]">H</span>
            <span>Public Holiday</span>
          </div>
        </div>
      </Card>

      <Modal
        title="Manage Holidays"
        open={isHolidayModalVisible}
        onCancel={() => setIsHolidayModalVisible(false)}
        footer={null}
        width={480}
      >
        <Form form={form} onFinish={handleAddHoliday} layout="vertical" requiredMark={false} className="mb-5">
          <div className="flex items-end gap-2">
            <Form.Item name="date" label="Date" rules={[{ required: true }]} className="mb-0 flex-1">
              <DatePicker className="w-full" />
            </Form.Item>
            <Form.Item name="name" label="Holiday Name" rules={[{ required: true }]} className="mb-0 flex-1">
              <Input placeholder="e.g. Diwali" />
            </Form.Item>
            <Button variant="primary" type="submit" icon={<Plus size={15} />} aria-label="Add holiday" />
          </div>
        </Form>

        <List
          header={
            <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
              Holidays in {selectedMonth.format('MMMM YYYY')}
            </span>
          }
          bordered
          dataSource={holidays || []}
          renderItem={(item: any) => (
            <List.Item
              actions={[
                <Popconfirm key="del" title="Remove this holiday?" onConfirm={() => handleDeleteHoliday(item.id)}>
                  <Button variant="ghost" size="icon" icon={<Trash2 size={14} className="text-[#B91C1C]" />} />
                </Popconfirm>,
              ]}
            >
              <div className="flex gap-4 text-[13.5px]">
                <span className="font-semibold tabular-nums">{dayjs(item.date).format('DD MMM')}</span>
                <span>{item.name}</span>
              </div>
            </List.Item>
          )}
          locale={{ emptyText: 'No holidays added for this month' }}
        />
      </Modal>
    </div>
  );
};

export default AdminAttendance;
