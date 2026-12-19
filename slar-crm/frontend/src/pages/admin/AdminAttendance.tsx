import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Table, DatePicker, Select, Modal, Form, Input, List, Popconfirm, message } from 'antd';
import dayjs from 'dayjs';
import backendApi from '../../lib/axios';
import { CheckCircle2, XCircle, Calendar, Trash2, Plus } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { LoadError } from '../../components/ui/LoadError';
import { useIsPhone } from '../../hooks/useIsPhone';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { useAuthStore } from '../../store/authStore';
import { errorText } from '../../lib/documents';
import { ROLE_OPTIONS, roleLabel } from '../../lib/roles';

const DAY_STATUSES = [
  { value: 'PRESENT', label: 'Present' },
  { value: 'HALF_DAY', label: 'Half Day' },
  { value: 'PAID_LEAVE', label: 'Paid Leave' },
  { value: 'LEAVE', label: 'Leave' },
  { value: 'ABSENT', label: 'Absent' },
];
/** Short marks for the matrix */
const MARK: Record<string, { text: string; className: string; title: string }> = {
  HALF_DAY: { text: '½', className: 'text-[#B45309]', title: 'Half day' },
  PAID_LEAVE: { text: 'PL', className: 'text-[#1D4ED8] dark:text-[#8AB4FF]', title: 'Paid leave' },
  LEAVE: { text: 'L', className: 'text-[#6D28D9] dark:text-[#C4A7FF]', title: 'Leave' },
};

const AdminAttendance: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState<dayjs.Dayjs>(dayjs());
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [isHolidayModalVisible, setIsHolidayModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [dayForm] = Form.useForm();
  const queryClient = useQueryClient();
  const isPhone = useIsPhone();
  const role = useAuthStore((s) => s.user?.role);
  const dealerId = useAuthStore((s) => s.user?.dealerId);
  // Admins and accountants record leave and half days; holidays belong to the main company
  const canRecord = role === 'ADMIN' || role === 'ACCOUNTANT' || role === 'DEALER_ADMIN';
  const canManageHolidays = (role === 'ADMIN' || role === 'ACCOUNTANT') && !dealerId;
  const [editing, setEditing] = useState<{ user: any; date: string; record?: any } | null>(null);
  const [savingDay, setSavingDay] = useState(false);

  const saveDay = async () => {
    if (!editing) return;
    const values = await dayForm.validateFields();
    setSavingDay(true);
    try {
      await backendApi.post('/attendance/record', { userId: editing.user.id, date: editing.date, ...values });
      message.success(`${editing.user.name}: ${dayjs(editing.date).format('DD MMM')} saved`);
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ['attendance-matrix'] });
    } catch (err) {
      message.error(errorText(err, 'The day was not saved'));
    } finally {
      setSavingDay(false);
    }
  };

  usePageHeader(
    {
      breadcrumbs: [role === 'ACCOUNTANT' ? 'Finance' : role === 'DEALER_ADMIN' ? 'Dealer Portal' : 'Admin', 'Attendance & Leave'],
      title: 'Attendance Tracker',
      primaryAction: canManageHolidays ? (
        <Button
          variant="primary"
          size="compact"
          icon={<Calendar size={14} strokeWidth={1.75} />}
          onClick={() => setIsHolidayModalVisible(true)}
        >
          Manage Holidays
        </Button>
      ) : undefined,
    },
    [canManageHolidays, role]
  );

  const month = selectedMonth.month() + 1;
  const year = selectedMonth.year();
  const daysInMonth = selectedMonth.daysInMonth();

  const matrixQuery = useQuery({
    queryKey: ['attendance-matrix', month, year],
    queryFn: async () => {
      const res = await backendApi.get('/attendance/matrix', {
        params: { month, year },
      });
      return res.data.data;
    },
  });

  const holidaysQuery = useQuery({
    queryKey: ['holidays', month, year],
    queryFn: async () => {
      const res = await backendApi.get('/holidays', { params: { month, year } });
      return res.data.data;
    },
  });

  const { data: matrixData, isLoading } = matrixQuery;
  const { data: holidays, refetch: refetchHolidays } = holidaysQuery;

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
      message.error(errorText(error, 'Failed to add holiday'));
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await backendApi.delete(`/holidays/${id}`);
      message.success('Holiday removed');
      refetchHolidays();
    } catch (error) {
      message.error(errorText(error, 'Failed to remove holiday'));
    }
  };

  const columns: any[] = [
    {
      title: 'Team Member',
      dataIndex: 'user',
      key: 'user',
      fixed: 'left',
      width: isPhone ? 112 : 140,
      render: (user: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{user.name}</div>
          <div className="text-[11px] text-[#6E6E73]">{roleLabel(user.role)}</div>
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
      width: isPhone ? 36 : 25,
      align: 'center' as const,
      className: isWeekend || isHoliday ? 'bg-[#F9FAFB] dark:bg-white/5' : '',
      onCell: (row: any) =>
        canRecord
          ? {
              onClick: () => {
                setEditing({ user: row.user, date: dateStr, record: row.records?.[i] });
                dayForm.setFieldsValue({ status: row.records?.[i]?.status ?? 'PAID_LEAVE', notes: row.records?.[i]?.notes ?? '' });
              },
              className: 'cursor-pointer hover:bg-[#F2F7FD]',
              title: 'Click to record leave, a half day or a correction',
            }
          : {},
      render: (record: any, row: any) => {
        if (!record) {
          if (isHoliday) {
            return <span className="text-[11px] text-[#B45309] font-semibold">H</span>;
          }
          // A past working day with nothing recorded is an absence, the same as in payroll
          const joined = !row.user.createdAt || dateStr >= dayjs(row.user.createdAt).format('YYYY-MM-DD');
          if (!isWeekend && joined && row.user.isActive && date.isBefore(dayjs(), 'day')) {
            return (
              <span title="Nothing recorded: counted as absent">
                <XCircle size={15} strokeWidth={1.75} className="text-[#B91C1C] mx-auto opacity-60" />
              </span>
            );
          }
          return <span className="text-[#86868B]">—</span>;
        }
        const mark = MARK[record.status];
        if (mark) {
          return <span className={`text-[11px] font-semibold ${mark.className}`} title={mark.title}>{mark.text}</span>;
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
          <Select
            value={roleFilter}
            onChange={setRoleFilter}
            className="w-full sm:w-[170px]"
            options={[
              { value: 'ALL', label: 'All Roles' },
              ...ROLE_OPTIONS.filter((r) => matrixData?.some((row: any) => row.user.role === r.value)),
            ]}
          />
          <DatePicker
            picker="month"
            value={selectedMonth}
            onChange={(d) => d && setSelectedMonth(d)}
            allowClear={false}
            className="w-full sm:w-auto"
          />
        </div>
      </div>

      <LoadError queries={[matrixQuery, holidaysQuery]} message="The attendance could not be loaded" />

      <Card noPadding>
        <Table
          className="attendance-matrix"
          tableLayout="fixed"
          locale={{ emptyText: matrixQuery.isLoadingError ? 'Not loaded' : 'No team members' }}
          columns={columns}
          dataSource={filteredData}
          rowKey={(record) => record.user.id}
          loading={isLoading}
          // Fits a laptop without scrolling; a phone scrolls the days beside the names
          scroll={{ x: isPhone ? 112 + daysInMonth * 36 : 140 + daysInMonth * 25 }}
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
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#B45309]">½</span>
            <span>Half Day</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#1D4ED8] dark:text-[#8AB4FF]">PL</span>
            <span>Paid Leave</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold text-[#6D28D9] dark:text-[#C4A7FF]">L</span>
            <span>Leave</span>
          </div>
          <div className="flex items-center gap-1.5">
            <XCircle size={14} strokeWidth={1.75} className="text-[#B91C1C]" />
            <span>Absent</span>
          </div>
          {canRecord && <span className="text-[#86868B]">Click a day to record leave or a half day.</span>}
        </div>
      </Card>

      <Modal
        title={editing ? `${editing.user.name}: ${dayjs(editing.date).format('ddd, DD MMM YYYY')}` : ''}
        open={!!editing}
        onCancel={() => setEditing(null)}
        onOk={saveDay}
        okText="Save"
        confirmLoading={savingDay}
        width={400}
        destroyOnHidden
      >
        <Form form={dayForm} layout="vertical" requiredMark={false}>
          <Form.Item name="status" label="Day" rules={[{ required: true }]}>
            <Select options={DAY_STATUSES} />
          </Form.Item>
          <Form.Item name="notes" label="Note (optional)">
            <Input.TextArea rows={2} maxLength={500} placeholder="e.g. Sick leave, doctor's note received" />
          </Form.Item>
        </Form>
        {editing?.record?.locationType && editing.record.locationType !== 'MANUAL' && (
          <p className="text-[12px] text-[#6E6E73] m-0">
            Checked in by GPS at {editing.record.locationType === 'OFFICE' ? 'the office' : 'a site'}. Saving replaces it.
          </p>
        )}
      </Modal>

      <Modal
        title="Manage Holidays"
        open={isHolidayModalVisible}
        onCancel={() => setIsHolidayModalVisible(false)}
        footer={null}
        width={480}
      >
        <Form form={form} onFinish={handleAddHoliday} layout="vertical" requiredMark={false} className="mb-5">
          <div className="flex flex-wrap sm:flex-nowrap items-end gap-2">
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
                  <Button variant="ghost" size="icon" aria-label={`Remove ${item.name}`} icon={<Trash2 size={14} className="text-[#B91C1C]" />} />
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
