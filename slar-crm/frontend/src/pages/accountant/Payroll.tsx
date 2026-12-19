import React, { useState } from 'react';
import { Alert, DatePicker } from 'antd';
import dayjs, { Dayjs } from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { Calendar, Coins, Download, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { errorText, saveCsv } from '../../lib/documents';
import { Badge, Button, Card, DataTable, KpiCard, KpiStrip, usePageHeader } from '../../components/ui';

interface PayrollRow {
  userId: string;
  name: string;
  role: string;
  monthlySalary: number;
  dailyRate: number;
  workingDays: number;
  elapsedWorkingDays: number;
  presentDays: number;
  halfDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  weekendHolidayDays: number;
  absentDays: number;
  deductions: number;
  overtimePay: number;
  finalPayout: number;
  joinedOn?: string;
  leftOn?: string | null;
}

const Payroll: React.FC = () => {
  const [selectedMonth, setSelectedMonth] = useState<Dayjs>(dayjs());

  const month = selectedMonth.month() + 1;
  const year = selectedMonth.year();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['payroll', month, year],
    queryFn: async () => {
      const res = await api.get('/payroll', { params: { month, year } });
      return res.data?.data;
    },
  });

  const rows: PayrollRow[] = data?.payroll || [];
  const stats = data?.stats || {};
  const rules = data?.rules || {};

  const totalPayout = rows.reduce((s, r) => s + Number(r.finalPayout || 0), 0);
  const totalOvertime = rows.reduce((s, r) => s + Number(r.overtimePay || 0), 0);

  const exportCsv = () => {
    const headers = [
      'Employee',
      'Role',
      'Monthly Salary',
      'Daily Rate',
      'Working Days',
      'Elapsed Working Days',
      'Present Days',
      'Half Days',
      'Paid Leave',
      'Unpaid Leave',
      'Weekend/Holiday Work',
      'Absent Days',
      'Deductions',
      'Overtime Pay',
      'Final Payout',
    ];
    const csvRows = rows.map((r) => [
      r.name,
      r.role,
      r.monthlySalary,
      r.dailyRate,
      r.workingDays,
      r.elapsedWorkingDays,
      r.presentDays,
      r.halfDays,
      r.paidLeaveDays,
      r.unpaidLeaveDays,
      r.weekendHolidayDays,
      r.absentDays,
      r.deductions,
      r.overtimePay,
      r.finalPayout,
    ]);
    saveCsv(`payroll-${year}-${String(month).padStart(2, '0')}.csv`, headers, csvRows);
  };

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Payroll'],
      title: 'Payroll Management',
      primaryAction: (
        <Button variant="secondary" size="compact" icon={<Download size={14} />} onClick={exportCsv} disabled={!rows.length}>
          Export CSV
        </Button>
      ),
    },
    [rows, month, year]
  );

  const columns = [
    {
      title: 'Employee',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, r: PayrollRow) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{name}</div>
          <div className="text-[11px] uppercase tracking-[0.04em] text-[#6E6E73]">
            {r.role?.replace(/_/g, ' ')}
          </div>
          {/* Paid only for the days they belonged to the company this month */}
          {r.joinedOn?.startsWith(selectedMonth.format('YYYY-MM')) && (
            <div className="text-[11px] text-[#0071E3]">Joined {dayjs(r.joinedOn).format('DD MMM')}</div>
          )}
          {r.leftOn && <div className="text-[11px] text-[#B45309]">Left {dayjs(r.leftOn).format('DD MMM')}</div>}
        </div>
      ),
    },
    {
      title: 'Base Salary',
      dataIndex: 'monthlySalary',
      key: 'monthlySalary',
      align: 'right' as const,
      render: (v: number, r: PayrollRow) => (
        <div className="tabular-nums">
          ₹{Number(v || 0).toLocaleString('en-IN')}
          <div className="text-[11px] text-[#6E6E73]">₹{Number(r.dailyRate || 0).toLocaleString('en-IN')} a day</div>
        </div>
      ),
    },
    {
      title: 'Days Elapsed',
      key: 'workingDays',
      align: 'center' as const,
      render: (_: any, r: PayrollRow) => (
        <span className="tabular-nums font-medium">
          {r.elapsedWorkingDays ?? r.workingDays} / {r.workingDays}
        </span>
      ),
    },
    {
      title: 'Present',
      dataIndex: 'presentDays',
      key: 'presentDays',
      align: 'center' as const,
      render: (v: number) => <Badge variant="success" dot={false}>{v ?? 0}</Badge>,
    },
    {
      title: 'Half Days',
      dataIndex: 'halfDays',
      key: 'halfDays',
      align: 'center' as const,
      render: (v: number) => <span className="tabular-nums">{v ?? 0}</span>,
    },
    {
      title: 'Paid Leave',
      dataIndex: 'paidLeaveDays',
      key: 'paidLeaveDays',
      align: 'center' as const,
      render: (v: number) => <span className="tabular-nums">{v ?? 0}</span>,
    },
    {
      title: 'Unpaid Leave',
      dataIndex: 'unpaidLeaveDays',
      key: 'unpaidLeaveDays',
      align: 'center' as const,
      render: (v: number) =>
        v > 0 ? <Badge variant="warning" dot={false}>{v}</Badge> : <span className="text-[#86868B] tabular-nums">0</span>,
    },
    {
      title: 'Weekend, Holiday',
      dataIndex: 'weekendHolidayDays',
      key: 'weekendHolidayDays',
      align: 'center' as const,
      render: (v: number) =>
        v > 0 ? <Badge variant="info" dot={false}>{v}</Badge> : <span className="text-[#86868B] tabular-nums">0</span>,
    },
    {
      title: 'Days Not Paid',
      dataIndex: 'absentDays',
      key: 'absentDays',
      align: 'center' as const,
      render: (v: number) =>
        v > 0 ? <Badge variant="danger" dot={false}>{v}</Badge> : <span className="text-[#86868B] tabular-nums">0</span>,
    },
    {
      title: 'Deductions',
      dataIndex: 'deductions',
      key: 'deductions',
      align: 'right' as const,
      render: (v: number) => (
        <span className={`tabular-nums ${v > 0 ? 'text-[#B91C1C]' : 'text-[#86868B]'}`}>
          {v > 0 ? `-₹${Number(v).toLocaleString('en-IN')}` : '₹0'}
        </span>
      ),
    },
    {
      title: 'Overtime',
      dataIndex: 'overtimePay',
      key: 'overtimePay',
      align: 'right' as const,
      render: (v: number) => (
        <span className={`tabular-nums ${v > 0 ? 'text-[#157F3D] font-medium' : 'text-[#86868B]'}`}>
          {v > 0 ? `+₹${Number(v).toLocaleString('en-IN')}` : '₹0'}
        </span>
      ),
    },
    {
      title: 'Net Payout',
      dataIndex: 'finalPayout',
      key: 'finalPayout',
      align: 'right' as const,
      render: (v: number) => (
        <span className="font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
          ₹{Number(v || 0).toLocaleString('en-IN')}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Payroll Summary
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Attendance-adjusted monthly payouts (excluding future days, deduplicating weekend holidays)
          </p>
        </div>
        <DatePicker
          picker="month"
          value={selectedMonth}
          onChange={(d) => d && setSelectedMonth(d)}
          allowClear={false}
        />
      </div>

      {isError && <Alert type="error" showIcon message={errorText(error, 'The payroll could not be calculated')} />}

      <KpiStrip cols={4}>
        <KpiCard
          label="Total Net Payout"
          value={data ? `₹${totalPayout.toLocaleString('en-IN')}` : '—'}
          loading={isLoading}
          icon={<Coins size={16} />}
        />
        <KpiCard
          label="Staff on Payroll"
          value={data ? rows.length : '—'}
          loading={isLoading}
          icon={<Users size={16} />}
        />
        <KpiCard
          label="Working Days (Elapsed / Total)"
          value={data ? `${stats.elapsedWorkingDays ?? 0} / ${stats.workingDays ?? 0}` : '—'}
          hint={data && `${stats.weekdayHolidays ?? 0} weekday holidays`}
          loading={isLoading}
          icon={<Calendar size={16} />}
        />
        <KpiCard
          label="Weekend/Holiday Overtime"
          value={data ? `₹${totalOvertime.toLocaleString('en-IN')}` : '—'}
          hint={data && `${rules.weekendWorkMultiplier ?? 1}x daily rate`}
          loading={isLoading}
          icon={<Coins size={16} />}
        />
      </KpiStrip>

      <Card>
        {data && <div className="text-[12.5px] text-[#6E6E73] mb-3 flex flex-wrap gap-4">
          <span>Half-day credit: <strong>{rules.halfDayCredit ?? 0.5}</strong></span>
          <span>Paid leave quota: <strong>{rules.paidLeaveDaysPerMonth ?? 1} day(s)/month</strong></span>
          <span>Weekend/holiday multiplier: <strong>{rules.weekendWorkMultiplier ?? 1}x</strong></span>
          <span>Days not paid: absences, unpaid leave and the missed part of half days</span>
        </div>}
        <DataTable className="figures-table" scroll={{ x: 880 }} emptyTitle={isError ? 'Not loaded' : 'No staff for this month'} rowKey="userId" loading={isLoading} dataSource={rows} columns={columns} />
      </Card>
    </div>
  );
};

export default Payroll;
