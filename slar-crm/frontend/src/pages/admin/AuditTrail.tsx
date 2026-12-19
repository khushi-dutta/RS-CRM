import React, { useEffect, useState } from 'react';
import { Alert, Select, DatePicker, message } from 'antd';
import { Download, User, Settings, Lock } from 'lucide-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import dayjs, { Dayjs } from 'dayjs';
import { api } from '../../lib/api';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { errorText, saveCsv } from '../../lib/documents';

const { RangePicker } = DatePicker;

const AuditTrail: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [scopeTab, setScopeTab] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [dateRange, setDateRange] = useState<[Dayjs | null, Dayjs | null] | null>(null);
  const [selectedLog, setSelectedLog] = useState<any>(null);

  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [exporting, setExporting] = useState(false);

  // Searches once typing stops
  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchText.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchText]);

  const filters: Record<string, string> = {
    ...(query && { search: query }),
    ...(scopeTab !== 'ALL' && { scope: scopeTab }),
    ...(categoryFilter !== 'ALL' && { category: categoryFilter }),
    ...(dateRange?.[0] && { from: dateRange[0].startOf('day').toISOString() }),
    ...(dateRange?.[1] && { to: dateRange[1].endOf('day').toISOString() }),
  };
  const filterKey = JSON.stringify(filters);
  useEffect(() => setPage(1), [filterKey]);

  const { data, isLoading, isFetching, isError, isLoadingError, error } = useQuery<{ data: any[]; pagination: { total: number } }>({
    queryKey: ['admin-audit', filterKey, page, pageSize],
    queryFn: async () => (await api.get('/admin/audit', { params: { ...filters, page, limit: pageSize } })).data,
    placeholderData: keepPreviousData,
  });
  const logs = data?.data ?? [];
  const total = data?.pagination?.total ?? 0;

  const handleExport = async () => {
    setExporting(true);
    try {
      const rows: any[] = [];
      for (let p = 1; ; p += 1) {
        const res = await api.get('/admin/audit', { params: { ...filters, page: p, limit: 1000 } });
        rows.push(...res.data.data);
        if (rows.length >= res.data.pagination.total || res.data.data.length === 0) break;
      }
      saveCsv(
        'audit-trail.csv',
        ['Trace ID', 'Timestamp', 'Actor', 'Action', 'Target', 'Details', 'Origin'],
        rows.map((r) => [r.id, dayjs(r.ts).format('YYYY-MM-DD HH:mm:ss'), r.actor, r.action, r.target, r.details || '', r.ip])
      );
    } catch (err) {
      message.error(errorText(err, 'The log could not be exported'));
    } finally {
      setExporting(false);
    }
  };

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'Audit Trail'],
      title: 'Audit Trail',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Download size={14} strokeWidth={1.75} />}
          loading={exporting}
          disabled={total === 0}
          onClick={handleExport}
        >
          Export Logs
        </Button>
      ),
    },
    [filterKey, total, exporting]
  );

  const columns = [
    {
      title: 'Trace ID',
      dataIndex: 'id',
      key: 'id',
      render: (t: string) => <span className="font-mono text-[12px] text-[#6E6E73] tabular-nums">{t}</span>,
    },
    {
      title: 'Timestamp',
      dataIndex: 'ts',
      key: 'ts',
      width: 175,
      render: (t: string) => <span className="tabular-nums text-[#6E6E73]">{dayjs(t).format('YYYY-MM-DD HH:mm')}</span>,
    },
    {
      title: 'Actor',
      dataIndex: 'actor',
      key: 'actor',
      render: (t: string) => (
        <span className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">
          {t.includes('CRON') || t === 'System' ? (
            <Settings size={14} strokeWidth={1.5} className="text-[#86868B]" />
          ) : (
            <User size={14} strokeWidth={1.5} className="text-[#86868B]" />
          )}
          {t}
        </span>
      ),
    },
    {
      title: 'Action',
      dataIndex: 'action',
      key: 'action',
      render: (t: string, r: any) => <StatusBadge status={r.status} label={t} />,
    },
    {
      title: 'Target',
      dataIndex: 'target',
      key: 'target',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    {
      title: 'Origin',
      dataIndex: 'ip',
      key: 'ip',
      render: (t: string) => <span className="text-[12px] text-[#6E6E73] font-mono tabular-nums">{t}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Immutable Operations Ledger
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Database-backed log of workflow events, escalations, and automated jobs
        </p>
      </div>

      {isError && <Alert type="error" showIcon message={errorText(error, 'The log could not be loaded')} />}

      <DataTable
        columns={columns}
        dataSource={logs}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading || isFetching}
        emptyTitle="Nothing matches"
        pagination={{
          current: page,
          pageSize,
          total,
          pageSizeOptions: ['25', '50', '100'],
          onChange: (next, size) => {
            setPage(size === pageSize ? next : 1);
            setPageSize(size);
          },
        }}
        onRowClick={(record) => setSelectedLog(record)}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search actions, people, or IDs...',
          activeTab: scopeTab,
          onTabChange: setScopeTab,
          tabs: [
            { key: 'ALL', label: 'All Events' },
            { key: 'CRITICAL', label: 'Flagged' },
            { key: 'CRON', label: 'Automated' },
          ],
          filters: (
            <div className="flex flex-wrap items-center gap-2">
              <RangePicker value={dateRange} onChange={(vals) => setDateRange(vals as any)} />
              <Select
                value={categoryFilter}
                onChange={setCategoryFilter}
                style={{ minWidth: 170 }}
                options={[
                  { value: 'ALL', label: 'All Categories' },
                  { value: 'USER_MANAGEMENT', label: 'Identity & Access' },
                  { value: 'CONFIG', label: 'Configuration' },
                  { value: 'DB_AUTO', label: 'Automated Jobs' },
                ]}
              />
            </div>
          ),
        }}
      />

      <div className="text-center text-[12px] text-[#86868B] flex items-center justify-center gap-1.5">
        <Lock size={12} strokeWidth={1.5} />
        <span>Entries are added by the CRM and cannot be edited here.</span>
      </div>

      <SlideOverDrawer
        open={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        title={selectedLog?.action || ''}
        subtitle={
          selectedLog ? (
            <>
              <span className="font-mono tabular-nums">{selectedLog.id}</span>
              <StatusBadge status={selectedLog.status} />
            </>
          ) : null
        }
      >
        {selectedLog && (
          <div className="space-y-3 p-4 rounded-[10px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)] text-[13.5px]">
            <div className="flex justify-between gap-2"><span className="text-[#6E6E73]">Timestamp</span><span className="tabular-nums font-medium">{dayjs(selectedLog.ts).format('YYYY-MM-DD HH:mm:ss')}</span></div>
            <div className="flex justify-between gap-2"><span className="text-[#6E6E73]">Initiator</span><span className="font-medium">{selectedLog.actor}</span></div>
            <div className="flex justify-between gap-2"><span className="text-[#6E6E73]">Target</span><span className="font-medium">{selectedLog.target}</span></div>
            <div className="flex justify-between gap-2"><span className="text-[#6E6E73]">Origin</span><span className="font-mono tabular-nums">{selectedLog.ip}</span></div>
            {selectedLog.details && (
              <div className="pt-2 border-t border-[rgba(0,0,0,0.07)]">
                <div className="text-[#6E6E73] mb-1">Details</div>
                <div className="text-[#1D1D1F]">{selectedLog.details}</div>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
};

export default AuditTrail;
