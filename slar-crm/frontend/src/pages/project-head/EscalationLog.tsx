import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { User } from 'lucide-react';
import dayjs from 'dayjs';
import {
  Escalation,
  LoadError,
  NoteModal,
  ReassignModal,
  Target,
  assigneeName,
  canReassign,
  days,
  stageLabel,
  useEscalations,
} from './shared';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

type DialogType = 'note' | 'resolve' | 'reassign';

const EscalationLog: React.FC = () => {
  const { data: escalations = [], isLoading, isError, error, refetch } = useEscalations();
  const [params, setParams] = useSearchParams();
  const severity = params.get('severity') ?? 'ALL';
  const [search, setSearch] = useState('');
  const [selectedRow, setSelectedRow] = useState<Escalation | null>(null);
  const [dialog, setDialog] = useState<{ type: DialogType; target: Target } | null>(null);

  usePageHeader({
    breadcrumbs: ['Operations', 'Escalation Log'],
    title: 'Escalation Log',
  });

  const open = (type: DialogType, e: Escalation) =>
    setDialog({ type, target: { ...e.customer!, stage: e.stage!, assignee: e.assignee } });

  const term = search.trim().toLowerCase();
  const visible = escalations.filter(
    (e) =>
      (severity === 'ALL' || e.severity === severity) &&
      (!term || [e.customer?.name, e.customer?.customerCode, e.task, assigneeName(e)].some((v) => v?.toLowerCase().includes(term)))
  );

  const columns = [
    {
      title: 'Customer / Task',
      key: 'subject',
      render: (_: unknown, e: Escalation) =>
        e.customer ? (
          <div>
            <Link
              to={`/customer/${e.customer.id}`}
              onClick={(ev) => ev.stopPropagation()}
              className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#0071E3]"
            >
              {e.customer.name}
            </Link>
            <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{e.customer.customerCode}</div>
          </div>
        ) : (
          <span className="font-medium">{e.task}</span>
        ),
    },
    {
      title: 'Stage',
      key: 'stage',
      render: (_: unknown, e: Escalation) => (
        <StatusBadge status="NEUTRAL" dot={false} label={e.stage ? stageLabel(e.stage) : 'Overdue Task'} />
      ),
    },
    {
      title: 'Responsible',
      key: 'assignee',
      render: (_: unknown, e: Escalation) => (
        <span className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7]">
          <User size={13} strokeWidth={1.5} className="text-[#86868B]" />
          {assigneeName(e)}
        </span>
      ),
    },
    {
      title: 'Delay',
      key: 'delay',
      sorter: (a: Escalation, b: Escalation) => a.delayDays - b.delayDays,
      render: (_: unknown, e: Escalation) => (
        <span className={`font-semibold tabular-nums ${e.severity === 'CRITICAL' ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}>
          {days(e.delayDays)}
        </span>
      ),
    },
    {
      title: 'Severity',
      key: 'severity',
      render: (_: unknown, e: Escalation) => (
        <StatusBadge status={e.severity} label={e.severity === 'CRITICAL' ? 'Critical' : 'Warning'} />
      ),
    },
    {
      title: 'Last Activity',
      key: 'last',
      render: (_: unknown, e: Escalation) => (
        <span className="tabular-nums text-[#6E6E73]">
          {e.lastEventAt ? dayjs(e.lastEventAt).format('D MMM YYYY') : '—'}
        </span>
      ),
    },
    {
      title: 'Action',
      key: 'actions',
      align: 'right' as const,
      render: (_: unknown, e: Escalation) =>
        e.kind === 'TASK' ? (
          <span className="text-[12px] text-[#86868B]">Closes with task</span>
        ) : (
          <div className="flex items-center justify-end gap-1.5" onClick={(ev) => ev.stopPropagation()}>
            {canReassign(e.stage) && (
              <Button variant="primary" size="compact" onClick={() => open('reassign', e)}>
                {e.assignee ? 'Reassign' : 'Assign'}
              </Button>
            )}
            <Button variant="secondary" size="compact" onClick={() => open('note', e)}>
              Note
            </Button>
            <Button variant="ghost" size="compact" onClick={() => open('resolve', e)}>
              Resolve
            </Button>
          </div>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Escalation Log
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Resolve overdue pipeline bottlenecks and reassign stalled customer stages
        </p>
      </div>

      {isError && !escalations.length ? (
        <LoadError error={error} onRetry={refetch} />
      ) : (
        <DataTable
          columns={columns}
          dataSource={visible}
          rowKey="id"
          loading={isLoading}
          onRowClick={(record) => setSelectedRow(record)}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          emptyTitle={escalations.length ? 'No matching escalations' : 'No active escalations'}
          emptyDescription={escalations.length ? 'Try adjusting your search or severity filter.' : 'All workflow stages are currently within SLA.'}
          toolbar={{
            searchValue: search,
            onSearchChange: setSearch,
            searchPlaceholder: 'Search customer, task, or person...',
            activeTab: severity,
            onTabChange: (value) => setParams(value === 'ALL' ? {} : { severity: value }, { replace: true }),
            tabs: [
              { key: 'ALL', label: 'All', count: escalations.length },
              { key: 'CRITICAL', label: 'Critical', count: escalations.filter((e) => e.severity === 'CRITICAL').length },
              { key: 'WARNING', label: 'Warning', count: escalations.filter((e) => e.severity === 'WARNING').length },
            ],
          }}
        />
      )}

      <SlideOverDrawer
        open={!!selectedRow}
        onClose={() => setSelectedRow(null)}
        title={selectedRow?.customer?.name || selectedRow?.task || 'Escalation'}
        subtitle={
          selectedRow ? (
            <>
              <StatusBadge status={selectedRow.severity} />
              <span className="tabular-nums">{days(selectedRow.delayDays)} delayed</span>
            </>
          ) : null
        }
      >
        {selectedRow && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
              <div className="flex justify-between"><span className="text-[#6E6E73]">Stage</span><span className="font-medium">{selectedRow.stage ? stageLabel(selectedRow.stage) : 'Overdue Task'}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Responsible</span><span className="font-medium">{assigneeName(selectedRow)}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Last Activity</span><span className="tabular-nums">{selectedRow.lastEventAt ? dayjs(selectedRow.lastEventAt).format('D MMM YYYY') : '—'}</span></div>
            </div>
            {selectedRow.kind !== 'TASK' && (
              <div className="flex gap-2">
                {canReassign(selectedRow.stage) && (
                  <Button variant="primary" onClick={() => open('reassign', selectedRow)}>
                    {selectedRow.assignee ? 'Reassign' : 'Assign'}
                  </Button>
                )}
                <Button variant="secondary" onClick={() => open('note', selectedRow)}>
                  Add Note
                </Button>
                <Button variant="ghost" onClick={() => open('resolve', selectedRow)}>
                  Resolve
                </Button>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      <NoteModal
        target={dialog && dialog.type !== 'reassign' ? dialog.target : null}
        mode={dialog?.type === 'resolve' ? 'resolve' : 'note'}
        onClose={() => setDialog(null)}
      />
      <ReassignModal target={dialog?.type === 'reassign' ? dialog.target : null} onClose={() => setDialog(null)} />
    </div>
  );
};

export default EscalationLog;
