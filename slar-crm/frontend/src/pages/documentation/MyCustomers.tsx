import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DatePicker, Progress } from 'antd';
import dayjs from 'dayjs';
import { Download, Eye, FileCheck } from 'lucide-react';
import ChecklistDrawer from './ChecklistDrawer';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { saveCsv } from '../../lib/documents';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  COMPLETE: 'Complete',
};

const { RangePicker } = DatePicker;

const MyCustomers: React.FC = () => {
  const navigate = useNavigate();
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dates, setDates] = useState<any>(null);
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null);

  const { data: customerData = [], isLoading, isError, isLoadingError } = useQuery({
    queryKey: ['documentation-my-customers'],
    queryFn: async () => {
      const res = await backendApi.get('/documentation/my-customers');
      const raw: any[] = res.data.data ?? [];

      return raw.map((c: any) => {
        const dl = c.docChecklist;
        const schemes: string[] = [];
        if (dl) {
          schemes.push('PM Surya Ghar');
          if (dl.cmSchemeApplicable) schemes.push('CM Scheme');
          if (dl.loanApplicable) schemes.push('Loan');
          schemes.push('Net Metering');
        }

        const pct: number = c.completionPercentage ?? 0;
        const status = pct === 100 ? 'COMPLETE' : pct > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';

        return {
          ...c,
          schemes,
          status,
        };
      });
    },
    refetchInterval: 30000,
  });

  const filteredData = useMemo(() => {
    let result = customerData;
    if (searchText) {
      const q = searchText.toLowerCase();
      result = result.filter(
        (c: any) => c.name.toLowerCase().includes(q) || c.customerCode.toLowerCase().includes(q)
      );
    }
    if (statusFilter !== 'ALL') {
      result = result.filter((c: any) => c.status === statusFilter);
    }
    if (dates?.[0] && dates?.[1]) {
      result = result.filter(
        (c: any) => !dayjs(c.createdAt).isBefore(dates[0], 'day') && !dayjs(c.createdAt).isAfter(dates[1], 'day')
      );
    }
    return result;
  }, [searchText, statusFilter, dates, customerData]);

  const exportList = () =>
    saveCsv(
      'documentation-customers.csv',
      ['Customer', 'Code', 'Phone', 'Customer since', 'Applications', 'Completion %', 'Status'],
      filteredData.map((c: any) => [
        c.name,
        c.customerCode,
        c.phone,
        dayjs(c.createdAt).format('YYYY-MM-DD'),
        c.schemes.join(', '),
        c.completionPercentage,
        STATUS_LABELS[c.status],
      ])
    );

  usePageHeader(
    {
      breadcrumbs: ['Documentation', 'Checklists'],
      title: 'Customer Checklists',
      primaryAction: (
        <Button
          variant="secondary"
          size="compact"
          icon={<Download size={14} strokeWidth={1.5} />}
          onClick={exportList}
          disabled={!filteredData.length}
        >
          Export CSV
        </Button>
      ),
    },
    [filteredData]
  );

  const columns = [
    {
      title: 'Customer',
      dataIndex: 'name',
      key: 'name',
      sorter: (a: any, b: any) => a.name.localeCompare(b.name),
      render: (text: string, record: any) => (
        <div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/customer/${record.id}`);
            }}
            className="bg-transparent border-0 p-0 font-medium text-[#0071E3] hover:underline cursor-pointer text-left"
          >
            {text}
          </button>
          <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{record.customerCode}</div>
        </div>
      ),
    },
    {
      title: 'Customer Since',
      dataIndex: 'createdAt',
      key: 'createdAt',
      sorter: (a: any, b: any) => dayjs(a.createdAt).valueOf() - dayjs(b.createdAt).valueOf(),
      render: (date: string) => <span className="tabular-nums text-[#6E6E73]">{dayjs(date).format('D MMM YYYY')}</span>,
    },
    {
      title: 'Applicable Schemes',
      key: 'schemes',
      dataIndex: 'schemes',
      render: (schemes: string[] | undefined) => (
        <div className="flex flex-wrap gap-1">
          {(schemes ?? []).map((s) => (
            <StatusBadge key={s} status="INFO" dot={false} label={s} />
          ))}
        </div>
      ),
    },
    {
      title: 'Completion',
      dataIndex: 'completionPercentage',
      key: 'completionPercentage',
      sorter: (a: any, b: any) => a.completionPercentage - b.completionPercentage,
      render: (val: number) => (
        <div className="w-28">
          <Progress
            percent={val}
            size="small"
            strokeColor={val === 100 ? '#22C55E' : '#0071E3'}
            format={(p) => <span className="tabular-nums text-[12px]">{p}%</span>}
          />
        </div>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      dataIndex: 'status',
      render: (status: string) => <StatusBadge status={status} label={STATUS_LABELS[status]} />,
    },
    {
      title: 'Action',
      key: 'action',
      align: 'right' as const,
      // Stays in view on a narrow screen while the other columns scroll
      fixed: 'right' as const,
      render: (_: any, record: any) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="icon"
            tooltip="Customer record"
            aria-label={`Open the record of ${record.name}`}
            icon={<Eye size={14} strokeWidth={1.5} />}
            onClick={() => navigate(`/customer/${record.id}`)}
          />
          <Button
            variant="primary"
            size="compact"
            icon={<FileCheck size={13} strokeWidth={1.5} />}
            onClick={() => setSelectedCustomer(record)}
          >
            Checklist
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Customer Checklists
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage scheme applications, KYC uploads, and net metering approvals
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={filteredData}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading}
        onRowClick={(record) => setSelectedCustomer(record)}
        pagination={{ pageSize: 12 }}
        emptyTitle={isError ? 'Failed to load customers' : 'No customers found'}
        emptyDescription="Customers assigned for documentation will appear here."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search customer or code...',
          activeTab: statusFilter,
          onTabChange: setStatusFilter,
          tabs: [
            { key: 'ALL', label: 'All', count: customerData.length },
            { key: 'NOT_STARTED', label: 'Not Started', count: customerData.filter((c: any) => c.status === 'NOT_STARTED').length },
            { key: 'IN_PROGRESS', label: 'In Progress', count: customerData.filter((c: any) => c.status === 'IN_PROGRESS').length },
            { key: 'COMPLETE', label: 'Complete', count: customerData.filter((c: any) => c.status === 'COMPLETE').length },
          ],
          filters: <RangePicker onChange={setDates} />,
        }}
      />

      <ChecklistDrawer customer={selectedCustomer} onClose={() => setSelectedCustomer(null)} />
    </div>
  );
};

export default MyCustomers;
