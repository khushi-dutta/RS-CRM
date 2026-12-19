import React, { useMemo } from 'react';
import { IndianRupee, TrendingUp, AlertCircle, FileText, ArrowUpRight } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const Dashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Finance', 'Overview'],
    title: 'Financial Overview',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/accountant/invoices')}>
        Invoice Center
      </Button>
    ),
  });

  const summaryQuery = useQuery({
    queryKey: ['finance-summary'],
    queryFn: async () => (await api.get('/accounts/summary')).data.data,
    refetchInterval: 30000,
  });

  const monthlyQuery = useQuery<any[]>({
    queryKey: ['finance-monthly'],
    queryFn: async () => (await api.get('/accounts/monthly-collection')).data.data || [],
    refetchInterval: 30000,
  });

  const receivablesQuery = useQuery({
    queryKey: ['finance-receivables'],
    queryFn: async () => (await api.get('/accounts/receivables')).data.data,
    refetchInterval: 30000,
  });

  const { data: summary, isLoading: summaryLoading } = summaryQuery;
  const { data: monthly = [], isLoading: flowLoading } = monthlyQuery;
  const { data: receivables, isLoading: recLoading } = receivablesQuery;

  const stats = summary || {
    totalRevenue: 0,
    thisMonthCollected: 0,
    totalOutstanding: 0,
    overdueCount: 0,
    overdueAmount: 0,
    avgDealValue: 0,
    totalCustomers: 0,
  };

  const overdueList: any[] = useMemo(() => {
    const raw = receivables?.overdue || [];
    return raw.slice(0, 5).map((inv: any) => ({
      id: inv.id,
      customerId: inv.customerId,
      name: inv.customer?.name || 'Customer',
      invoiceNumber: inv.invoiceNumber,
      amount: inv.dueAmount ?? inv.totalAmount ?? 0,
      days: inv.dueDate ? Math.max(0, dayjs().diff(dayjs(inv.dueDate), 'day')) : 0,
    }));
  }, [receivables]);

  const agingData = useMemo(() => {
    if (!receivables) return [];
    const sum = (arr: any[] = []) => arr.reduce((s, i) => s + (i.dueAmount ?? i.totalAmount ?? 0), 0);
    return [
      { name: 'Upcoming', value: sum(receivables.future), color: '#22C55E' },
      { name: 'Due This Month', value: sum(receivables.dueThisMonth), color: '#0071E3' },
      { name: 'Due This Week', value: sum(receivables.dueThisWeek), color: '#F59E0B' },
      { name: 'Overdue', value: sum(receivables.overdue), color: '#EF4444' },
    ].filter((d) => d.value > 0);
  }, [receivables]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Financial Overview
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Collections velocity, aging receivables, and billing pipeline{summary ? ` across ${stats.totalCustomers || 0} customers` : ''}
        </p>
      </div>

      <LoadError queries={[summaryQuery, monthlyQuery, receivablesQuery]} message="The finance overview could not be loaded" />

      <KpiStrip cols={4}>
        <KpiCard
          label="Collected This Month"
          value={`₹${Math.round(stats.thisMonthCollected || 0).toLocaleString('en-IN')}`}
          loading={summaryLoading}
          failed={summaryQuery.isLoadingError}
          trend="Month to date"
          trendVariant="success"
          icon={<TrendingUp size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Total Outstanding"
          value={`₹${Math.round(stats.totalOutstanding || 0).toLocaleString('en-IN')}`}
          loading={summaryLoading}
          failed={summaryQuery.isLoadingError}
          trend="Open invoices"
          trendVariant="warning"
          icon={<IndianRupee size={16} strokeWidth={1.5} />}
          onClick={() => navigate('/accountant/receivables')}
        />
        <KpiCard
          label="Overdue Balance"
          value={`₹${Math.round(stats.overdueAmount || 0).toLocaleString('en-IN')}`}
          loading={summaryLoading}
          failed={summaryQuery.isLoadingError}
          trend={`${stats.overdueCount || 0} overdue`}
          trendVariant={stats.overdueCount ? 'danger' : 'neutral'}
          icon={<AlertCircle size={16} strokeWidth={1.5} />}
          onClick={() => navigate('/accountant/receivables')}
        />
        <KpiCard
          label="Total Revenue"
          value={`₹${Math.round(stats.totalRevenue || 0).toLocaleString('en-IN')}`}
          loading={summaryLoading}
          failed={summaryQuery.isLoadingError}
          hint={`Avg deal: ₹${Math.round(stats.avgDealValue || 0).toLocaleString('en-IN')}`}
          icon={<FileText size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Monthly Collections" subtitle="12-month received payments" loading={flowLoading} failed={monthlyQuery.isLoadingError} className="lg:col-span-2 min-w-0">
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
                <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(val: any) => `₹${Math.round(val / 1000)}k`} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <RechartsTooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Collected']} />
                <Bar dataKey="collection" name="Collected" fill="#0071E3" radius={[6, 6, 0, 0]} barSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <div className="space-y-4 min-w-0">
          <Card title="Receivables Mix" loading={recLoading} failed={receivablesQuery.isLoadingError} empty={!agingData.length} emptyTitle="No open receivables">
            <div className="h-44 w-full flex justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={agingData} innerRadius={46} outerRadius={68} paddingAngle={4} dataKey="value">
                    {agingData.map((entry: any, index: number) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip formatter={(value: any) => [`₹${Number(value).toLocaleString('en-IN')}`, 'Amount']} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-3 mt-2">
              {agingData.map((m: any, i: number) => (
                <div key={i} className="flex items-center text-[11.5px] text-[#6E6E73]">
                  <span className="w-2.5 h-2.5 rounded-full mr-1.5" style={{ backgroundColor: m.color }} />
                  <span>{m.name}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card title="Overdue Accounts" noPadding failed={receivablesQuery.isLoadingError}>
            {overdueList.length === 0 ? (
              <EmptyState title="No overdue accounts" description="All active invoices are within their due dates." className="py-8" />
            ) : (
              <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
                {overdueList.map((item) => (
                  <div key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => navigate(`/customer/${item.customerId}`)}
                        className="bg-transparent border-0 p-0 text-[13.5px] font-medium text-[#0071E3] hover:underline cursor-pointer truncate block max-w-full text-left"
                      >
                        {item.name}
                      </button>
                      <div className="text-[11.5px] text-[#B91C1C] font-medium tabular-nums">
                        {item.invoiceNumber} · {item.days}d overdue
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[13.5px] font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
                        ₹{Math.round(item.amount).toLocaleString('en-IN')}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Open ${item.name}`}
                        icon={<ArrowUpRight size={13} strokeWidth={1.5} />}
                        onClick={() => navigate(`/customer/${item.customerId}`)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
