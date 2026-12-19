import React, { useMemo, useState } from 'react';
import { Alert, Modal, Progress, message } from 'antd';
import { AlertCircle, CheckCircle2, Eye, PackageSearch, Truck, User, XCircle } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnsType } from 'antd/es/table';
import CustomerLink from '../../components/CustomerLink';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const STATUS_META: Record<string, { label: string }> = {
  READY_TO_DISPATCH: { label: 'Ready' },
  PARTIAL: { label: 'Partial Stock' },
  BLOCKED: { label: 'Blocked' },
};

const Pipeline: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [statusTab, setStatusTab] = useState('ALL');
  const [drawerEntry, setDrawerEntry] = useState<any>(null);
  const [selected, setSelected] = useState<any>(null);

  usePageHeader({
    breadcrumbs: ['Warehouse', 'Dispatch Pipeline'],
    title: 'Dispatch Pipeline',
  });

  const { data: pipeline = [], isLoading, isError, isLoadingError } = useQuery<any[]>({
    queryKey: ['warehouse-pipeline'],
    queryFn: async () => (await api.get('/warehouse/pipeline')).data.data,
    refetchInterval: 30000,
  });

  const dispatch = useMutation({
    mutationFn: () => api.post(`/warehouse/dispatch/${selected.customer.id}`),
    onSuccess: () => {
      message.success(`Parts dispatched for ${selected.customer.name}`);
      setSelected(null);
      setDrawerEntry(null);
    },
    onError: (err) => message.error(errorText(err, 'The dispatch was not saved. Please try again.')),
    onSettled: () =>
      ['warehouse-pipeline', 'warehouse-stock', 'warehouse-transactions', 'customer'].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      ),
  });

  const counts = useMemo(
    () => ({
      ready: pipeline.filter((p) => p.pipelineStatus === 'READY_TO_DISPATCH').length,
      partial: pipeline.filter((p) => p.pipelineStatus === 'PARTIAL').length,
      blocked: pipeline.filter((p) => p.pipelineStatus === 'BLOCKED').length,
    }),
    [pipeline]
  );

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return pipeline
      .filter((entry) => {
        if (statusTab !== 'ALL' && entry.pipelineStatus !== statusTab) return false;
        if (!q) return true;
        return [
          entry.customer?.name,
          entry.customer?.customerCode,
          entry.customer?.installationUser?.name,
        ]
          .filter(Boolean)
          .some((v: string) => v.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        const order: Record<string, number> = { READY_TO_DISPATCH: 0, PARTIAL: 1, BLOCKED: 2 };
        return (order[a.pipelineStatus] ?? 9) - (order[b.pipelineStatus] ?? 9);
      });
  }, [pipeline, searchText, statusTab]);

  const columns: ColumnsType<any> = [
    {
      title: 'Customer',
      key: 'customer',
      render: (_, entry) => (
        <div onClick={(e) => e.stopPropagation()}>
          <CustomerLink
            name={entry.customer.name}
            customerId={entry.customer.id}
            customerCode={entry.customer.customerCode}
          />
        </div>
      ),
    },
    {
      title: 'Dispatch Status',
      dataIndex: 'pipelineStatus',
      key: 'pipelineStatus',
      render: (status: string) => (
        <StatusBadge status={status} label={STATUS_META[status]?.label || status} />
      ),
    },
    {
      title: 'BOM Readiness',
      key: 'bom',
      render: (_, entry) => {
        const total = entry.items?.length || 0;
        const missing = entry.blockedBy?.length || 0;
        const ready = Math.max(0, total - missing);
        const pct = total ? Math.round((ready / total) * 100) : 0;
        return (
          <div className="min-w-[160px] max-w-[220px]">
            <div className="flex items-center justify-between text-[12px] mb-1 tabular-nums">
              <span className="text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">
                {ready}/{total} parts ready
              </span>
              {missing > 0 && <span className="text-[#B91C1C] font-medium">{missing} short</span>}
            </div>
            <Progress
              percent={pct}
              size="small"
              showInfo={false}
              strokeColor={missing === 0 ? '#22C55E' : ready > 0 ? '#F59E0B' : '#EF4444'}
            />
          </div>
        );
      },
    },
    {
      title: 'Installer',
      key: 'installer',
      render: (_, entry) =>
        entry.customer.installationUser?.name ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7]">
            <User size={13} strokeWidth={1.5} className="text-[#86868B]" />
            {entry.customer.installationUser.name}
          </span>
        ) : (
          <span className="text-[12.5px] text-[#86868B]">Not assigned</span>
        ),
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right',
      render: (_, entry) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          {entry.pipelineStatus === 'READY_TO_DISPATCH' ? (
            <Button
              variant="primary"
              size="compact"
              icon={<Truck size={13} strokeWidth={1.5} />}
              onClick={() => setSelected(entry)}
            >
              Dispatch
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="compact"
              icon={<Eye size={13} strokeWidth={1.5} />}
              onClick={() => setDrawerEntry(entry)}
            >
              Inspect BOM
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Dispatch Pipeline
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Verify BOM availability and release equipment to field installation teams
        </p>
      </div>

      {isError && (
        <Alert type="error" showIcon message="The pipeline could not be loaded. Please refresh the page." />
      )}

      <KpiStrip cols={3}>
        <KpiCard failed={isLoadingError}
          label="Ready to Dispatch"
          value={counts.ready}
          loading={isLoading}
          trend={counts.ready ? 'All BOM parts in stock' : 'None queued'}
          trendVariant={counts.ready ? 'success' : 'neutral'}
          icon={<CheckCircle2 size={16} strokeWidth={1.5} />}
          onClick={() => setStatusTab(statusTab === 'READY_TO_DISPATCH' ? 'ALL' : 'READY_TO_DISPATCH')}
        />
        <KpiCard failed={isLoadingError}
          label="Partial Stock"
          value={counts.partial}
          loading={isLoading}
          trend={counts.partial ? 'Missing some items' : 'None'}
          trendVariant={counts.partial ? 'warning' : 'neutral'}
          icon={<AlertCircle size={16} strokeWidth={1.5} />}
          onClick={() => setStatusTab(statusTab === 'PARTIAL' ? 'ALL' : 'PARTIAL')}
        />
        <KpiCard failed={isLoadingError}
          label="Blocked Orders"
          value={counts.blocked}
          loading={isLoading}
          trend={counts.blocked ? 'Restock required' : 'Clear'}
          trendVariant={counts.blocked ? 'danger' : 'neutral'}
          icon={<XCircle size={16} strokeWidth={1.5} />}
          onClick={() => setStatusTab(statusTab === 'BLOCKED' ? 'ALL' : 'BLOCKED')}
        />
      </KpiStrip>

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey={(r) => r.customer.id}
        failed={isLoadingError}
        loading={isLoading}
        onRowClick={(entry) => setDrawerEntry(entry)}
        pagination={{ pageSize: 12 }}
        emptyTitle="No dispatch orders"
        emptyDescription="Orders appear here once a site survey generates a Bill of Materials."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search customer, code, or installer...',
          activeTab: statusTab,
          onTabChange: setStatusTab,
          tabs: [
            { key: 'ALL', label: 'All', count: pipeline.length },
            { key: 'READY_TO_DISPATCH', label: 'Ready', count: counts.ready },
            { key: 'PARTIAL', label: 'Partial', count: counts.partial },
            { key: 'BLOCKED', label: 'Blocked', count: counts.blocked },
          ],
        }}
      />

      <SlideOverDrawer
        open={!!drawerEntry}
        onClose={() => setDrawerEntry(null)}
        width={500}
        title={drawerEntry?.customer?.name || ''}
        subtitle={
          drawerEntry ? (
            <>
              <span className="font-mono tabular-nums">{drawerEntry.customer.customerCode}</span>
              <StatusBadge
                status={drawerEntry.pipelineStatus}
                label={STATUS_META[drawerEntry.pipelineStatus]?.label || drawerEntry.pipelineStatus}
              />
            </>
          ) : null
        }
        footer={
          drawerEntry?.pipelineStatus === 'READY_TO_DISPATCH' ? (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDrawerEntry(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                icon={<Truck size={14} strokeWidth={1.5} />}
                onClick={() => setSelected(drawerEntry)}
              >
                Dispatch Order
              </Button>
            </div>
          ) : undefined
        }
      >
        {drawerEntry && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] dark:bg-white/5 p-3.5 rounded-[10px] border border-[rgba(0,0,0,0.07)] flex items-center justify-between text-[13px]">
              <span className="text-[#6E6E73] flex items-center gap-1.5">
                <PackageSearch size={14} strokeWidth={1.5} /> Parts Summary
              </span>
              <span className="font-semibold tabular-nums">
                {drawerEntry.items.length - drawerEntry.blockedBy.length} of {drawerEntry.items.length} ready
              </span>
            </div>

            {drawerEntry.blockedBy.length > 0 && (
              <div className="bg-[#FEECEC]/70 rounded-[10px] p-3.5 border border-[#EF4444]/15 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#B91C1C] flex items-center gap-1">
                  <AlertCircle size={12} /> Missing Components
                </div>
                {drawerEntry.blockedBy.map((part: any) => (
                  <div key={part.sku} className="text-[12.5px] text-[#B91C1C] flex justify-between gap-2 tabular-nums">
                    <span className="min-w-0">
                      <span className="block font-medium truncate">{part.itemName}</span>
                      <span className="font-mono text-[11px] opacity-80">
                        {part.sku}
                        {!part.inStockList && ' (untracked SKU)'}
                      </span>
                    </span>
                    <span className="whitespace-nowrap font-semibold">
                      {part.available} / {part.required} {part.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div>
              <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-2">
                Full Bill of Materials ({drawerEntry.items.length})
              </div>
              <div className="divide-y divide-[rgba(0,0,0,0.07)] border border-[rgba(0,0,0,0.07)] rounded-[10px] px-3.5 bg-white dark:bg-[#1C1C1E]">
                {drawerEntry.items.map((part: any) => (
                  <div key={part.id} className="flex justify-between gap-3 py-2.5 text-[13px] tabular-nums">
                    <span className="min-w-0">
                      <span className="block font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {part.itemName}
                      </span>
                      <span className="font-mono text-[11px] text-[#6E6E73]">{part.sku}</span>
                    </span>
                    <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
                      {part.quantity} {part.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <Modal
        title={`Confirm Dispatch — ${selected?.customer.name || ''}`}
        open={!!selected}
        onCancel={() => !dispatch.isPending && setSelected(null)}
        footer={null}
        width={480}
      >
        <div className="bg-[#FEF6E7] text-[#B45309] px-3.5 py-2.5 rounded-[8px] text-[12.5px] mb-4">
          These quantities will be deducted from inventory and the installer will be notified that materials are dispatched.
        </div>
        <div className="divide-y divide-[rgba(0,0,0,0.07)] border border-[rgba(0,0,0,0.07)] rounded-[8px] px-3.5">
          {selected?.items.map((part: any) => (
            <div key={part.id} className="flex justify-between gap-3 py-2 text-[13px] tabular-nums">
              <span className="text-[#6E6E73]">
                <span className="font-mono text-[11.5px] mr-2 text-[#1D1D1F]">{part.sku}</span>
                {part.itemName}
              </span>
              <span className="font-semibold text-[#B91C1C] whitespace-nowrap">
                -{part.quantity} {part.unit}
              </span>
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)]">
          <Button variant="secondary" onClick={() => setSelected(null)} disabled={dispatch.isPending}>
            Cancel
          </Button>
          <Button variant="primary" loading={dispatch.isPending} onClick={() => dispatch.mutate()}>
            Confirm Dispatch
          </Button>
        </div>
      </Modal>
    </div>
  );
};

export default Pipeline;
