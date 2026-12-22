import React, { useMemo, useState } from 'react';
import { Alert, DatePicker, Select } from 'antd';
import { Download } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { getAllPages } from '../../lib/api';
import { errorText, saveCsv } from '../../lib/documents';
import { PAYMENT_MODES, PAYMENT_STAGES } from '../../lib/payments';
import CustomerLink from '../../components/CustomerLink';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { RangePicker } = DatePicker;

const PaymentHistory: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [milestoneFilter, setMilestoneFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [dateRange, setDateRange] = useState<any>(null);

  const { data: payments = [], isLoading, isError, isLoadingError, error } = useQuery<any[]>({
    queryKey: ['finance-payments'],
    queryFn: () => getAllPages('/payments/report'),
    refetchInterval: 30000,
  });

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return payments.filter((p) => {
      const name = (p.customer?.name || '').toLowerCase();
      const code = (p.customer?.customerCode || '').toLowerCase();
      const ref = (p.transactionRef || '').toLowerCase();
      const matchQ = !q || name.includes(q) || code.includes(q) || ref.includes(q);
      const matchM = milestoneFilter === 'ALL' || p.milestone === milestoneFilter;
      const matchMode = modeFilter === 'ALL' || p.mode === modeFilter;
      const matchDate =
        !dateRange?.[0] ||
        !dateRange?.[1] ||
        (!dayjs(p.paymentDate).isBefore(dateRange[0], 'day') &&
          !dayjs(p.paymentDate).isAfter(dateRange[1], 'day'));
      return matchQ && matchM && matchMode && matchDate;
    });
  }, [payments, searchText, milestoneFilter, modeFilter, dateRange]);

  // What is on the screen is what the file holds
  const handleExport = () =>
    saveCsv(
      'payments.csv',
      ['Date', 'Customer', 'Code', 'Amount', 'Milestone', 'Mode', 'Reference'],
      filtered.map((p) => [
        dayjs(p.paymentDate).format('YYYY-MM-DD'),
        p.customer?.name,
        p.customer?.customerCode,
        p.amount,
        p.amount < 0 ? 'Refund' : PAYMENT_STAGES.find((m) => m.value === p.milestone)?.label || p.milestone,
        p.mode,
        p.transactionRef,
      ])
    );

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Payment History'],
      title: 'Payment History',
      primaryAction: (
        <Button variant="primary" size="compact" icon={<Download size={14} strokeWidth={1.75} />} onClick={handleExport} disabled={!filtered.length}>
          Export CSV
        </Button>
      ),
    },
    [filtered]
  );

  const columns = [
    {
      title: 'Date',
      dataIndex: 'paymentDate',
      key: 'paymentDate',
      render: (d: string) => <span className="tabular-nums text-[#6E6E73]">{dayjs(d).format('D MMM YYYY')}</span>,
    },
    {
      title: 'Customer',
      key: 'customer',
      render: (_: unknown, r: any) => (
        <CustomerLink
          name={r.customer?.name || 'Customer'}
          customerId={r.customerId}
          customerCode={r.customer?.customerCode}
        />
      ),
    },
    {
      title: 'Amount',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right' as const,
      render: (val: number) => (
        <span className={`font-semibold tabular-nums ${val < 0 ? 'text-[#B91C1C]' : ''}`}>
          {val < 0 ? '−' : ''}₹{Math.round(Math.abs(val || 0)).toLocaleString('en-IN')}
        </span>
      ),
    },
    {
      title: 'Milestone',
      dataIndex: 'milestone',
      key: 'milestone',
      render: (t: string, r: any) =>
        r.amount < 0 ? (
          <StatusBadge status="REJECTED" label="REFUND" />
        ) : (
          <StatusBadge status={t === 'FINAL' ? 'APPROVED' : 'INFO'} label={(t || '').replace(/_/g, ' ')} />
        ),
    },
    {
      title: 'Mode',
      dataIndex: 'mode',
      key: 'mode',
      render: (m: string) => <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">{m}</span>,
    },
    {
      title: 'Reference',
      dataIndex: 'transactionRef',
      key: 'transactionRef',
      render: (t: string | null) => (
        <span className="text-[#6E6E73] text-[12px] font-mono tabular-nums">{t || '—'}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Payment History
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Verified payment receipts across NEFT, RTGS, UPI, cash, and cheque collections
        </p>
      </div>

      {isError && <Alert type="error" showIcon message={errorText(error, 'The payments could not be loaded')} />}

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading}
        pagination={{ pageSize: 20 }}
        emptyTitle="No payments recorded"
        emptyDescription="Payments recorded against customer invoices will appear here."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search customer, code, or ref...',
          filters: (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <RangePicker onChange={setDateRange} />
              <Select
                value={milestoneFilter}
                onChange={setMilestoneFilter}
                className="w-full sm:w-auto min-w-[170px]"
                options={[{ value: 'ALL', label: 'All milestones' }, ...PAYMENT_STAGES]}
              />
              <Select
                value={modeFilter}
                onChange={setModeFilter}
                className="w-full sm:w-auto min-w-[130px]"
                options={[{ value: 'ALL', label: 'All modes' }, ...PAYMENT_MODES]}
              />
            </div>
          ),
        }}
      />
    </div>
  );
};

export default PaymentHistory;
