import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Users, UserCheck, IndianRupee, Target } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer } from 'recharts';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const mockPipelineData = [
  { stage: 'New', leads: 45 },
  { stage: 'Contacted', leads: 30 },
  { stage: 'Surveyed', leads: 20 },
  { stage: 'Proposals', leads: 15 },
  { stage: 'Won', leads: 8 },
];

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
    queryFn: async () => ({ customerCount: 45, leadCount: 120, teamCount: 8, revenue: 1500000 }),
    refetchInterval: 30000,
  });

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
        <KpiCard label="Total Revenue" value={`₹${(stats?.revenue || 0).toLocaleString('en-IN')}`} loading={isLoading} trend="YTD Channel" trendVariant="success" icon={<IndianRupee size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card title="Activity Pipeline" subtitle="Leads across conversion stages" loading={isLoading} className="lg:col-span-2">
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mockPipelineData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(0,0,0,0.06)" />
                <XAxis dataKey="stage" axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#6E6E73', fontSize: 12 }} />
                <RechartsTooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} />
                <Bar dataKey="leads" fill="#0071E3" radius={[4, 4, 0, 0]} barSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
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
              Company & GST Settings
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
};

export default DealerDashboard;
