import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Spin } from 'antd';
import { User, Trophy, Clock, FileCheck, Phone } from 'lucide-react';
import dayjs from 'dayjs';
import { BoardCustomer, LoadError, ReassignModal, TeamMember, days, stageLabel, useBoard, useTeam } from './shared';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { DataTable, SegmentedTabs } from '../../components/ui/DataTable';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

type Work = TeamMember['work'][number];

const TEAMS = {
  SALESPERSON: { label: 'Sales', active: 'Open leads', completed: 'Deals closed', avg: 'lead to deal', late: 'missed visit' },
  DOCUMENTATION: { label: 'Documentation', active: 'In progress', completed: 'Approved', avg: 'to approve', late: 'over 4 days' },
  INSTALLATION: { label: 'Installation', active: 'In progress', completed: 'Installed', avg: 'dispatch to install', late: 'over 4 days' },
};

const TeamPerformance: React.FC = () => {
  const { data: people = [], isLoading, isError, error, refetch } = useTeam();
  const { data: board = [] } = useBoard();
  const [role, setRole] = useState<TeamMember['role']>('SALESPERSON');
  const [selected, setSelected] = useState<TeamMember | null>(null);
  const [reassigning, setReassigning] = useState<BoardCustomer | null>(null);

  usePageHeader({
    breadcrumbs: ['Operations', 'Team Workload'],
    title: 'Team Workload',
  });

  const team = TEAMS[role];
  const isSales = role === 'SALESPERSON';
  const members = people.filter((p) => p.role === role).sort((a, b) => b.completedCount - a.completedCount);
  const current = people.find((p) => p.id === selected?.id) ?? selected;

  const workColumns = [
    {
      title: isSales ? 'Lead' : 'Customer',
      key: 'name',
      render: (_: unknown, w: Work) => (
        <div>
          {isSales ? (
            <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{w.name}</span>
          ) : (
            <Link to={`/customer/${w.id}`} className="font-medium text-[#0071E3] hover:underline">
              {w.name}
            </Link>
          )}
          <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{w.code}</div>
        </div>
      ),
    },
    {
      title: isSales ? 'Created' : 'Waiting Since',
      key: 'since',
      render: (_: unknown, w: Work) => <span className="tabular-nums text-[#6E6E73]">{dayjs(w.since).format('D MMM YYYY')}</span>,
    },
    {
      title: 'Status',
      key: 'step',
      render: (_: unknown, w: Work) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <StatusBadge status="IN_PROGRESS" label={stageLabel(w.step)} />
          {w.late && <StatusBadge status="CRITICAL" label={isSales ? 'Missed visit' : 'Late'} />}
        </div>
      ),
    },
    ...(isSales
      ? []
      : [
          {
            title: 'Action',
            key: 'action',
            align: 'right' as const,
            render: (_: unknown, w: Work) => {
              const customer = board.find((c) => c.id === w.id);
              return (
                <Button variant="secondary" size="compact" disabled={!customer} onClick={() => setReassigning(customer!)}>
                  Reassign
                </Button>
              );
            },
          },
        ]),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Team Performance
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Active caseload, completion velocity, and SLA flags by department
          </p>
        </div>

        <SegmentedTabs
          value={role}
          onChange={(v) => setRole(v as TeamMember['role'])}
          options={Object.entries(TEAMS).map(([key, { label }]) => ({ key, label }))}
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-24"><Spin size="large" /></div>
      ) : isError && !people.length ? (
        <LoadError error={error} onRetry={refetch} />
      ) : !members.length ? (
        <Card>
          <EmptyState title="No active team members" description="No active personnel found for this department." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {members.map((user, index) => (
            <Card key={user.id} onClick={() => setSelected(user)} className="relative">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar size={42} className="bg-[#EAF3FF] text-[#0071E3] font-semibold shrink-0" icon={<User size={20} />} />
                  <div className="min-w-0">
                    <h3 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] m-0 truncate">
                      {user.name}
                    </h3>
                    <span className="text-[12px] text-[#6E6E73]">{team.label} team</span>
                  </div>
                </div>
                {index === 0 && user.completedCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF6E7] text-[#B45309] text-[11px] font-medium shrink-0">
                    <Trophy size={11} /> Top
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 mb-4 tabular-nums">
                <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3 border border-[rgba(0,0,0,0.06)]">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] flex items-center gap-1">
                    <FileCheck size={12} /> {team.completed}
                  </div>
                  <div className="text-[20px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mt-1">
                    {user.completedCount}
                  </div>
                </div>
                <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3 border border-[rgba(0,0,0,0.06)]">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] flex items-center gap-1">
                    <User size={12} /> {team.active}
                  </div>
                  <div className="text-[20px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mt-1">
                    {user.activeCount}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap justify-between items-center gap-2 text-[12px] pt-3 border-t border-[rgba(0,0,0,0.07)]">
                <span className="flex items-center gap-1.5 text-[#6E6E73] tabular-nums">
                  <Clock size={13} strokeWidth={1.5} />
                  {user.avgDays === null ? 'No average yet' : `${user.avgDays < 1 ? 'Less than a day' : days(user.avgDays)} ${team.avg}`}
                </span>
                {user.overdueCount > 0 ? (
                  <StatusBadge status="CRITICAL" label={`${user.overdueCount} ${team.late}`} />
                ) : (
                  user.activeCount > 0 && <StatusBadge status="ACTIVE" label="On track" />
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <SlideOverDrawer
        open={!!selected}
        onClose={() => setSelected(null)}
        width={600}
        title={current?.name || ''}
        subtitle={
          current ? (
            <span className="tabular-nums">
              {team.active}: {current.activeCount} · {team.completed}: {current.completedCount}
            </span>
          ) : null
        }
        headerExtra={
          current?.phone ? (
            <a href={`tel:${current.phone}`}>
              <Button variant="secondary" size="compact" icon={<Phone size={13} />}>
                {current.phone}
              </Button>
            </a>
          ) : null
        }
      >
        <DataTable
          columns={workColumns}
          dataSource={current?.work || []}
          rowKey="id"
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          emptyTitle="Nothing in progress"
          emptyDescription="This team member currently has no open assignments."
        />
      </SlideOverDrawer>

      <ReassignModal target={reassigning} onClose={() => setReassigning(null)} />
    </div>
  );
};

export default TeamPerformance;
