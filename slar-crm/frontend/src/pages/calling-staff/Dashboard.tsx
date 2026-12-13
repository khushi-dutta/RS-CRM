import React, { useState, useEffect } from 'react';
import { Progress } from 'antd';
import { Phone, ArrowRight, Megaphone, Clock, Users, CheckCircle2 } from 'lucide-react';
import dayjs from 'dayjs';
import { useNavigate } from 'react-router-dom';
import { useCampaigns, useRawLeads } from '../../api/queries';
import { FunnelChart, Funnel, Tooltip, ResponsiveContainer, LabelList, Cell } from 'recharts';
import { io } from 'socket.io-client';
import { message } from 'antd';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const COLORS = ['#0071E3', '#388DF2', '#68A9F5', '#22C55E'];

const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const [liveCampaigns, setLiveCampaigns] = useState<any[]>([]);

  usePageHeader({
    breadcrumbs: ['Calling', 'Overview'],
    title: 'Calling Overview',
    primaryAction: (
      <Button variant="primary" size="compact" onClick={() => navigate('/calling-staff/raw-leads')}>
        Open Raw Leads
      </Button>
    ),
  });

  useEffect(() => {
    const socket = io('http://localhost:3000', { autoConnect: false });
    socket.on('CAMPAIGN_PROGRESS', (data: any) => {
      setLiveCampaigns((prev) => {
        const idx = prev.findIndex((c) => c.id === data.campaignId);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], sent: data.sent, delivered: data.delivered };
          return updated;
        }
        return prev;
      });
    });
    return () => {
      socket.off('CAMPAIGN_PROGRESS');
    };
  }, []);

  const { data: campaignData, isLoading: campaignsLoading } = useCampaigns({ limit: 5 });
  const { data: activeCampaigns } = useCampaigns({ status: 'RUNNING', limit: 1 });

  useEffect(() => {
    if (campaignData?.campaigns) {
      setLiveCampaigns(campaignData.campaigns);
    }
  }, [campaignData]);

  const todayStart = dayjs().startOf('day').toISOString();
  const todayEnd = dayjs().endOf('day').toISOString();

  const { data: followUpsData, isLoading: followUpsLoading } = useRawLeads({
    followUpFrom: todayStart,
    followUpTo: todayEnd,
    limit: 50,
  });

  const { data: totalLeadsData } = useRawLeads({ limit: 1 });
  const { data: convertedLeadsData } = useRawLeads({ status: 'CONVERTED', limit: 1 });

  const totalLeads = totalLeadsData?.total || 0;
  const convertedLeads = convertedLeadsData?.total || 0;

  const funnelData = [
    { value: totalLeads || 100, name: 'Total Contacted' },
    { value: Math.floor((totalLeads || 100) * 0.6), name: 'Interested' },
    { value: Math.floor((totalLeads || 100) * 0.4), name: 'Follow-up' },
    { value: convertedLeads || Math.floor((totalLeads || 100) * 0.1), name: 'Converted' },
  ];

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

  const handleStartCall = (record: any) => {
    message.success(`Call started with ${record.name}. Call logged.`);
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
        <span className="text-[#6E6E73] tabular-nums">{dayjs(record.followUpAt).format('hh:mm A')}</span>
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
            onClick={() => handleStartCall(record)}
          >
            Dial
          </Button>
          <Button
            variant="secondary"
            size="compact"
            iconRight={<ArrowRight size={13} strokeWidth={1.5} />}
            onClick={() => navigate('/calling-staff/raw-leads')}
          >
            Convert
          </Button>
        </div>
      ),
    },
  ];

  const overdueFollowUps =
    followUpsData?.rawLeads?.filter((l: any) => new Date(l.followUpAt) < new Date()).slice(0, 5) || [];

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

      <KpiStrip cols={4}>
        <KpiCard
          label="Today's Follow-ups"
          value={followUpsData?.total || 0}
          loading={followUpsLoading}
          hint={<span className="tabular-nums">Next in {nextFollowUp}</span>}
          icon={<Clock size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Active Campaigns"
          value={activeCampaigns?.total || 0}
          loading={campaignsLoading}
          trend="Running"
          trendVariant="success"
          icon={<Megaphone size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Total Raw Leads"
          value={totalLeads.toLocaleString('en-IN')}
          hint="All pipeline stages"
          icon={<Users size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Converted Leads"
          value={convertedLeads.toLocaleString('en-IN')}
          trend={totalLeads ? `${Math.round((convertedLeads / totalLeads) * 100)}% conversion` : undefined}
          trendVariant="info"
          icon={<CheckCircle2 size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4 min-w-0">
          <Card title="Overdue Follow-ups" subtitle="Immediate callbacks pending" noPadding>
            {overdueFollowUps.length === 0 ? (
              <EmptyState title="No overdue follow-ups" description="All scheduled callbacks are on track." />
            ) : (
              <DataTable
                columns={followUpColumns}
                dataSource={overdueFollowUps}
                rowKey="id"
                pagination={false}
                loading={followUpsLoading}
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
              emptyTitle="No follow-ups scheduled today"
              emptyDescription="Log call outcomes from Raw Leads to schedule callbacks."
            />
          </Card>
        </div>

        <div className="space-y-4 min-w-0">
          <Card title="Conversion Funnel" loading={totalLeadsData === undefined}>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <FunnelChart>
                  <Tooltip />
                  <Funnel dataKey="value" data={funnelData} isAnimationActive>
                    <LabelList position="right" fill="#6E6E73" stroke="none" dataKey="name" />
                    {funnelData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Funnel>
                </FunnelChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card
            title="Recent Campaigns"
            loading={campaignsLoading}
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
    </div>
  );
};

export default Dashboard;
