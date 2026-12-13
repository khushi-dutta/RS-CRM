import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DatePicker } from 'antd';
import dayjs from 'dayjs';
import backendApi from '../../lib/axios';
import { Calculator, Calendar, UserCheck, Clock } from 'lucide-react';
import { KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const Payroll: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState<dayjs.Dayjs>(dayjs());

  usePageHeader({
    breadcrumbs: ['Finance', 'Staff Payroll'],
    title: 'Staff Payroll',
  });

  const month = selectedMonth.month() + 1;
  const year = selectedMonth.year();

  const { data, isLoading } = useQuery({
    queryKey: ['payroll', month, year],
    queryFn: async () => {
      const res = await backendApi.get('/payroll', { params: { month, year } });
      return res.data.data;
    },
  });

  const payroll = data?.payroll || [];
  const stats = data?.stats || { daysInMonth: 0, weekends: 0, holidayCount: 0, workingDays: 0 };

  const columns = [
    {
      title: 'Team Member',
      dataIndex: 'name',
      key: 'name',
      render: (text: string, record: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</div>
          <div className="text-[11.5px] text-[#6E6E73]">{record.role?.replace(/_/g, ' ')}</div>
        </div>
      ),
    },
    {
      title: 'Base Salary',
      dataIndex: 'monthlySalary',
      key: 'monthlySalary',
      align: 'right' as const,
      render: (val: number) => <span className="tabular-nums">₹{val.toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Daily Rate',
      dataIndex: 'dailyRate',
      key: 'dailyRate',
      align: 'right' as const,
      render: (val: number) => <span className="tabular-nums text-[#6E6E73]">₹{val.toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Working Days',
      dataIndex: 'workingDays',
      key: 'workingDays',
      align: 'center' as const,
      render: (val: number) => <span className="tabular-nums">{val}</span>,
    },
    {
      title: 'Present',
      dataIndex: 'presentDays',
      key: 'presentDays',
      align: 'center' as const,
      render: (val: number) => <span className="tabular-nums font-semibold text-[#157F3D]">{val}</span>,
    },
    {
      title: 'Absent',
      dataIndex: 'absentDays',
      key: 'absentDays',
      align: 'center' as const,
      render: (val: number) => (
        <span className={`tabular-nums ${val > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#6E6E73]'}`}>{val}</span>
      ),
    },
    {
      title: 'Deductions',
      dataIndex: 'deductions',
      key: 'deductions',
      align: 'right' as const,
      render: (val: number) =>
        val > 0 ? (
          <span className="tabular-nums text-[#B91C1C] font-medium">-₹{val.toLocaleString('en-IN')}</span>
        ) : (
          <span className="tabular-nums text-[#6E6E73]">₹0</span>
        ),
    },
    {
      title: 'Final Payout',
      dataIndex: 'finalPayout',
      key: 'finalPayout',
      align: 'right' as const,
      render: (val: number) => <span className="tabular-nums font-semibold text-[#0071E3]">₹{val.toLocaleString('en-IN')}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Staff Payroll
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Automated monthly salary computation derived from verified attendance logs
          </p>
        </div>

        <DatePicker
          picker="month"
          value={selectedMonth}
          onChange={(d) => d && setSelectedMonth(d)}
          allowClear={false}
          className="w-44"
        />
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Days in Month" value={stats.daysInMonth} loading={isLoading} icon={<Calendar size={16} strokeWidth={1.5} />} />
        <KpiCard label="Weekends" value={stats.weekends} loading={isLoading} icon={<Clock size={16} strokeWidth={1.5} />} />
        <KpiCard label="Official Holidays" value={stats.holidayCount} loading={isLoading} icon={<UserCheck size={16} strokeWidth={1.5} />} />
        <KpiCard label="Working Days" value={stats.workingDays} loading={isLoading} trend="Billable basis" trendVariant="info" icon={<Calculator size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <DataTable
        columns={columns}
        dataSource={payroll}
        rowKey="userId"
        loading={isLoading}
        pagination={false}
        emptyTitle="No payroll records"
        emptyDescription="Attendance data for this month has not generated payroll rows yet."
      />
    </div>
  );
};

export default Payroll;
