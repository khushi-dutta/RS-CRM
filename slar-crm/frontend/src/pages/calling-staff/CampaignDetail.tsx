import React from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Progress, message } from 'antd';
import { ArrowLeft, Play, Pause, Users, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { useCampaign, useUpdateCampaignStatus } from '../../api/queries';
import { errorText } from '../../lib/documents';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const CampaignDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const campaignQuery = useCampaign(id as string);
  const { data: campaign, isLoading } = campaignQuery;
  const updateStatus = useUpdateCampaignStatus();

  const handleStatusChange = (status: string) => {
    if (!campaign) return;
    updateStatus.mutate(
      { id: campaign.id, status },
      { onError: (err) => message.error(errorText(err, 'Could not change the campaign.')) }
    );
  };

  usePageHeader(
    {
      breadcrumbs: ['Calling', 'Campaigns', campaign?.name || 'Detail'],
      title: campaign?.name || 'Campaign Detail',
      primaryAction:
        campaign?.status === 'PAUSED' || campaign?.status === 'DRAFT' ? (
          <Button variant="primary" size="compact" disabled icon={<Play size={14} strokeWidth={1.75} />}>
            Start (Coming Soon)
          </Button>
        ) : campaign?.status === 'RUNNING' ? (
          <Button
            variant="destructive"
            size="compact"
            loading={updateStatus.isPending}
            icon={<Pause size={14} strokeWidth={1.75} />}
            onClick={() => handleStatusChange('PAUSED')}
          >
            Pause Campaign
          </Button>
        ) : null,
    },
    [campaign?.id, campaign?.name, campaign?.status, updateStatus.isPending]
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-56 rounded skeleton-shimmer" />
        <div className="h-28 rounded-[12px] skeleton-shimmer" />
        <div className="h-64 rounded-[12px] skeleton-shimmer" />
      </div>
    );
  }

  if (!campaign && (campaignQuery.error as any)?.response?.status !== 404) {
    return <LoadError queries={[campaignQuery]} message="The campaign could not be loaded" />;
  }

  if (!campaign) {
    return (
      <Card>
        <div className="text-center py-8 space-y-3">
          <div className="text-[15px] font-semibold">Campaign not found</div>
          <Button variant="secondary" onClick={() => navigate('/calling-staff/campaigns')}>
            Back to Campaigns
          </Button>
        </div>
      </Card>
    );
  }

  const totalContacts = campaign.rawLeads?.length || campaign.totalContacts || 0;
  const sent = campaign.sent || 0;
  const delivered = campaign.delivered || 0;
  const opened = campaign.opened || 0;
  const failed = campaign.failed || 0;
  const completionPercent = totalContacts > 0 ? Math.round((sent / totalContacts) * 100) : 0;

  const columns = [
    {
      title: 'Recipient Name',
      dataIndex: 'name',
      key: 'name',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    {
      title: 'Phone',
      dataIndex: 'phone',
      key: 'phone',
      render: (t: string) => <span className="font-mono text-[12.5px] text-[#6E6E73] tabular-nums">{t}</span>,
    },
    {
      title: 'Lead Status',
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <StatusBadge status={s} />,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Back to campaigns"
            icon={<ArrowLeft size={15} strokeWidth={1.5} />}
            onClick={() => navigate('/calling-staff/campaigns')}
          />
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                {campaign.name}
              </h1>
              <StatusBadge status={campaign.status} />
            </div>
            <p className="text-[13px] text-[#6E6E73] mt-0.5 mb-0 tabular-nums">
              {campaign.type} outreach · {completionPercent}% dispatched
            </p>
          </div>
        </div>
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Total Contacts" value={totalContacts.toLocaleString('en-IN')} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard label="Messages Sent" value={sent.toLocaleString('en-IN')} icon={<Send size={16} strokeWidth={1.5} />} />
        <KpiCard label="Delivered" value={delivered.toLocaleString('en-IN')} trend={`${opened} opened`} trendVariant="success" icon={<CheckCircle2 size={16} strokeWidth={1.5} />} />
        <KpiCard label="Failed" value={failed.toLocaleString('en-IN')} trendVariant={failed > 0 ? 'danger' : 'neutral'} trend={failed > 0 ? 'Check numbers' : 'No failures'} icon={<AlertCircle size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <Card title="Dispatch Progress">
        <div className="flex justify-between text-[13px] font-medium mb-2 tabular-nums">
          <span className="text-[#6E6E73]">Batch delivery completion</span>
          <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">{completionPercent}%</span>
        </div>
        <Progress
          percent={completionPercent}
          status={campaign.status === 'RUNNING' ? 'active' : 'normal'}
          strokeColor="#0071E3"
          showInfo={false}
        />
        <p className="text-[12.5px] text-[#6E6E73] mt-3 mb-0">
          Sending WhatsApp and email campaigns is coming soon, so nothing is sent yet. The contacts below stay saved.
        </p>
      </Card>

      <Card title="Recipients" noPadding>
        <DataTable
          columns={columns}
          dataSource={campaign.rawLeads || []}
          rowKey="id"
          pagination={{ pageSize: 15 }}
          emptyTitle="No recipients"
          emptyDescription="This campaign does not have any contacts attached."
        />
      </Card>
    </div>
  );
};

export default CampaignDetail;
