import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Progress } from 'antd';
import { AlertTriangle, Clock, TrendingUp, Users, Layers } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, LabelList, Legend } from 'recharts';
import { useThemeStore } from '../../store/themeStore';
import { LoadError, STAGES, days, rupees, shortRupees, useBoard, useEscalations, useReports, useTeam } from './shared';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const TEAM_LIMIT = 8;

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const board = useBoard();
  const escalations = useEscalations();
  const team = useTeam();
  const reports = useReports();
  const { isDarkMode } = useThemeStore();

  usePageHeader({
    breadcrumbs: ['Operations', 'Overview'],
    title: 'Operations Overview',
    primaryAction: (
      <Button
        variant="primary"
        size="compact"
        icon={<Layers size={14} strokeWidth={1.75} />}
        onClick={() => navigate('/project-head/kanban')}
      >
        Open Pipeline
      </Button>
    ),
  });

  const colors = isDarkMode
    ? { open: '#0071E3', done: '#22C55E', text: '#A1A1A6', surface: '#1C1C1E' }
    : { open: '#0071E3', done: '#22C55E', text: '#6E6E73', surface: '#FFFFFF' };
  const tooltip = {
    contentStyle: { background: colors.surface, border: '1px solid rgba(0,0,0,0.07)', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.08)' },
    itemStyle: { color: colors.text },
    cursor: { fill: 'rgba(0,0,0,0.04)' },
  };

  const countOf = (severity: string) => escalations.data?.filter((e) => e.severity === severity).length ?? 0;

  const stages = STAGES.filter((s) => s.key !== 'COMPLETED').map(({ key, label }) => {
    const waiting = (board.data ?? []).filter((c) => c.stage === key);
    const count = waiting.length;
    const critical = waiting.filter((c) => c.delayFlag === 'RED').length;
    return {
      key,
      label,
      count,
      critical,
      warning: waiting.filter((c) => c.delayFlag === 'AMBER').length,
      onTime: count ? Math.round(((count - critical) / count) * 100) : null,
      average: count ? Math.round((waiting.reduce((sum, c) => sum + c.daysInStage, 0) / count) * 10) / 10 : null,
    };
  });

  const activePipelineCount = stages.reduce((sum, s) => sum + s.count, 0);

  const busiest = [...(team.data ?? [])]
    .filter((p) => p.activeCount || p.completedCount)
    .sort((a, b) => b.activeCount - a.activeCount || b.completedCount - a.completedCount)
    .slice(0, TEAM_LIMIT);

  const revenue = reports.data?.revenue;
  const money = [
    { name: 'Open proposals', value: revenue?.proposed ?? 0 },
    { name: 'Invoiced', value: revenue?.invoiced ?? 0 },
    { name: 'Collected', value: revenue?.collected ?? 0 },
  ];

  const stageColumns = [
    {
      title: 'Stage',
      dataIndex: 'label',
      key: 'label',
      render: (text: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</span>,
    },
    {
      title: 'Customers',
      dataIndex: 'count',
      key: 'count',
      align: 'right' as const,
      render: (v: number) => <span className="tabular-nums font-medium">{v}</span>,
    },
    {
      title: 'Average Wait',
      dataIndex: 'average',
      key: 'average',
      render: (v: number | null) => <span className="tabular-nums text-[#6E6E73]">{v === null ? '—' : days(v)}</span>,
    },
    {
      title: '3–4 Days',
      dataIndex: 'warning',
      key: 'warning',
      align: 'right' as const,
      render: (v: number) => <span className={`tabular-nums ${v > 0 ? 'text-[#B45309] font-medium' : 'text-[#6E6E73]'}`}>{v}</span>,
    },
    {
      title: 'Over 4 Days',
      dataIndex: 'critical',
      key: 'critical',
      align: 'right' as const,
      render: (v: number) => <span className={`tabular-nums ${v > 0 ? 'text-[#B91C1C] font-semibold' : 'text-[#6E6E73]'}`}>{v}</span>,
    },
    {
      title: 'Within SLA (≤ 4d)',
      dataIndex: 'onTime',
      key: 'onTime',
      width: 180,
      render: (v: number | null) =>
        v === null ? (
          '—'
        ) : (
          <Progress
            percent={v}
            size="small"
            strokeColor={v > 90 ? '#22C55E' : v > 75 ? '#0071E3' : '#EF4444'}
            format={(p) => <span className="tabular-nums text-[12px]">{p}%</span>}
          />
        ),
    },
  ];

  const queries = [board, escalations, team, reports];
  const failed = queries.find((q) => q.isError && !q.data);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Operations Command Center
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Fulfilment SLA adherence, team workload, and stage bottlenecks
        </p>
      </div>

      {failed ? (
        <LoadError error={failed.error} onRetry={() => queries.filter((q) => q.isError).forEach((q) => q.refetch())} />
      ) : (
        <>
          <KpiStrip cols={4}>
            <KpiCard
              label="Critical Escalations"
              value={countOf('CRITICAL')}
              loading={escalations.isLoading}
              trend="Over 4 days delayed"
              trendVariant={countOf('CRITICAL') > 0 ? 'danger' : 'success'}
              icon={<AlertTriangle size={16} strokeWidth={1.5} />}
              onClick={() => navigate('/project-head/escalations?severity=CRITICAL')}
            />
            <KpiCard
              label="SLA Warnings"
              value={countOf('WARNING')}
              loading={escalations.isLoading}
              trend="2–4 days in stage"
              trendVariant={countOf('WARNING') > 0 ? 'warning' : 'neutral'}
              icon={<Clock size={16} strokeWidth={1.5} />}
              onClick={() => navigate('/project-head/escalations?severity=WARNING')}
            />
            <KpiCard
              label="Active Customers"
              value={activePipelineCount}
              loading={board.isLoading}
              hint="Across fulfilment stages"
              icon={<Users size={16} strokeWidth={1.5} />}
              onClick={() => navigate('/project-head/kanban')}
            />
            <KpiCard
              label="Collected Revenue"
              value={shortRupees(revenue?.collected ?? 0)}
              loading={reports.isLoading}
              hint={`Invoiced: ${shortRupees(revenue?.invoiced ?? 0)}`}
              icon={<TrendingUp size={16} strokeWidth={1.5} />}
            />
          </KpiStrip>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card
              title="Pipeline Health"
              className="h-full"
              extra={<Link to="/project-head/kanban" className="text-[13px] font-medium text-[#0071E3]">Open pipeline</Link>}
              loading={board.isLoading}
              empty={!stages.some((s) => s.count)}
              emptyTitle="No customers in progress"
            >
              <div className="space-y-4">
                {stages.map((s) => (
                  <div key={s.key}>
                    <div className="flex justify-between text-[13px] mb-1 font-medium tabular-nums">
                      <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {s.label} <span className="text-[#86868B]">({s.count})</span>
                      </span>
                      {s.critical > 0 ? (
                        <span className="text-[#B91C1C] font-semibold">{s.critical} delayed</span>
                      ) : s.warning > 0 ? (
                        <span className="text-[#B45309] font-medium">{s.warning} warning</span>
                      ) : (
                        s.count > 0 && <span className="text-[#157F3D] font-medium">On track</span>
                      )}
                    </div>
                    <Progress
                      percent={s.count ? 100 : 0}
                      success={{ percent: s.onTime ?? 0, strokeColor: '#22C55E' }}
                      strokeColor="#EF4444"
                      showInfo={false}
                      size="small"
                    />
                  </div>
                ))}
              </div>
            </Card>

            <Card
              title="Team Workload"
              className="h-full"
              extra={<Link to="/project-head/team" className="text-[13px] font-medium text-[#0071E3]">See team</Link>}
              loading={team.isLoading}
              empty={!busiest.length}
              emptyTitle="No active assignments"
            >
              <ResponsiveContainer width="100%" height={Math.max(180, 50 + busiest.length * 34)}>
                <BarChart data={busiest} margin={{ top: 0, right: 28, left: 0, bottom: 0 }} layout="vertical" barGap={2}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} width={100} tick={{ fill: colors.text, fontSize: 12 }} />
                  <RechartsTooltip {...tooltip} />
                  <Legend formatter={(value) => <span style={{ color: colors.text, fontSize: 12 }}>{value}</span>} />
                  <Bar dataKey="activeCount" name="Open" fill={colors.open} radius={[0, 4, 4, 0]} barSize={10}>
                    <LabelList dataKey="activeCount" position="right" fill={colors.text} fontSize={11} />
                  </Bar>
                  <Bar dataKey="completedCount" name="Completed" fill={colors.done} radius={[0, 4, 4, 0]} barSize={10}>
                    <LabelList dataKey="completedCount" position="right" fill={colors.text} fontSize={11} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card
              title="Revenue Pipeline"
              className="h-full"
              loading={reports.isLoading}
              empty={!money.some((m) => m.value)}
              emptyTitle="No proposals or invoices yet"
            >
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={money} margin={{ top: 0, right: 64, left: 0, bottom: 0 }} layout="vertical">
                  <XAxis type="number" hide />
                  <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} width={105} tick={{ fill: colors.text, fontSize: 12 }} />
                  <RechartsTooltip {...tooltip} formatter={(value: any) => [rupees(value), 'Amount']} />
                  <Bar dataKey="value" fill={colors.open} radius={[0, 4, 4, 0]} barSize={18}>
                    <LabelList dataKey="value" position="right" fill={colors.text} fontSize={12} formatter={(v: any) => shortRupees(v)} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <Card title="Waiting Time by Stage" noPadding>
            <DataTable
              dataSource={stages}
              columns={stageColumns}
              rowKey="key"
              loading={board.isLoading}
              pagination={false}
            />
          </Card>
        </>
      )}
    </div>
  );
};

export default Dashboard;
