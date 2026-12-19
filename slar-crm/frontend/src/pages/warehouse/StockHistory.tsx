import React, { useState } from 'react';
import { DatePicker } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import { DataTable } from '../../components/ui/DataTable';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const TYPES: Record<string, string> = {
  IN: 'Stock IN',
  OUT: 'Stock OUT',
  ADJUSTMENT: 'Adjustment',
};
const deltaOf = (t: any) => (t.type === 'OUT' ? -t.quantity : t.quantity);

const StockHistory: React.FC = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [searchText, setSearchText] = useState(params.get('search') || '');
  const [type, setType] = useState('ALL');
  const [dates, setDates] = useState<any>(null);

  usePageHeader({
    breadcrumbs: ['Warehouse', 'Stock History'],
    title: 'Stock History',
  });

  const { data: transactions = [], isLoading, isError, isLoadingError } = useQuery<any[]>({
    queryKey: ['warehouse-transactions'],
    queryFn: async () => (await api.get('/warehouse/transactions')).data.data,
  });

  const search = searchText.trim().toLowerCase();
  const rows = transactions.filter(
    (t) =>
      (type === 'ALL' || t.type === type) &&
      `${t.stockItem.name} ${t.stockItem.sku} ${t.reference || ''}`.toLowerCase().includes(search) &&
      (!dates?.[0] || !dates?.[1] || (!dayjs(t.createdAt).isBefore(dates[0], 'day') && !dayjs(t.createdAt).isAfter(dates[1], 'day')))
  );

  const columns = [
    {
      title: 'Date / Time',
      dataIndex: 'createdAt',
      render: (d: string) => <span className="tabular-nums text-[#6E6E73]">{dayjs(d).format('D MMM YYYY, hh:mm A')}</span>,
    },
    {
      title: 'Item',
      key: 'item',
      render: (_: unknown, t: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t.stockItem.name}</div>
          <div className="text-[11.5px] font-mono text-[#6E6E73] tabular-nums">{t.stockItem.sku}</div>
        </div>
      ),
    },
    {
      title: 'Type',
      dataIndex: 'type',
      render: (value: string) => (
        <StatusBadge
          status={value === 'IN' ? 'APPROVED' : value === 'OUT' ? 'REJECTED' : 'WARNING'}
          label={TYPES[value] || value}
        />
      ),
    },
    {
      title: 'Quantity',
      key: 'quantity',
      render: (_: unknown, t: any) => (
        <span className={`font-semibold tabular-nums ${deltaOf(t) > 0 ? 'text-[#157F3D]' : 'text-[#B91C1C]'}`}>
          {deltaOf(t) > 0 ? '+' : ''}
          {deltaOf(t)} {t.stockItem.unit}
        </span>
      ),
    },
    {
      title: 'Reference',
      dataIndex: 'reference',
      render: (reference: string, t: any) =>
        t.customer ? (
          <button
            type="button"
            onClick={() => navigate(`/customer/${t.customer.id}`)}
            title={t.customer.name}
            className="bg-transparent border-0 p-0 text-[#0071E3] hover:underline cursor-pointer font-medium tabular-nums"
          >
            {reference}
          </button>
        ) : (
          <span className="tabular-nums text-[#6E6E73]">{reference || '—'}</span>
        ),
    },
    {
      title: 'Notes',
      dataIndex: 'notes',
      render: (notes: string) => <span className="text-[#6E6E73]">{notes || '—'}</span>,
    },
    {
      title: 'Performed By',
      key: 'performer',
      render: (_: unknown, t: any) => <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">{t.performer?.name || '—'}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Stock Transaction History
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Audit ledger of inward stock, BOM dispatches, and manual adjustments
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={rows}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading}
        pagination={{ pageSize: 15 }}
        emptyTitle={isError ? 'History unavailable' : 'No transactions found'}
        emptyDescription="Stock movement records will appear here."
        footer={transactions.length >= 500 ? () => 'Showing the latest 500 transactions.' : undefined}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search item, SKU, or reference...',
          activeTab: type,
          onTabChange: setType,
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'IN', label: 'Stock IN' },
            { key: 'OUT', label: 'Stock OUT' },
            { key: 'ADJUSTMENT', label: 'Adjustment' },
          ],
          filters: <DatePicker.RangePicker onChange={setDates} />,
        }}
      />
    </div>
  );
};

export default StockHistory;
