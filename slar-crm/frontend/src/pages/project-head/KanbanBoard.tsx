import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Select, Timeline, Spin } from 'antd';
import {
  Clock,
  User,
  Phone,
  MapPin,
  AlertTriangle,
  ArrowUpRight,
  MessageSquarePlus,
  UserCheck,
  CheckCircle2,
  Layers,
  Check,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import {
  BoardCustomer,
  LoadError,
  NoteModal,
  ReassignModal,
  STAGES,
  Stage,
  assigneeName,
  canReassign,
  days,
  humanize,
  shortRupees,
  stageLabel,
  useBoard,
} from './shared';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { DataTable } from '../../components/ui/DataTable';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const ProgressTimeline: React.FC<{ customer: BoardCustomer }> = ({ customer }) => {
  const { data: events = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['customers', 'project-head', 'progress', customer.id],
    queryFn: async () => (await api.get(`/project-head/customer/${customer.id}/progress`)).data.data as any[],
  });
  if (isLoading) return <div className="py-6 flex justify-center"><Spin /></div>;
  if (isError) return <LoadError error={error} onRetry={refetch} />;

  return (
    <Timeline
      items={[
        ...events.map((e) => ({
          color: '#22C55E',
          children: (
            <div>
              <div className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {humanize(e.eventType)}{' '}
                <span className="font-normal text-[#86868B] tabular-nums">({dayjs(e.createdAt).format('D MMM YYYY')})</span>
              </div>
              <div className="text-[12.5px] text-[#6E6E73] mt-0.5">{e.description}</div>
              {e.by && <div className="text-[11.5px] text-[#86868B] mt-0.5">by {e.by}</div>}
            </div>
          ),
        })),
        ...(customer.stage === 'COMPLETED'
          ? []
          : [
              {
                color: customer.delayFlag === 'RED' ? '#EF4444' : '#0071E3',
                children: (
                  <span className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    Waiting for: {stageLabel(customer.stage)}
                  </span>
                ),
              },
            ]),
      ]}
    />
  );
};

const STAGE_INDEX: Record<Stage, number> = {
  DOCUMENTS: 0,
  SURVEY: 1,
  MATERIAL: 2,
  INSTALLATION: 3,
  PAYMENT: 4,
  COMPLETED: 5,
};

const DELAY_LABELS: Record<string, string> = {
  RED: 'Critical',
  AMBER: 'Warning',
  GREEN: 'On Track',
};

const KanbanBoard: React.FC = () => {
  const { data: customers = [], isLoading, isError, error, refetch } = useBoard();
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | Stage>('ALL');
  const [flag, setFlag] = useState('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalTarget, setModalTarget] = useState<{ customer: BoardCustomer; mode: 'note' | 'reassign' } | null>(null);

  usePageHeader(
    {
      breadcrumbs: ['Operations', 'Fulfillment Pipeline'],
      title: 'Fulfillment Pipeline',
      primaryAction:
        stageFilter !== 'ALL' || flag !== 'ALL' || search ? (
          <Button
            variant="secondary"
            size="compact"
            onClick={() => {
              setStageFilter('ALL');
              setFlag('ALL');
              setSearch('');
            }}
          >
            Reset Filters
          </Button>
        ) : undefined,
    },
    [stageFilter, flag, search]
  );

  const selected = customers.find((c) => c.id === selectedId) ?? null;

  const term = search.trim().toLowerCase();

  const searchAndHealthFiltered = useMemo(
    () =>
      customers.filter(
        (c) =>
          (!term ||
            [c.name, c.customerCode, c.phone, c.city, assigneeName(c)].some((v) =>
              v.toLowerCase().includes(term)
            )) &&
          (flag === 'ALL' || (c.stage !== 'COMPLETED' && c.delayFlag === flag))
      ),
    [customers, term, flag]
  );

  const visible = useMemo(() => {
    const list =
      stageFilter === 'ALL'
        ? searchAndHealthFiltered
        : searchAndHealthFiltered.filter((c) => c.stage === stageFilter);
    return [...list].sort((a, b) => {
      if (a.stage === 'COMPLETED' && b.stage !== 'COMPLETED') return 1;
      if (b.stage === 'COMPLETED' && a.stage !== 'COMPLETED') return -1;
      return b.daysInStage - a.daysInStage;
    });
  }, [searchAndHealthFiltered, stageFilter]);

  const stageSummaries = useMemo(
    () =>
      STAGES.map((s, idx) => {
        const items = searchAndHealthFiltered.filter((c) => c.stage === s.key);
        const critical = items.filter((c) => c.stage !== 'COMPLETED' && c.delayFlag === 'RED').length;
        const warning = items.filter((c) => c.stage !== 'COMPLETED' && c.delayFlag === 'AMBER').length;
        const totalValue = items.reduce((sum, c) => sum + (c.value || 0), 0);
        return {
          ...s,
          stepNumber: idx + 1,
          count: items.length,
          critical,
          warning,
          totalValue,
        };
      }),
    [searchAndHealthFiltered]
  );

  const columns: ColumnsType<BoardCustomer> = [
    {
      title: 'Customer',
      dataIndex: 'name',
      key: 'name',
      sorter: (a, b) => a.name.localeCompare(b.name),
      render: (name: string, c) => (
        <div className="min-w-0">
          <Link
            to={`/customer/${c.id}`}
            onClick={(e) => e.stopPropagation()}
            className="text-[13.5px] font-semibold text-[#0071E3] hover:underline block truncate max-w-[180px]"
          >
            {name}
          </Link>
          <div className="flex items-center gap-1.5 text-[11.5px] text-[#6E6E73] font-mono tabular-nums">
            <span className="truncate max-w-[130px]" title={c.customerCode}>
              {c.customerCode}
            </span>
            {c.dealer && (
              <span className="font-sans text-[#86868B] truncate max-w-[90px]">· {c.dealer}</span>
            )}
          </div>
        </div>
      ),
    },
    {
      title: 'Stage',
      dataIndex: 'stage',
      key: 'stage',
      sorter: (a, b) => STAGE_INDEX[a.stage] - STAGE_INDEX[b.stage],
      render: (stage: Stage) => {
        const idx = STAGE_INDEX[stage];
        const total = STAGES.length;
        return (
          <div className="w-[125px]">
            <div className="flex items-center justify-between gap-1.5 mb-1.5">
              <span className="text-[12.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                {stageLabel(stage)}
              </span>
              <span className="text-[11px] font-medium text-[#86868B] tabular-nums shrink-0">
                {idx + 1}/{total}
              </span>
            </div>
            <div className="flex items-center gap-1" aria-hidden="true">
              {STAGES.map((st, sIdx) => (
                <span
                  key={st.key}
                  className={[
                    'h-1.5 flex-1 rounded-full transition-colors',
                    sIdx < idx
                      ? 'bg-[#22C55E]'
                      : sIdx === idx
                        ? stage === 'COMPLETED'
                          ? 'bg-[#22C55E]'
                          : 'bg-[#0071E3]'
                        : 'bg-[#E5E5EA] dark:bg-white/10',
                  ].join(' ')}
                />
              ))}
            </div>
          </div>
        );
      },
    },
    {
      title: 'Owner',
      key: 'assignee',
      render: (_, c) => {
        const name = assigneeName(c);
        const unassigned = c.stage !== 'COMPLETED' && c.stage !== 'MATERIAL' && !c.assignee;
        return c.stage === 'COMPLETED' ? (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-[#157F3D] font-medium whitespace-nowrap">
            <CheckCircle2 size={13} strokeWidth={1.75} /> Delivered
          </span>
        ) : unassigned ? (
          <span className="inline-flex items-center gap-1 text-[12.5px] text-[#B45309] font-medium whitespace-nowrap">
            <User size={13} strokeWidth={1.5} /> Unassigned
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#1D1D1F] dark:text-[#F5F5F7] max-w-[125px]">
            <User size={13} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
            <span className="truncate">{name}</span>
          </span>
        );
      },
    },
    {
      title: 'Age',
      dataIndex: 'daysInStage',
      key: 'daysInStage',
      sorter: (a, b) => a.daysInStage - b.daysInStage,
      render: (d: number, c) =>
        c.stage === 'COMPLETED' ? (
          <span className="text-[12.5px] text-[#6E6E73] tabular-nums whitespace-nowrap">
            {dayjs(c.since).format('D MMM YYYY')}
          </span>
        ) : (
          <StatusBadge
            status={c.delayFlag}
            label={`${d}d · ${DELAY_LABELS[c.delayFlag] || c.delayFlag}`}
          />
        ),
    },
    {
      title: 'Value',
      dataIndex: 'value',
      key: 'value',
      align: 'right',
      sorter: (a, b) => (a.value || 0) - (b.value || 0),
      render: (val: number) => (
        <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums whitespace-nowrap">
          {shortRupees(val || 0)}
        </span>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right',
      render: (_, c) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {canReassign(c.stage) && (
            <Button
              variant={c.assignee ? 'secondary' : 'primary'}
              size="compact"
              icon={<UserCheck size={13} strokeWidth={1.5} />}
              onClick={() => setModalTarget({ customer: c, mode: 'reassign' })}
            >
              {c.assignee ? 'Reassign' : 'Assign'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            tooltip="Add Note"
            aria-label="Add note"
            icon={<MessageSquarePlus size={14} strokeWidth={1.5} />}
            onClick={() => setModalTarget({ customer: c, mode: 'note' })}
          />
        </div>
      ),
    },
  ];

  const notLoaded = isError && !customers.length;
  const activeTotal = customers.filter((c) => c.stage !== 'COMPLETED').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between items-end gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Fulfillment Pipeline
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Click any stage below to filter customers, check progress, or assign owners in one click
          </p>
        </div>
        <div className="text-[12.5px] text-[#6E6E73] tabular-nums flex items-center gap-1.5">
          <Layers size={14} strokeWidth={1.5} />
          <span>{notLoaded ? 'Not loaded' : `${activeTotal} active · ${customers.length} total`}</span>
        </div>
      </div>

      {/* Stage Journey Step Cards — Replaces wide multi-column Kanban */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {stageSummaries.map((s) => {
          const active = stageFilter === s.key;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setStageFilter(active ? 'ALL' : s.key)}
              className={[
                'text-left rounded-[12px] p-3.5 transition-all cursor-pointer border-0',
                active
                  ? 'bg-[#EAF3FF] dark:bg-[#0071E3]/15 ring-2 ring-[#0071E3] shadow-card'
                  : 'bg-white dark:bg-[#1C1C1E] shadow-card hover:shadow-apple-hover',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] truncate">
                  {s.stepNumber}. {s.label}
                </span>
                {active && (
                  <span className="text-[10.5px] font-semibold text-[#0071E3]">Filtered</span>
                )}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[22px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums leading-tight">
                  {notLoaded ? '—' : s.count}
                </span>
                <span className="text-[11.5px] font-medium text-[#6E6E73] tabular-nums">
                  {notLoaded ? '' : shortRupees(s.totalValue)}
                </span>
              </div>
              <div className="mt-1.5 text-[11.5px] font-medium tabular-nums">
                {notLoaded ? (
                  <span className="text-[#6E6E73]">Not loaded</span>
                ) : s.key === 'COMPLETED' ? (
                  <span className="text-[#157F3D]">Finished</span>
                ) : s.critical > 0 ? (
                  <span className="text-[#B91C1C]">{s.critical} delayed</span>
                ) : s.warning > 0 ? (
                  <span className="text-[#B45309]">{s.warning} warning</span>
                ) : s.count > 0 ? (
                  <span className="text-[#157F3D]">On track</span>
                ) : (
                  <span className="text-[#86868B]">Empty</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {notLoaded ? (
        <LoadError error={error} onRetry={refetch} />
      ) : (
        <DataTable
          columns={columns}
          dataSource={visible}
          rowKey="id"
          loading={isLoading}
          onRowClick={(record) => setSelectedId(record.id)}
          pagination={{ pageSize: 15 }}
          emptyTitle={
            stageFilter !== 'ALL'
              ? `No customers in ${stageLabel(stageFilter)}`
              : 'No matching customers'
          }
          emptyDescription={
            customers.length
              ? 'Try clearing your stage, health, or search filters.'
              : 'Customers appear here automatically when a deal is closed.'
          }
          emptyActionLabel={stageFilter !== 'ALL' || flag !== 'ALL' || search ? 'Show All Customers' : undefined}
          onEmptyAction={
            stageFilter !== 'ALL' || flag !== 'ALL' || search
              ? () => {
                  setStageFilter('ALL');
                  setFlag('ALL');
                  setSearch('');
                }
              : undefined
          }
          toolbar={{
            searchValue: search,
            onSearchChange: setSearch,
            searchPlaceholder: 'Search customer, code, or assignee...',
            activeTab: flag,
            onTabChange: setFlag,
            tabs: [
              { key: 'ALL', label: 'All', count: customers.length },
              {
                key: 'RED',
                label: 'Critical',
                count: customers.filter((c) => c.stage !== 'COMPLETED' && c.delayFlag === 'RED').length,
              },
              {
                key: 'AMBER',
                label: 'Warning',
                count: customers.filter((c) => c.stage !== 'COMPLETED' && c.delayFlag === 'AMBER').length,
              },
              {
                key: 'GREEN',
                label: 'On Track',
                count: customers.filter((c) => c.stage !== 'COMPLETED' && c.delayFlag === 'GREEN').length,
              },
            ],
            filters: (
              <Select
                value={stageFilter}
                onChange={(val) => setStageFilter(val)}
                style={{ minWidth: 170 }}
                options={[
                  { value: 'ALL', label: `All Stages (${searchAndHealthFiltered.length})` },
                  ...stageSummaries.map((s) => ({
                    value: s.key,
                    label: `${s.stepNumber}. ${s.label} (${s.count})`,
                  })),
                ]}
              />
            ),
          }}
        />
      )}

      <SlideOverDrawer
        open={!!selected}
        onClose={() => setSelectedId(null)}
        width={520}
        title={selected?.name || ''}
        subtitle={
          selected ? (
            <>
              <span className="font-mono tabular-nums">{selected.customerCode}</span>
              <StatusBadge status={selected.stage} label={stageLabel(selected.stage)} />
            </>
          ) : null
        }
        headerExtra={
          selected ? (
            <Link to={`/customer/${selected.id}`}>
              <Button variant="secondary" size="compact" iconRight={<ArrowUpRight size={13} />}>
                Open Record
              </Button>
            </Link>
          ) : null
        }
        tabs={
          selected
            ? [
                {
                  key: 'overview',
                  label: 'Overview',
                  content: (
                    <div className="space-y-4">
                      <div className="bg-[#F9FAFB] dark:bg-white/5 p-3.5 rounded-[10px] border border-[rgba(0,0,0,0.07)]">
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-2.5">
                          Fulfillment Journey
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {STAGES.map((st, idx) => {
                            const curIdx = selected.stage === 'COMPLETED' ? STAGES.length : STAGE_INDEX[selected.stage];
                            const done = idx < curIdx;
                            const current = idx === curIdx;
                            return (
                              <div
                                key={st.key}
                                className={[
                                  'flex items-center gap-2 px-2.5 py-2 rounded-[8px] text-[12px] font-medium border',
                                  done
                                    ? 'bg-[#E8F8EE] border-[#22C55E]/20 text-[#157F3D]'
                                    : current
                                      ? 'bg-[#EAF3FF] border-[#0071E3]/30 text-[#0062C4]'
                                      : 'bg-white dark:bg-[#1C1C1E] border-[rgba(0,0,0,0.07)] text-[#86868B]',
                                ].join(' ')}
                              >
                                <span
                                  className={[
                                    'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold tabular-nums shrink-0',
                                    done
                                      ? 'bg-[#22C55E] text-white'
                                      : current
                                        ? 'bg-[#0071E3] text-white'
                                        : 'bg-[#F2F2F7] dark:bg-white/10 text-[#86868B]',
                                  ].join(' ')}
                                >
                                  {done ? <Check size={11} strokeWidth={2.5} /> : idx + 1}
                                </span>
                                <span className="truncate">{st.label}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {selected.stage !== 'COMPLETED' && selected.delayFlag === 'RED' && (
                        <div className="bg-[#FEECEC] text-[#B91C1C] px-3.5 py-2.5 rounded-[8px] text-[12.5px] flex items-center gap-2">
                          <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
                          <span>More than 4 days in {stageLabel(selected.stage)}.</span>
                        </div>
                      )}

                      <div className="bg-[#F9FAFB] dark:bg-white/5 p-4 rounded-[10px] border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
                        {selected.stage !== 'COMPLETED' && (
                          <>
                            <div className="flex justify-between">
                              <span className="text-[#6E6E73] flex items-center gap-1.5"><User size={14} /> Assigned</span>
                              <span className="font-medium">{assigneeName(selected)}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#6E6E73] flex items-center gap-1.5"><Clock size={14} /> Stage Age</span>
                              <span className={`font-semibold tabular-nums ${selected.delayFlag === 'RED' ? 'text-[#B91C1C]' : ''}`}>
                                {days(selected.daysInStage)}
                              </span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between">
                          <span className="text-[#6E6E73] flex items-center gap-1.5"><Phone size={14} /> Phone</span>
                          <a href={`tel:${selected.phone}`} className="tabular-nums text-[#0071E3] font-medium">{selected.phone}</a>
                        </div>
                        {selected.city && (
                          <div className="flex justify-between">
                            <span className="text-[#6E6E73] flex items-center gap-1.5"><MapPin size={14} /> City</span>
                            <span>{selected.city}</span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span className="text-[#6E6E73]">Deal Value</span>
                          <span className="font-semibold tabular-nums">{shortRupees(selected.value || 0)}</span>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        {canReassign(selected.stage) && (
                          <Button
                            variant="primary"
                            onClick={() => setModalTarget({ customer: selected, mode: 'reassign' })}
                          >
                            {selected.assignee ? 'Reassign' : 'Assign Owner'}
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          onClick={() => setModalTarget({ customer: selected, mode: 'note' })}
                        >
                          Add Note
                        </Button>
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'timeline',
                  label: 'Activity Timeline',
                  content: <ProgressTimeline customer={selected} />,
                },
              ]
            : undefined
        }
      />

      <NoteModal
        target={modalTarget?.mode === 'note' ? modalTarget.customer : null}
        mode="note"
        onClose={() => setModalTarget(null)}
      />
      <ReassignModal
        target={modalTarget?.mode === 'reassign' ? modalTarget.customer : null}
        onClose={() => setModalTarget(null)}
      />
    </div>
  );
};

export default KanbanBoard;
