import React, { useMemo, useState } from 'react';
import { DatePicker, Select, message } from 'antd';
import { Download } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import CustomerLink from '../../components/CustomerLink';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { RangePicker } = DatePicker;
const { Option } = Select;

const PaymentHistory: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [milestoneFilter, setMilestoneFilter] = useState('ALL');
  const [modeFilter, setModeFilter] = useState('ALL');
  const [dateRange, setDateRange] = useState<any>(null);

  const { data: payments = [], isLoading } = useQuery<any[]>({
    queryKey: ['finance-payments'],
    queryFn: async () => (await api.get('/payments/report')).data.data || [],
    refetchInterval: 30000,
  });

  const handleExport = async () => {
    try {
      const response = await api.get('/payments/export', { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'payments_export.csv';
      link.click();
      window.URL.revokeObjectURL(url);
    } catch {
      message.warning('No payments available to export.');
    }
  };

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Payment History'],
      title: 'Payment History',
      primaryAction: (
        <Button variant="primary" size="compact" icon={<Download size={14} strokeWidth={1.75} />} onClick={handleExport}>
          Export Ledger
        </Button>
      ),
    },
    []
  );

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
      render: (val: number) => <span className="font-semibold tabular-nums">₹{Math.round(val || 0).toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Milestone',
      dataIndex: 'milestone',
      key: 'milestone',
      render: (t: string) => (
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
          Verified payment receipts across NEFT, UPI, cash, and cheque collections
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey="id"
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
              <Select value={milestoneFilter} onChange={setMilestoneFilter} className="w-full sm:w-auto min-w-[150px]">
                <Option value="ALL">All Milestones</Option>
                <Option value="BOOKING">Booking</Option>
                <Option value="FIRST_INSTALLMENT">First Installment</Option>
                <Option value="SECOND_INSTALLMENT">Second Installment</Option>
                <Option value="FINAL">Final</Option>
              </Select>
              <Select value={modeFilter} onChange={setModeFilter} className="w-full sm:w-auto min-w-[130px]">
                <Option value="ALL">All Modes</Option>
                <Option value="NEFT">NEFT / RTGS</Option>
                <Option value="UPI">UPI</Option>
                <Option value="CASH">Cash</Option>
                <Option value="CHEQUE">Cheque</Option>
              </Select>
            </div>
          ),
        }}
      />
    </div>
  );
};

export default PaymentHistory;
