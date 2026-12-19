import React, { useState, useEffect } from 'react';
import { Alert, Progress } from 'antd';
import { Phone, ArrowRight, Megaphone, Clock, Users, CheckCircle2 } from 'lucide-react';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCampaigns, useRawLeads } from '../../api/queries';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { FunnelChart, Funnel, Tooltip, ResponsiveContainer, LabelList, Cell } from 'recharts';
import { CallLogModal } from '../../components/CallLogModal';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const COLORS = ['#0071E3', '#388DF2', '#68A9F5', '#22C55E'];

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  usePageHeader({
    breadcrumbs: ['Calling', 'Overview'],
    title: 'Calling Overview',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/calling-staff/raw-leads')}>
        Open Raw Leads
      </Button>
    ),
  });

  const campaignsQuery = useCampaigns({ limit: 5 });
  const { data: campaignData, isLoading: campaignsLoading } = campaignsQuery;
  const activeQuery = useCampaigns({ status: 'RUNNING', limit: 1 });
  const { data: activeCampaigns } = activeQuery;
  const liveCampaigns = campaignData?.campaigns || [];

  const todayStart = dayjs().startOf('day').toISOString();
  const todayEnd = dayjs().endOf('day').toISOString();

  const followUpsQuery = useRawLeads({
    followUpFrom: todayStart,
    followUpTo: todayEnd,
    openOnly: true,
    limit: 100,
  });

  // Refetched as the minutes pass, so a follow-up becomes overdue on its own
  const [now, setNow] = useState(() => dayjs().startOf('minute').toISOString());
  useEffect(() => {
    const timer = setInterval(() => setNow(dayjs().startOf('minute').toISOString()), 60000);
    return () => clearInterval(timer);
  }, []);
  const overdue = useRawLeads({ followUpTo: now, openOnly: true, limit: 100 });
  const overdueFollowUps = overdue.data?.rawLeads || [];

  const [call, setCall] = useState<{ lead: any; disposition?: string } | null>(null);

  const { data: followUpsData, isLoading: followUpsLoading } = followUpsQuery;
  const funnelQuery = useQuery({
    queryKey: ['calling-dashboard-stats'],
    queryFn: async () => (await api.get('/raw-leads/dashboard-stats')).data?.data,
    refetchInterval: 30000,
  });

  const { data: funnelStats, isLoading: funnelLoading } = funnelQuery;

  const totalLeads = funnelStats?.total || 0;
  const convertedLeads = funnelStats?.converted || 0;

  const funnelData = [
    { value: funnelStats?.contacted || 0, name: 'Contacted' },
    { value: funnelStats?.interested || 0, name: 'Interested' },
    { value: funnelStats?.followUp || 0, name: 'Follow-up' },
    { value: convertedLeads, name: 'Converted' },
  ].filter((d) => d.value > 0);

  const [nextFollowUp, setNextFollowUp] = useState<string>('--:--:--');
  useEffect(() => {
    const nextItem = followUpsData?.rawLeads?.find((l: any) => new Date(l.followUpAt) > new Date());
    if (!nextItem) return;

    const interval = setInterval(() => {
      const now = Date.now();
      const target = new Date(nextItem.followUpAt).getTime();
      const distance = target - now;
      if (distance < 0) {
        setNextFollowUp('Overdue');
        clearInterval(interval);
      } else {
        const h = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const m = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
        const s = Math.floor((distance % (1000 * 60)) / 1000);
        setNextFollowUp(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [followUpsData]);

  const closeCall = () => {
    setCall(null);
    queryClient.invalidateQueries({ queryKey: ['calling-dashboard-stats'] });
  };

  const followUpColumns = [
    {
      title: 'Name',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => (
        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate block max-w-[160px]" title={text}>
          {text}
        </span>
      ),
    },
    {
      title: 'Phone',
      dataIndex: 'phone',
      key: 'phone',
      render: (text: string) => <span className="text-[#6E6E73] tabular-nums font-mono text-[12.5px]">{text}</span>,
    },
    {
      title: 'Scheduled',
      key: 'followUpAt',
      render: (_: any, record: any) => (
        <span className="text-[#6E6E73] tabular-nums">
          {dayjs(record.followUpAt).format(dayjs(record.followUpAt).isSame(dayjs(), 'day') ? 'hh:mm A' : 'DD MMM, hh:mm A')}
        </span>
      ),
    },
    {
      title: 'Action',
      key: 'action',
      align: 'right' as const,
      render: (_: any, record: any) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="primary"
            size="compact"
            icon={<Phone size={13} strokeWidth={1.75} />}
            href={`tel:${record.phone}`}
            onClick={() => setCall({ lead: record })}
          >
            Dial
          </Button>
          <Button
            variant="secondary"
            size="compact"
            iconRight={<ArrowRight size={13} strokeWidth={1.5} />}
            onClick={() => setCall({ lead: record, disposition: 'CONVERT' })}
          >
            Convert
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Calling Overview
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Daily follow-up queue, conversion funnel, and outreach campaign progress
        </p>
      </div>

      <LoadError queries={[followUpsQuery, funnelQuery, campaignsQuery, activeQuery]} message="The calling overview could not be loaded" />

      <KpiStrip cols={4}>
        <KpiCard
          label="Today's Follow-ups"
          value={followUpsData?.total || 0}
          loading={followUpsLoading}
          failed={followUpsQuery.isLoadingError}
          hint={<span className="tabular-nums">Next in {nextFollowUp}</span>}
          icon={<Clock size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Active Campaigns"
          value={activeCampaigns?.total || 0}
          loading={activeQuery.isLoading}
          failed={activeQuery.isLoadingError}
          trend="Running"
          trendVariant="success"
          icon={<Megaphone size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Total Raw Leads"
          value={totalLeads.toLocaleString('en-IN')}
          loading={funnelLoading}
          failed={funnelQuery.isLoadingError}
          hint="All pipeline stages"
          icon={<Users size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Converted Leads"
          value={convertedLeads.toLocaleString('en-IN')}
          loading={funnelLoading}
          failed={funnelQuery.isLoadingError}
          trend={totalLeads ? `${Math.round((convertedLeads / totalLeads) * 100)}% conversion` : undefined}
          trendVariant="info"
          icon={<CheckCircle2 size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <Card title="Overdue Follow-ups" subtitle={overdue.data?.total ? `${overdue.data.total} callbacks are late` : 'Callbacks that are late, from any day'} noPadding>
            {overdue.isError ? (
              <Alert type="error" showIcon className="m-4" message={errorText(overdue.error, 'The overdue follow-ups could not be loaded')} />
            ) : overdueFollowUps.length === 0 && !overdue.isLoading ? (
              <EmptyState title="No overdue follow-ups" description="All scheduled callbacks are on track." />
            ) : (
              <DataTable
                columns={followUpColumns}
                dataSource={overdueFollowUps}
                rowKey="id"
                pagination={{ pageSize: 5 }}
                loading={overdue.isLoading}
              />
            )}
          </Card>

          <Card title="Today's Scheduled Follow-ups" subtitle="Callbacks scheduled for today" noPadding>
            <DataTable
              columns={followUpColumns}
              dataSource={followUpsData?.rawLeads || []}
              rowKey="id"
              pagination={{ pageSize: 5 }}
              loading={followUpsLoading}
              failed={followUpsQuery.isLoadingError}
              emptyTitle="No follow-ups scheduled today"
              emptyDescription="Log call outcomes from Raw Leads to schedule callbacks."
            />
          </Card>
        </div>

        <div className="space-y-4 min-w-0">
          <Card title="Conversion Funnel" loading={funnelLoading} failed={funnelQuery.isLoadingError}>
            {funnelData.length === 0 ? (
              <EmptyState title="No funnel activity yet" description="Raw lead call statuses will render here once calls are logged." />
            ) : (
              <div className="space-y-3">
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height={208}>
                    <FunnelChart>
                      <Tooltip />
                      <Funnel dataKey="value" data={funnelData} isAnimationActive={false}>
                        <LabelList position="right" fill="#6E6E73" stroke="none" dataKey="name" />
                        {funnelData.map((_, index) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Funnel>
                    </FunnelChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[12px] pt-2 border-t border-[rgba(0,0,0,0.06)]">
                  {funnelData.map((item, idx) => (
                    <div key={item.name} className="flex items-center justify-between px-2 py-1 rounded bg-[#F9FAFB]">
                      <span className="flex items-center gap-1.5 text-[#6E6E73]">
                        <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COLORS[idx % COLORS.length] }} />
                        {item.name}
                      </span>
                      <span className="font-semibold tabular-nums text-[#1D1D1F]">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          <Card
            title="Recent Campaigns"
            loading={campaignsLoading}
            failed={campaignsQuery.isLoadingError}
            noPadding
            extra={
              <Button variant="ghost" size="compact" onClick={() => navigate('/calling-staff/campaigns')}>
                All
              </Button>
            }
          >
            {liveCampaigns.length === 0 ? (
              <EmptyState title="No campaigns yet" className="py-8" />
            ) : (
              <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
                {liveCampaigns.map((item: any) => {
                  const percent = item.target > 0 ? Math.round((item.sent / item.target) * 100) : 0;
                  return (
                    <div
                      key={item.id}
                      onClick={() => navigate(`/calling-staff/campaigns/${item.id}`)}
                      className="px-5 py-3.5 hover:bg-[#F5F5F7] dark:hover:bg-white/5 cursor-pointer transition-colors"
                    >
                      <div className="flex justify-between items-center gap-2 mb-1.5">
                        <span className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {item.name}
                        </span>
                        <StatusBadge status={item.status} />
                      </div>
                      <Progress percent={percent} size="small" strokeColor="#0071E3" showInfo={false} />
                      <div className="text-[11.5px] text-[#6E6E73] mt-1 tabular-nums">
                        Sent: {item.sent} / {item.target || 0} · Delivered: {item.delivered}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      {call && (
        <CallLogModal visible onClose={closeCall} rawLead={call.lead} initialDisposition={call.disposition} />
      )}
    </div>
  );
};

export default Dashboard;
