import React, { useMemo } from 'react';
import { Alert, Badge } from 'antd';
import { useNavigate } from 'react-router-dom';
import { Users, CheckCircle2, Clock, AlertTriangle, FileText } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip } from 'recharts';
import { useQuery } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const SCHEMES = [
  { category: 'PM Surya Ghar', status: 'pmSuryaStatus', done: 'APPROVED' },
  { category: 'CM Scheme', status: 'cmSchemeStatus', done: 'APPROVED', applies: 'cmSchemeApplicable' },
  { category: 'Loan Process', status: 'loanStatus', done: 'DISBURSED', applies: 'loanApplicable' },
  { category: 'Net Metering', status: 'netMeteringStatus', done: 'APPROVED' },
];

const daysSince = (date: string) => Math.floor((Date.now() - new Date(date).getTime()) / 86400000);

const Dashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Documentation', 'Overview'],
    title: 'Documentation Overview',
    primaryAction: (
      <Button
        variant="primary"
        size="compact"
        icon={<FileText size={14} strokeWidth={1.75} />}
        onClick={() => navigate('/documentation/customers')}
      >
        Open Checklists
      </Button>
    ),
  });

  const { data: customers = [], isLoading: customersLoading, isError, isLoadingError } = useQuery<any[]>({
    queryKey: ['documentation-my-customers', 'dashboard'],
    queryFn: async () => (await backendApi.get('/documentation/my-customers')).data.data,
    refetchInterval: 30000,
  });

  const pending = useMemo(() => customers.filter((c) => c.completionPercentage < 100).reverse(), [customers]);
  const stats = {
    total: customers.length,
    complete: customers.length - pending.length,
    inProgress: pending.filter((c) => c.completionPercentage > 0).length,
    notStarted: pending.filter((c) => c.completionPercentage === 0).length,
  };

  const schemeProgress = useMemo(() => {
    const checklists = customers.map((c) => c.docChecklist).filter(Boolean);
    return SCHEMES.flatMap(({ category, status, done, applies }) => {
      const relevant = checklists.filter((k) => !applies || k[applies]);
      if (!relevant.length) return [];
      const completed = Math.round((relevant.filter((k) => k[status] === done).length / relevant.length) * 100);
      return [{ category, completed, remaining: 100 - completed }];
    });
  }, [customers]);

  return (
    <div className="space-y-6">
      {isError && <Alert message="The customers could not be loaded. Please refresh the page." type="error" showIcon />}

      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Documentation Dashboard
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Subsidy scheme approvals, net metering filings, and customer checklist completion
        </p>
      </div>

      <KpiStrip cols={4}>
        <KpiCard failed={isLoadingError} label="Total Customers" value={stats.total} loading={customersLoading} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard failed={isLoadingError}
          label="Complete"
          value={stats.complete}
          loading={customersLoading}
          trend={stats.total ? `${Math.round((stats.complete / stats.total) * 100)}% approved` : undefined}
          trendVariant="success"
          icon={<CheckCircle2 size={16} strokeWidth={1.5} />}
        />
        <KpiCard failed={isLoadingError} label="In Progress" value={stats.inProgress} loading={customersLoading} trend="Active filings" trendVariant="warning" icon={<Clock size={16} strokeWidth={1.5} />} />
        <KpiCard failed={isLoadingError} label="Not Started" value={stats.notStarted} loading={customersLoading} trend={stats.notStarted > 0 ? 'Needs action' : 'Clear'} trendVariant={stats.notStarted > 0 ? 'danger' : 'neutral'} icon={<AlertTriangle size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <Card
          title="Scheme Progress Completion"
          subtitle="Approval ratio across applicable programs"
          loading={customersLoading}
          failed={isLoadingError}
          empty={!schemeProgress.length}
          emptyTitle="No applications yet"
          className="xl:col-span-2"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={schemeProgress} layout="vertical" margin={{ top: 0, right: 24, left: 20, bottom: 0 }}>
                <XAxis type="number" hide domain={[0, 100]} />
                <YAxis dataKey="category" type="category" axisLine={false} tickLine={false} width={115} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <RechartsTooltip formatter={(value: any, name: any) => [`${value}%`, name === 'completed' ? 'Completed' : 'Remaining']} />
                <Bar dataKey="completed" stackId="a" fill="#22C55E" radius={[4, 0, 0, 4]} barSize={18} />
                <Bar dataKey="remaining" stackId="a" fill="#C7C7CC" radius={[0, 4, 4, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex justify-center gap-5 text-[12px] mt-2 text-[#6E6E73]">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-[#22C55E] rounded-sm" /> Completed</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-[#C7C7CC] rounded-sm" /> Remaining</span>
          </div>
        </Card>

        <Card
          title="Pending Checklists"
          subtitle="Longest waiting customers"
          loading={customersLoading}
          noPadding
        >
          {isError ? (
            <EmptyState title="Not loaded" description="The checklists could not be loaded, so nothing is known about them yet." />
          ) : customers.length === 0 ? (
            <EmptyState title="No customers yet" description="Customers given to you for documentation appear here." />
          ) : pending.length === 0 ? (
            <EmptyState title="All documents approved" description="Every customer checklist is 100% complete." />
          ) : (
            <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
              {pending.slice(0, 6).map((item: any) => (
                <div
                  key={item.id}
                  onClick={() => navigate(`/customer/${item.id}`)}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F5F5F7] dark:hover:bg-white/5 cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-full bg-[#FEECEC] text-[#B91C1C] flex items-center justify-center font-semibold text-[12px] shrink-0">
                      {item.name.split(' ').map((n: string) => n[0]).join('').slice(0, 2)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{item.name}</div>
                      <div className="text-[12px] text-[#6E6E73] flex items-center gap-2 tabular-nums mt-0.5">
                        <span className="text-[#B91C1C] font-medium">{daysSince(item.createdAt)}d waiting</span>
                        <Badge status="processing" text={`${item.completionPercentage}%`} />
                      </div>
                    </div>
                  </div>
                  <Button variant="ghost" size="compact">Open</Button>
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
