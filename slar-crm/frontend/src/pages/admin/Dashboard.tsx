import React, { useState, useEffect } from 'react';
import { Progress } from 'antd';
import { Users, Building2, TrendingUp, HardDrive, Database, Activity, Server, Cpu, ArrowRight } from 'lucide-react';
import { AreaChart, Area, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Legend } from 'recharts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const mockActivityData = [
  { date: 'Mon', logins: 120, leads: 40, customers: 15 },
  { date: 'Tue', logins: 132, leads: 55, customers: 22 },
  { date: 'Wed', logins: 101, leads: 35, customers: 18 },
  { date: 'Thu', logins: 145, leads: 65, customers: 28 },
  { date: 'Fri', logins: 150, leads: 70, customers: 30 },
  { date: 'Sat', logins: 80, leads: 25, customers: 10 },
  { date: 'Sun', logins: 60, leads: 15, customers: 5 },
];

const mockRevenueSource = [
  { name: 'Direct Sales', value: 5500000, color: '#0071E3' },
  { name: 'Dealer Network', value: 3200000, color: '#22C55E' },
  { name: 'Zone Partners', value: 1800000, color: '#F59E0B' },
];

const mockAuditLog = [
  { id: 1, action: 'User Created', target: 'amit@lohia.com', actor: 'Admin User', time: '10 mins ago', status: 'COMPLETED' },
  { id: 2, action: 'Role Updated', target: 'vikram.s', actor: 'Project Head', time: '1 hour ago', status: 'IN_PROGRESS' },
  { id: 3, action: 'Config Changed', target: 'Escalation SLA', actor: 'Admin User', time: '3 hours ago', status: 'WARNING' },
  { id: 4, action: 'User Deactivated', target: 'suresh.m', actor: 'Admin User', time: '5 hours ago', status: 'REJECTED' },
];

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [onlineUsers, setOnlineUsers] = useState<number>(142);
  const [systemMetrics, setSystemMetrics] = useState({ cpu: 45, memory: 62, db: 120 });

  usePageHeader({
    breadcrumbs: ['Admin', 'Console Overview'],
    title: 'Administrator Console',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/admin/users')}>
        Manage Users
      </Button>
    ),
  });

  useEffect(() => {
    const socket = io('http://localhost:3000', { autoConnect: false });
    socket.on('ACTIVE_USERS', (data: { count: number }) => {
      setOnlineUsers(data.count);
    });

    const interval = setInterval(() => {
      setSystemMetrics({
        cpu: Math.max(10, Math.min(100, Math.round(45 + (Math.random() * 20 - 10)))),
        memory: Math.max(20, Math.min(100, Math.round(62 + (Math.random() * 5 - 2)))),
        db: Math.max(50, Math.min(500, Math.round(120 + (Math.random() * 50 - 25)))),
      });
    }, 5000);

    return () => {
      socket.off('ACTIVE_USERS');
      clearInterval(interval);
    };
  }, []);

  const { data: statsData, isLoading: statsLoading } = useQuery({
    queryKey: ['admin-stats'],
    queryFn: async () => ({ totalDealers: 18, totalCustomers: 4250, storageUsed: 42.5 }),
    refetchInterval: 30000,
  });

  const { data: activityData, isLoading: activityLoading } = useQuery({
    queryKey: ['admin-activity'],
    queryFn: async () => mockActivityData,
    refetchInterval: 30000,
  });

  const { data: revenueData, isLoading: revenueLoading } = useQuery({
    queryKey: ['admin-revenue-source'],
    queryFn: async () => mockRevenueSource,
    refetchInterval: 30000,
  });

  const stats = statsData || { totalDealers: 0, totalCustomers: 0, storageUsed: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            Administrator Console
          </h1>
          <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
            System telemetry, dealer footprint, and audit activity
          </p>
        </div>
      </div>

      <KpiStrip cols={4}>
        <KpiCard
          label="Active Users Online"
          value={onlineUsers}
          trend="Live telemetry"
          trendVariant="success"
          icon={<Users size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Active Dealers"
          value={stats.totalDealers}
          loading={statsLoading}
          hint="Authorized regional partners"
          icon={<Building2 size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Total Customers"
          value={stats.totalCustomers.toLocaleString('en-IN')}
          loading={statsLoading}
          trend="+8.2% vs last month"
          trendVariant="success"
          icon={<TrendingUp size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Storage Used"
          value={`${stats.storageUsed} GB`}
          loading={statsLoading}
          hint="42.5% of 100 GB allocated"
          icon={<HardDrive size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card
          title="System Activity (7 Days)"
          subtitle="Daily authenticated logins and converted customers"
          loading={activityLoading}
          className="lg:col-span-2"
          extra={<Activity size={16} strokeWidth={1.5} className="text-[#86868B]" />}
        >
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={activityData || []} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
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
                <Area type="monotone" dataKey="logins" stroke="#0071E3" strokeWidth={2} fillOpacity={1} fill="url(#colorLogins)" name="User Logins" />
                <Area type="monotone" dataKey="customers" stroke="#22C55E" strokeWidth={2} fillOpacity={1} fill="url(#colorCustomers)" name="New Customers" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Revenue by Source (YTD)" subtitle="Distribution across channels" loading={revenueLoading}>
          <div className="h-72 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={revenueData || []} innerRadius={58} outerRadius={80} paddingAngle={4} dataKey="value">
                  {(revenueData || []).map((entry: any, index: number) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <RechartsTooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Revenue']} />
                <Legend verticalAlign="bottom" height={32} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Infrastructure Telemetry" subtitle="Live node utilization">
          <div className="space-y-4">
            <div>
              <div className="flex justify-between items-center text-[13px] font-medium mb-1.5">
                <span className="flex items-center gap-2 text-[#6E6E73]">
                  <Cpu size={14} strokeWidth={1.5} /> CPU Usage
                </span>
                <span className={`tabular-nums font-semibold ${systemMetrics.cpu > 80 ? 'text-[#B91C1C]' : 'text-[#157F3D]'}`}>
                  {systemMetrics.cpu}%
                </span>
              </div>
              <Progress percent={systemMetrics.cpu} showInfo={false} strokeColor={systemMetrics.cpu > 80 ? '#EF4444' : '#22C55E'} size="small" />
            </div>

            <div>
              <div className="flex justify-between items-center text-[13px] font-medium mb-1.5">
                <span className="flex items-center gap-2 text-[#6E6E73]">
                  <Server size={14} strokeWidth={1.5} /> Memory Usage
                </span>
                <span className={`tabular-nums font-semibold ${systemMetrics.memory > 85 ? 'text-[#B91C1C]' : 'text-[#0071E3]'}`}>
                  {systemMetrics.memory}%
                </span>
              </div>
              <Progress percent={systemMetrics.memory} showInfo={false} strokeColor={systemMetrics.memory > 85 ? '#EF4444' : '#0071E3'} size="small" />
            </div>

            <div>
              <div className="flex justify-between items-center text-[13px] font-medium mb-1.5">
                <span className="flex items-center gap-2 text-[#6E6E73]">
                  <Database size={14} strokeWidth={1.5} /> DB Throughput
                </span>
                <span className="tabular-nums font-semibold text-[#B45309]">{systemMetrics.db} qps</span>
              </div>
              <Progress percent={Math.min(100, (systemMetrics.db / 500) * 100)} showInfo={false} strokeColor="#F59E0B" size="small" />
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 space-y-2.5">
            <div className="flex justify-between items-center px-3 py-2 rounded-[8px] bg-[#F9FAFB] dark:bg-white/5">
              <span className="text-[13px] font-medium flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
                <Database size={14} strokeWidth={1.5} className="text-[#6E6E73]" /> Primary Postgres
              </span>
              <StatusBadge status="ACTIVE" label="Connected" />
            </div>
            <div className="flex justify-between items-center px-3 py-2 rounded-[8px] bg-[#F9FAFB] dark:bg-white/5">
              <span className="text-[13px] font-medium flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]">
                <HardDrive size={14} strokeWidth={1.5} className="text-[#6E6E73]" /> Object Storage
              </span>
              <StatusBadge status="WARNING" label="Elevated Latency" />
            </div>
          </div>
        </Card>

        <Card
          title="Recent Technical Audit Log"
          subtitle="Latest administrative and automated events"
          className="lg:col-span-2"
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
          <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
            {mockAuditLog.map((item) => (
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
                <span className="text-[12px] text-[#86868B] tabular-nums shrink-0">{item.time}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
