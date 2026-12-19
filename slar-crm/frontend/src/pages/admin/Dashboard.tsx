import React from 'react';
import { Progress } from 'antd';
import { Users, Building2, TrendingUp, FileText, Database, Activity, Server, Cpu, ArrowRight, ShieldCheck } from 'lucide-react';
import { AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend } from 'recharts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { api } from '../../lib/api';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

dayjs.extend(relativeTime);

const Dashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Admin', 'Console Overview'],
    title: 'Administrator Console',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/admin/users')}>
        Manage Users
      </Button>
    ),
  });

  const dashboard = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: async () => (await api.get('/admin/dashboard')).data.data,
    refetchInterval: 30000,
  });

  const health = useQuery({
    queryKey: ['admin-health'],
    queryFn: async () => (await api.get('/admin/health')).data.data,
    refetchInterval: 30000,
  });

  const { data: dashboardData, isLoading, isLoadingError: failed } = dashboard;
  const { data: healthData } = health;

  const stats = dashboardData?.stats || {
    activeUsers: 0,
    recentlyLoggedIn: 0,
    totalDealers: 0,
    totalCustomers: 0,
    totalDocuments: 0,
  };
  const activityData = dashboardData?.activityData || [];
  const revenueData = dashboardData?.revenueBySource || [];
  const systemMetrics = dashboardData?.systemMetrics || { cpuPct: 0, memoryPct: 0, dbLatencyMs: 0 };
  const recentAudit = dashboardData?.recentAudit || [];

  const dbConnected = healthData?.db === 'CONNECTED';
  const redisStatus = healthData?.redis || 'DISABLED';
  const s3Configured = healthData?.s3 === 'CONFIGURED';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Administrator Console
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            Live workspace metrics, dealer footprint, system health, and audit activity
          </p>
        </div>
      </div>

      <LoadError queries={[dashboard, health]} message="The overview could not be loaded" />

      <KpiStrip cols={4}>
        <KpiCard
          label="Active Users"
          value={stats.activeUsers}
          loading={isLoading}
          failed={failed}
          hint={`${stats.recentlyLoggedIn} signed in (24h)`}
          icon={<Users size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Active Dealers"
          value={stats.totalDealers}
          loading={isLoading}
          failed={failed}
          hint="Authorized regional partners"
          icon={<Building2 size={16} strokeWidth={1.5} />}
          onClick={() => navigate('/admin/dealers')}
        />
        <KpiCard
          label="Total Customers"
          value={Number(stats.totalCustomers || 0).toLocaleString('en-IN')}
          loading={isLoading}
          failed={failed}
          hint="Converted closed deals"
          icon={<TrendingUp size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Stored Documents"
          value={Number(stats.totalDocuments || 0).toLocaleString('en-IN')}
          loading={isLoading}
          failed={failed}
          hint={s3Configured ? 'Object storage configured' : 'Storage keys not configured'}
          icon={<FileText size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card
          title="System Activity (7 Days)"
          subtitle="Daily logins, created leads, and converted customers"
          loading={isLoading}
          failed={failed}
          className="lg:col-span-2"
          extra={<Activity size={16} strokeWidth={1.5} className="text-[#86868B]" />}
        >
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activityData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorLogins" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0071E3" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0071E3" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorCustomers" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22C55E" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#22C55E" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
                <RechartsTooltip />
                <Area type="monotone" dataKey="leads" stroke="#0071E3" strokeWidth={2} fillOpacity={1} fill="url(#colorLogins)" name="Leads Created" />
                <Area type="monotone" dataKey="customers" stroke="#22C55E" strokeWidth={2} fillOpacity={1} fill="url(#colorCustomers)" name="Customers Converted" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Collected Revenue by Channel" subtitle="Realized invoice payments" loading={isLoading} failed={failed}>
          {revenueData.length === 0 ? (
            <div className="h-72 flex items-center justify-center">
              <EmptyState title="No payments recorded yet" description="Collected invoice payments split between Direct and Dealer channels appear here." />
            </div>
          ) : (
            <div className="h-72 flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={revenueData} innerRadius={58} outerRadius={80} paddingAngle={4} dataKey="value">
                    {revenueData.map((entry: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Revenue']} />
                  <Legend verticalAlign="bottom" height={32} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Infrastructure Telemetry" subtitle="Live OS & service checks" loading={isLoading} failed={failed || health.isLoadingError}>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between items-center text-[13px] font-medium mb-1.5">
                <span className="flex items-center gap-2 text-[#6E6E73]">
                  <Cpu size={14} strokeWidth={1.5} /> Host CPU Load
                </span>
                <span className={`tabular-nums font-semibold ${systemMetrics.cpuPct > 80 ? 'text-[#B91C1C]' : 'text-[#157F3D]'}`}>
                  {systemMetrics.cpuPct}%
                </span>
              </div>
              <Progress percent={systemMetrics.cpuPct} showInfo={false} strokeColor={systemMetrics.cpuPct > 80 ? '#EF4444' : '#22C55E'} size="small" />
            </div>

            <div>
              <div className="flex justify-between items-center text-[13px] font-medium mb-1.5">
                <span className="flex items-center gap-2 text-[#6E6E73]">
                  <Server size={14} strokeWidth={1.5} /> System Memory
                </span>
                <span className={`tabular-nums font-semibold ${systemMetrics.memoryPct > 85 ? 'text-[#B91C1C]' : 'text-[#0071E3]'}`}>
                  {systemMetrics.memoryPct}%
                </span>
              </div>
              <Progress percent={systemMetrics.memoryPct} showInfo={false} strokeColor={systemMetrics.memoryPct > 85 ? '#EF4444' : '#0071E3'} size="small" />
            </div>

            <div className="mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 space-y-2.5">
              <div className="flex justify-between items-center px-3 py-2 rounded-[8px] bg-[#F9FAFB] dark:bg-white/5">
                <span className="text-[13px] font-medium flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <Database size={14} strokeWidth={1.5} className="text-[#6E6E73]" /> Primary Postgres
                </span>
                <StatusBadge
                  status={dbConnected ? 'ACTIVE' : 'REJECTED'}
                  label={dbConnected ? `Connected (${healthData?.dbLatencyMs ?? systemMetrics.dbLatencyMs} ms)` : 'Disconnected'}
                />
              </div>
              <div className="flex justify-between items-center px-3 py-2 rounded-[8px] bg-[#F9FAFB] dark:bg-white/5">
                <span className="text-[13px] font-medium flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <ShieldCheck size={14} strokeWidth={1.5} className="text-[#6E6E73]" /> Redis Cache
                </span>
                <StatusBadge
                  status={redisStatus === 'CONNECTED' ? 'ACTIVE' : redisStatus === 'DISABLED' ? 'PENDING' : 'WARNING'}
                  label={redisStatus === 'CONNECTED' ? 'Connected' : redisStatus === 'DISABLED' ? 'Disabled' : 'Reconnecting'}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card
          title="Recent Operations Log"
          subtitle="Latest recorded database events"
          className="lg:col-span-2"
          loading={isLoading}
          failed={failed}
          noPadding
          extra={
            <Button
              variant="ghost"
              size="compact"
              iconRight={<ArrowRight size={14} strokeWidth={1.5} />}
              onClick={() => navigate('/admin/audit')}
            >
              View All
            </Button>
          }
        >
          {recentAudit.length === 0 ? (
            <EmptyState title="No operations logged yet" description="User actions, deal closures, and system jobs will appear here." />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {recentAudit.map((item: any) => (
                <div
                  key={item.id}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <StatusBadge status={item.status} label={item.action} />
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {item.target}
                      </div>
                      <div className="text-[12px] text-[#6E6E73]">
                        Performed by {item.actor}
                      </div>
                    </div>
                  </div>
                  <span className="text-[12px] text-[#86868B] tabular-nums shrink-0">{dayjs(item.time).fromNow()}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
