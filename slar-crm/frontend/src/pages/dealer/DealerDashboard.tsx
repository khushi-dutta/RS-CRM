import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users, UserCheck, IndianRupee, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import { api } from '../../lib/api';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

export const DealerDashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Dealer Portal', 'Overview'],
    title: 'Dealer Overview',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/dealer/my-customers')}>
        View Customers
      </Button>
    ),
  });

  const { data: stats, isLoading } = useQuery({
    queryKey: ['dealerDashboard'],
    queryFn: async () => (await api.get('/dealer/dashboard')).data?.data,
    refetchInterval: 30000,
  });

  const pipelineData = stats?.pipeline || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Dealer Overview
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Real-time metrics for your dealership operations and pipeline
        </p>
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Total Customers" value={stats?.customerCount || 0} loading={isLoading} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard label="Active Leads" value={stats?.leadCount || 0} loading={isLoading} trend="Open pipeline" trendVariant="info" icon={<Target size={16} strokeWidth={1.5} />} />
        <KpiCard label="Team Members" value={stats?.teamCount || 0} loading={isLoading} icon={<UserCheck size={16} strokeWidth={1.5} />} onClick={() => navigate('/dealer/team')} />
        <KpiCard label="Total Revenue" value={`₹${Number(stats?.revenue || 0).toLocaleString('en-IN')}`} loading={isLoading} trend="Paid Invoices" trendVariant="success" icon={<IndianRupee size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Activity Pipeline" subtitle="Leads across conversion stages" loading={isLoading} className="lg:col-span-2">
          {pipelineData.length === 0 ? (
            <EmptyState title="No lead pipeline data yet" description="Lead stages for your dealership will populate automatically." />
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipelineData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
                  <XAxis dataKey="stage" axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                  <RechartsTooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                  <Bar dataKey="leads" fill="#0071E3" radius={[4, 4, 0, 0]} barSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Quick Navigation" subtitle="Manage your dealership">
          <div className="space-y-2.5">
            <Button variant="secondary" fullWidth onClick={() => navigate('/dealer/my-customers')}>
              Browse Customer Records
            </Button>
            <Button variant="secondary" fullWidth onClick={() => navigate('/dealer/team')}>
              Manage Dealership Team
            </Button>
            <Button variant="secondary" fullWidth onClick={() => navigate('/dealer/settings')}>
              Company &amp; GST Settings
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default DealerDashboard;
