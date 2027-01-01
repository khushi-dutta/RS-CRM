import { useEffect, useState } from 'react';
import { Form, Input, Select, DatePicker, Modal, Popconfirm, message } from 'antd';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Edit3,
  FileText,
  IndianRupee,
  Link2,
  Mail,
  MapPin,
  Phone,
  Share2,
  Sparkles,
  Sun,
  Trophy,
  User,
  UserX,
  AlertCircle,
  Box,
} from 'lucide-react';
import backendApi from '../../lib/axios';
import { useSalespeople } from '../../api/queries';
import { errorText } from '../../lib/documents';
import dayjs from 'dayjs';
import DealClosingModal from '../../components/deal/DealClosingModal';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { useShareProposal } from '../../components/proposal/useShareProposal';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { TextArea } = Input;

const PIPELINE_STAGES = [
  { key: 'NEW', label: 'New Lead' },
  { key: 'FOLLOW_UP', label: 'Follow Up' },
  { key: 'VISIT_SCHEDULED', label: 'Visit Scheduled' },
  { key: 'PROPOSAL_SENT', label: 'Proposal Sent' },
  { key: 'NEGOTIATION', label: 'Negotiation' },
  { key: 'WON', label: 'Won' },
];

const stageLabel = (status: string) =>
  status === 'LOST' ? 'Lead Lost' : PIPELINE_STAGES.find((s) => s.key === status)?.label || status;

const rupees = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const getInitials = (name: string) => name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);

const EVENT_ICON: Record<string, React.ReactNode> = {
  LEAD_CREATED: <Sparkles size={12} />,
  CALL_MADE: <Phone size={12} />,
  FOLLOW_UP_SCHEDULED: <Clock size={12} />,
  VISIT_SCHEDULED: <Calendar size={12} />,
  VISIT_COMPLETED: <CheckCircle2 size={12} />,
  PROPOSAL_SENT: <FileText size={12} />,
  NEGOTIATION: <User size={12} />,
  WON: <Trophy size={12} />,
  LOST: <AlertCircle size={12} />,
};

export default function LeadDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [followUpModalOpen, setFollowUpModalOpen] = useState(false);
  const [visitModalOpen, setVisitModalOpen] = useState(false);
  const [form] = Form.useForm();
  const [statusForm] = Form.useForm();
  const [followUpForm] = Form.useForm();
  const newStatus = Form.useWatch('status', statusForm);
  const [searchParams, setSearchParams] = useSearchParams();
  const [dealModalOpen, setDealModalOpen] = useState(false);

  const { data: lead, isLoading, error, refetch } = useQuery({
    queryKey: ['lead', id],
    queryFn: async () => (await backendApi.get(`/leads/${id}`)).data.data,
    enabled: !!id,
    retry: false,
  });

  const { data: salespeople } = useSalespeople(!!lead?.canReassign);

  const refreshLead = () => {
    ['lead', 'sales-leads', 'my-leads-summary', 'proposals'].forEach((key) =>
      queryClient.invalidateQueries({ queryKey: [key] })
    );
  };

  const updateLeadMutation = useMutation({
    mutationFn: async (data: any) => (await backendApi.patch(`/leads/${id}`, data)).data,
    onSuccess: () => {
      message.success('Lead updated successfully');
      refreshLead();
      setEditDrawerOpen(false);
      setStatusModalOpen(false);
      setFollowUpModalOpen(false);
    },
    onError: (err: any) => {
      message.error(errorText(err, 'Failed to update lead'));
    },
  });

  const { share, shareModal } = useShareProposal(lead);
  const proposalMutation = useMutation({
    mutationFn: async ({ proposal, action }: { proposal: any; action: 'share' | 'accept' }) => {
      if (action === 'accept') await backendApi.post(`/proposals/${proposal.id}/accept`);
      else await share(proposal.id, { markSent: proposal.status !== 'ACCEPTED' });
    },
    onSuccess: (_, { action }) => {
      if (action === 'accept') message.success('Proposal accepted. You can now close the deal.');
      refreshLead();
    },
    onError: (err: any) => message.error(errorText(err, 'That did not work. Please try again.')),
  });

  useEffect(() => {
    if (!lead || searchParams.get('closeDeal') !== '1') return;
    if (!lead.customer && lead.proposals.length) setDealModalOpen(true);
    setSearchParams({}, { replace: true });
  }, [lead?.id, searchParams]);

  const canClose = !!lead && lead.status !== 'LOST' && lead.proposals.some((p: any) => ['DRAFT', 'SENT', 'ACCEPTED'].includes(p.status));

  usePageHeader(
    {
      breadcrumbs: ['Sales', 'Leads', lead?.name || 'Lead'],
      title: lead?.name || 'Lead Record',
      entityId: lead?.leadCode,
      primaryAction: lead ? (
        lead.customer ? (
          <Button
            variant="primary"
            size="compact"
            iconRight={<ArrowUpRight size={13} />}
            onClick={() => navigate(`/customer/${lead.customer.id}`)}
          >
            Open Customer
          </Button>
        ) : (
          <Button
            variant="primary"
            size="compact"
            icon={<Trophy size={13} strokeWidth={1.75} />}
            disabled={!canClose}
            tooltip={canClose ? undefined : lead.status === 'LOST' ? 'This lead is marked as lost' : 'Create a proposal first'}
            onClick={() => setDealModalOpen(true)}
          >
            Close Deal
          </Button>
        )
      ) : undefined,
    },
    [lead?.name, lead?.leadCode, lead?.customer?.id, canClose]
  );

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-32 rounded-[12px] skeleton-shimmer" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-[12px] skeleton-shimmer" />
          ))}
        </div>
        <div className="h-64 rounded-[12px] skeleton-shimmer" />
      </div>
    );
  }

  if (!lead) {
    const missing = !error || (error as any).response?.status === 404;
    return (
      <div className="max-w-xl mx-auto py-8">
        <Card>
          <EmptyState
            icon={missing ? <UserX size={22} strokeWidth={1.5} /> : <AlertCircle size={22} strokeWidth={1.5} />}
            title={missing ? 'Lead not found' : 'Could not load lead'}
            description={
              missing
                ? 'This lead does not exist or is no longer assigned to you.'
                : 'Please check your connection and try again.'
            }
          />
          <div className="flex justify-center gap-2 pb-4">
            <Button variant="secondary" icon={<ArrowLeft size={14} />} onClick={() => navigate('/salesperson/leads')}>
              Back to Leads
            </Button>
            {!missing && (
              <Button variant="primary" onClick={() => refetch()}>
                Try Again
              </Button>
            )}
          </div>
        </Card>
      </div>
    );
  }

  const handleEditLead = () => {
    form.setFieldsValue({
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      address: lead.address,
      city: lead.city,
      pincode: lead.pincode,
      mapLink: lead.mapLink || '',
      lat: lead.lat || '',
      lng: lead.lng || '',
      notes: lead.notes || '',
      assignedSalesperson: lead.assignedSalesperson,
    });
    setEditDrawerOpen(true);
  };

  const handleSaveEdit = async () => {
    try {
      const values = await form.validateFields();
      if (values.notes === (lead.notes || '')) delete values.notes;
      updateLeadMutation.mutate(values);
    } catch {
      // form displays inline errors
    }
  };

  const handleChangeStatus = () => {
    if (lead.customer) return;
    statusForm.setFieldsValue({ status: undefined, lostReason: lead.lostReason });
    setStatusModalOpen(true);
  };

  const handleSaveStatus = async () => {
    try {
      const values = await statusForm.validateFields();
      updateLeadMutation.mutate(values);
    } catch {
      // inline validation
    }
  };

  const handleScheduleFollowUp = () => {
    followUpForm.setFieldsValue({
      followUpDate: lead.followUpDate ? dayjs(lead.followUpDate) : null,
    });
    setFollowUpModalOpen(true);
  };

  const handleSaveFollowUp = async () => {
    try {
      const values = await followUpForm.validateFields();
      updateLeadMutation.mutate({
        followUpDate: values.followUpDate.format('YYYY-MM-DD'),
      });
    } catch {
      // inline validation
    }
  };

  const stageIndex = PIPELINE_STAGES.findIndex((s) => s.key === lead.status);
  const latestProposal = lead.proposals?.[0];
  const fullAddress = [lead.address, lead.city, lead.pincode].filter(Boolean).join(', ');

  return (
    <div className="space-y-5 pb-10">
      {/* Top Hero Card */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-full bg-[#EAF3FF] text-[#0071E3] font-semibold text-[18px] flex items-center justify-center shrink-0">
              {getInitials(lead.name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                  {lead.name}
                </h1>
                <button
                  type="button"
                  onClick={handleChangeStatus}
                  disabled={!!lead.customer}
                  className={`bg-transparent border-0 p-0 ${lead.customer ? 'cursor-default' : 'cursor-pointer'}`}
                  title={lead.customer ? undefined : 'Click to update status'}
                >
                  <StatusBadge status={lead.status} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[13px] text-[#6E6E73]">
                <span className="font-mono tabular-nums">{lead.leadCode}</span>
                {lead.phone && (
                  <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] font-medium hover:text-[#0071E3] tabular-nums">
                    <Phone size={13} strokeWidth={1.5} className="text-[#86868B]" />
                    {lead.phone}
                  </a>
                )}
                {lead.email && (
                  <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 text-[#6E6E73] hover:text-[#0071E3]">
                    <Mail size={13} strokeWidth={1.5} />
                    {lead.email}
                  </a>
                )}
              </div>

              {fullAddress && (
                <div className="flex items-center gap-1.5 mt-2 text-[13px] text-[#6E6E73]">
                  <MapPin size={13} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
                  <span>{fullAddress}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="secondary" size="compact" icon={<ArrowLeft size={14} />} onClick={() => navigate('/salesperson/leads')}>
              Leads
            </Button>
            <Button variant="secondary" size="compact" icon={<Edit3 size={14} />} onClick={handleEditLead}>
              Edit
            </Button>
            <Button variant="secondary" size="compact" icon={<Box size={14} />} onClick={() => navigate(`/studio?leadId=${lead.id}`)}>
              3D Design
            </Button>
            {!lead.customer && (
              <Button
                variant="secondary"
                size="compact"
                icon={<Sun size={14} />}
                onClick={() => navigate(`/salesperson/solar-designer?leadId=${lead.id}`)}
              >
                Create Proposal
              </Button>
            )}
          </div>
        </div>
      </Card>

      {lead.customer && (
        <div className="bg-[#E8F8EE] border border-[#22C55E]/25 rounded-[12px] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[13.5px] text-[#157F3D] font-medium">
            <CheckCircle2 size={17} strokeWidth={1.75} className="shrink-0" />
            <span>
              Deal closed — converted to customer <span className="font-mono font-semibold">{lead.customer.customerCode}</span>.
            </span>
          </div>
          <Button
            variant="primary"
            size="compact"
            iconRight={<ArrowUpRight size={13} />}
            onClick={() => navigate(`/customer/${lead.customer.id}`)}
          >
            Open Customer
          </Button>
        </div>
      )}

      {/* Sales Pipeline Strip */}
      <Card
        title="Sales Pipeline Stage"
        subtitle={
          lead.status === 'LOST'
            ? `Marked as lost${lead.lostReason ? `: ${lead.lostReason}` : ''}`
            : 'Click status badge above to move stages, or Close Deal once a proposal is ready'
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {PIPELINE_STAGES.map((st, idx) => {
            const done = lead.status === 'WON' ? idx <= 5 : stageIndex > idx;
            const current = lead.status !== 'LOST' && stageIndex === idx;
            return (
              <div
                key={st.key}
                className={[
                  'flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] border text-[12.5px] font-medium',
                  done
                    ? 'bg-[#E8F8EE] border-[#22C55E]/20 text-[#157F3D]'
                    : current
                      ? 'bg-[#EAF3FF] border-[#0071E3]/30 text-[#0062C4]'
                      : 'bg-[#F9FAFB] dark:bg-white/5 border-[rgba(0,0,0,0.07)] text-[#86868B]',
                ].join(' ')}
              >
                <span
                  className={[
                    'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold tabular-nums shrink-0',
                    done
                      ? 'bg-[#22C55E] text-white'
                      : current
                        ? 'bg-[#0071E3] text-white'
                        : 'bg-[#E5E5EA] dark:bg-white/10 text-[#6E6E73]',
                  ].join(' ')}
                >
                  {done ? <Check size={11} strokeWidth={2.5} /> : idx + 1}
                </span>
                <span className="truncate">{st.label}</span>
              </div>
            );
          })}
        </div>
      </Card>

      {/* KPI Strip */}
      <KpiStrip cols={4}>
        <KpiCard
          label="Solar Proposals"
          value={lead.proposals?.length || 0}
          hint={latestProposal ? `Latest: v${latestProposal.versionNumber} (${latestProposal.systemSizeKw} kW)` : 'None created'}
          icon={<Sun size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Latest Quote"
          value={latestProposal ? rupees(latestProposal.netCost) : '—'}
          hint={latestProposal ? `Gross ${rupees(latestProposal.totalCost)}` : 'Awaiting proposal'}
          icon={<IndianRupee size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Sales Visits"
          value={lead.visits?.length || 0}
          hint={lead.visitDate ? `Next: ${dayjs(lead.visitDate).format('D MMM')}` : 'None scheduled'}
          icon={<Calendar size={16} strokeWidth={1.5} />}
        />
        <KpiCard
          label="Follow-up Date"
          value={lead.followUpDate ? dayjs(lead.followUpDate).format('D MMM YYYY') : 'Unscheduled'}
          trend={lead.followUpDate ? 'Scheduled' : 'Set reminder'}
          trendVariant={lead.followUpDate ? 'info' : 'neutral'}
          icon={<Clock size={16} strokeWidth={1.5} />}
          onClick={!lead.customer ? handleScheduleFollowUp : undefined}
        />
      </KpiStrip>

      {/* Quick Actions */}
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="compact" icon={<Phone size={13} />} href={`tel:${lead.phone}`}>
            Call
          </Button>
          <Button variant="secondary" size="compact" icon={<Mail size={13} />} disabled={!lead.email} href={lead.email ? `mailto:${lead.email}` : undefined}>
            Email
          </Button>
          {!lead.customer && (
            <>
              <Button variant="secondary" size="compact" icon={<Clock size={13} />} onClick={handleScheduleFollowUp}>
                Schedule Follow-up
              </Button>
              <Button variant="secondary" size="compact" icon={<Calendar size={13} />} onClick={() => setVisitModalOpen(true)}>
                Schedule Sales Visit
              </Button>
              <Button variant="secondary" size="compact" onClick={handleChangeStatus}>
                Update Status
              </Button>
            </>
          )}
          {((lead.lat && lead.lng) || lead.mapLink) && (
            <Button
              variant="secondary"
              size="compact"
              icon={<MapPin size={13} />}
              href={lead.mapLink || `https://maps.google.com/?q=${lead.lat},${lead.lng}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open in Maps
            </Button>
          )}
        </div>
      </Card>

      {/* Main 2-Column Enterprise Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="xl:col-span-2 space-y-5 min-w-0">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <Card title="Contact Information">
              <div className="space-y-3 text-[13px]">
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Phone</span>
                  <span className="font-medium tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">{lead.phone}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Email</span>
                  <span className="text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{lead.email || '—'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73] shrink-0">Address</span>
                  <span className="text-right text-[#1D1D1F] dark:text-[#F5F5F7]">{fullAddress || '—'}</span>
                </div>
                {lead.lat && lead.lng && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[#6E6E73]">Coordinates</span>
                    <span className="font-mono text-[12px] tabular-nums inline-flex items-center gap-1">
                      <Compass size={12} className="text-[#86868B]" /> {lead.lat}, {lead.lng}
                    </span>
                  </div>
                )}
              </div>
            </Card>

            <Card title="Lead Ownership & Details">
              <div className="space-y-3 text-[13px]">
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Salesperson</span>
                  <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {lead.salesperson?.name || '—'}
                    {lead.canReassign && (
                      <button type="button" onClick={handleEditLead} className="ml-2 bg-transparent border-0 p-0 text-[12px] text-[#0071E3] hover:underline cursor-pointer">
                        Change
                      </button>
                    )}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Operational Zone</span>
                  <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">{lead.zone?.name || '—'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Follow-up Date</span>
                  <span className="tabular-nums">{lead.followUpDate ? dayjs(lead.followUpDate).format('D MMM YYYY') : '—'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[#6E6E73]">Sales Visit</span>
                  <span className="tabular-nums">{lead.visitDate ? dayjs(lead.visitDate).format('D MMM YYYY, hh:mm A') : '—'}</span>
                </div>
              </div>
            </Card>
          </div>

          <Card
            title="Solar Proposals"
            extra={
              !lead.customer ? (
                <Button variant="secondary" size="compact" icon={<Sun size={13} />} onClick={() => navigate(`/salesperson/solar-designer?leadId=${lead.id}`)}>
                  New Proposal
                </Button>
              ) : undefined
            }
          >
            {lead.proposals && lead.proposals.length > 0 ? (
              <div className="divide-y divide-[rgba(0,0,0,0.07)]">
                {lead.proposals.map((p: any) => (
                  <div key={p.id} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                          v{p.versionNumber}: {p.systemSizeKw} kW Solar System
                        </span>
                        <StatusBadge status={p.status} />
                      </div>
                      <div className="text-[12.5px] text-[#6E6E73] mt-0.5 tabular-nums">
                        Total {rupees(p.totalCost)} · Net customer cost {rupees(p.netCost)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!lead.customer && ['DRAFT', 'SENT', 'ACCEPTED'].includes(p.status) && (
                        <Button
                          variant="secondary"
                          size="compact"
                          icon={<Share2 size={13} />}
                          loading={proposalMutation.isPending && proposalMutation.variables?.proposal.id === p.id && proposalMutation.variables?.action === 'share'}
                          onClick={() => proposalMutation.mutate({ proposal: p, action: 'share' })}
                        >
                          {p.status === 'DRAFT' ? 'Send' : 'Share'}
                        </Button>
                      )}
                      {!lead.customer && ['DRAFT', 'SENT', 'REJECTED'].includes(p.status) && (
                        <Popconfirm
                          title={`Did the customer accept v${p.versionNumber} (${rupees(p.netCost)})?`}
                          description="The other proposals for this lead are then marked as rejected, and this one can no longer be changed."
                          okText="Yes, accepted"
                          onConfirm={() => proposalMutation.mutate({ proposal: p, action: 'accept' })}
                        >
                          <Button
                            variant="primary"
                            size="compact"
                            icon={<CheckCircle2 size={13} />}
                            loading={proposalMutation.isPending && proposalMutation.variables?.proposal.id === p.id && proposalMutation.variables?.action === 'accept'}
                          >
                            Accept
                          </Button>
                        </Popconfirm>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Sun size={18} strokeWidth={1.5} />}
                title="No proposals yet"
                description="Design a solar proposal to quote pricing and close this deal."
                actionLabel={!lead.customer ? 'Create Proposal' : undefined}
                onAction={!lead.customer ? () => navigate(`/salesperson/solar-designer?leadId=${lead.id}`) : undefined}
                className="py-6"
              />
            )}
          </Card>

          <Card title="Sales Visits">
            {lead.visits && lead.visits.length > 0 ? (
              <div className="divide-y divide-[rgba(0,0,0,0.07)]">
                {lead.visits.map((v: any) => (
                  <div
                    key={v.id}
                    onClick={() => navigate(`/salesperson/visits/${v.id}`)}
                    className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:opacity-80 transition-opacity"
                  >
                    <div className="min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                        {dayjs(v.scheduledAt).format('ddd, D MMM YYYY · hh:mm A')}
                      </div>
                      <div className="text-[12.5px] text-[#6E6E73] truncate">{v.address || 'Site visit'}</div>
                    </div>
                    <StatusBadge status={v.status} label={v.status.replace(/_/g, ' ')} />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No visits scheduled" description="Schedule a field visit to inspect roof orientation and shading." className="py-6" />
            )}
          </Card>
        </div>

        {/* Right 1/3 Column */}
        <div className="space-y-5 min-w-0">
          <Card
            title="Notes"
            extra={
              <Button variant="ghost" size="compact" icon={<Edit3 size={13} />} onClick={handleEditLead}>
                Edit
              </Button>
            }
          >
            {lead.notes ? (
              <p className="text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] leading-relaxed m-0 whitespace-pre-wrap break-words">
                {lead.notes}
              </p>
            ) : (
              <div className="text-[13px] text-[#86868B]">No notes recorded for this lead yet.</div>
            )}
          </Card>

          <Card title="Activity Timeline">
            {lead.timelineEvents && lead.timelineEvents.length > 0 ? (
              <div className="max-h-[420px] overflow-y-auto pr-1 space-y-4">
                {lead.timelineEvents.map((event: any) => (
                  <div key={event.id} className="flex items-start gap-3">
                    <div className="w-7 h-7 rounded-full bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center shrink-0 mt-0.5">
                      {EVENT_ICON[event.eventType] || <Clock size={12} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {event.eventType.replace(/_/g, ' ')}
                      </div>
                      {event.description && (
                        <div className="text-[12.5px] text-[#6E6E73] mt-0.5 break-words">{event.description}</div>
                      )}
                      {event.createdAt && (
                        <div className="text-[11px] text-[#86868B] mt-1 tabular-nums">
                          {new Date(event.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="No activity yet" description="Calls, status updates, and visits appear here." className="py-6" />
            )}
          </Card>
        </div>
      </div>

      {/* Edit SlideOverDrawer */}
      <SlideOverDrawer
        open={editDrawerOpen}
        onClose={() => setEditDrawerOpen(false)}
        width={500}
        title="Edit Lead"
        subtitle={<span className="font-mono tabular-nums">{lead.leadCode}</span>}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditDrawerOpen(false)} disabled={updateLeadMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={updateLeadMutation.isPending} onClick={handleSaveEdit}>
              Save Changes
            </Button>
          </div>
        }
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false}>
          <Form.Item label="Name" name="name" rules={[{ required: true, message: 'Please enter name' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Phone" name="phone" rules={[{ required: true, message: 'Please enter phone' }]}>
            <Input className="tabular-nums" />
          </Form.Item>
          <Form.Item label="Email" name="email" rules={[{ type: 'email', message: 'Please enter valid email' }]}>
            <Input />
          </Form.Item>
          <Form.Item label="Address" name="address">
            <TextArea rows={2} />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Form.Item label="City" name="city">
              <Input />
            </Form.Item>
            <Form.Item label="Pincode" name="pincode">
              <Input className="tabular-nums" />
            </Form.Item>
          </div>
          {lead.canReassign && (
            <Form.Item
              label="Salesperson"
              name="assignedSalesperson"
              extra="The visits still to come move to the new salesperson too."
              rules={[{ required: true, message: 'Choose a salesperson' }]}
            >
              <Select
                showSearch
                optionFilterProp="label"
                options={[
                  // The present owner stays in the list even when they are not active any more
                  { value: lead.assignedSalesperson, label: lead.salesperson?.name || 'Current salesperson' },
                  ...(salespeople || [])
                    .filter((u) => u.id !== lead.assignedSalesperson && (u.dealerId || null) === (lead.dealerId || null))
                    .map((u) => ({ value: u.id, label: u.name })),
                ]}
              />
            </Form.Item>
          )}
          <Form.Item label="Google Maps Link" name="mapLink">
            <Input prefix={<Link2 size={14} className="text-[#86868B]" />} placeholder="https://maps.google.com/..." />
          </Form.Item>
          <div className="grid grid-cols-2 gap-3">
            <Form.Item label="Latitude" name="lat">
              <Input type="number" step="any" placeholder="28.6139" className="tabular-nums" />
            </Form.Item>
            <Form.Item label="Longitude" name="lng">
              <Input type="number" step="any" placeholder="77.2090" className="tabular-nums" />
            </Form.Item>
          </div>
          <Form.Item label="Notes" name="notes">
            <TextArea rows={4} placeholder="Add any notes about this lead..." />
          </Form.Item>
        </Form>
      </SlideOverDrawer>

      {/* Status Change Modal */}
      <Modal
        title="Change Lead Status"
        open={statusModalOpen}
        onCancel={() => setStatusModalOpen(false)}
        footer={null}
        width={440}
      >
        <Form form={statusForm} layout="vertical" requiredMark={false}>
          <Form.Item label="Move to" name="status" rules={[{ required: true, message: 'Choose the new status' }]}>
            <Select
              placeholder={`Now: ${stageLabel(lead.status)}`}
              options={(lead.nextStatuses || []).map((s: string) => ({ value: s, label: stageLabel(s) }))}
            />
          </Form.Item>
          {newStatus === 'LOST' && (
            <Form.Item label="Reason" name="lostReason" rules={[{ required: true, whitespace: true, message: 'Please give the reason' }]}>
              <Input placeholder="e.g. Chose a competitor, too expensive" />
            </Form.Item>
          )}
          <div className="text-[12px] text-[#6E6E73] mb-4">Scheduling a visit, sending a proposal and closing the deal change the status by themselves.</div>
          <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setStatusModalOpen(false)} disabled={updateLeadMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={updateLeadMutation.isPending} onClick={handleSaveStatus}>
              Update Status
            </Button>
          </div>
        </Form>
      </Modal>

      {/* Follow-up Modal */}
      <Modal
        title="Schedule Follow-up"
        open={followUpModalOpen}
        onCancel={() => setFollowUpModalOpen(false)}
        footer={null}
        width={400}
      >
        <Form form={followUpForm} layout="vertical" requiredMark={false}>
          <Form.Item label="Follow-up Date" name="followUpDate" rules={[{ required: true, message: 'Please select date' }]}>
            <DatePicker className="w-full" disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
          <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setFollowUpModalOpen(false)} disabled={updateLeadMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={updateLeadMutation.isPending} onClick={handleSaveFollowUp}>
              Save Date
            </Button>
          </div>
        </Form>
      </Modal>

      <ScheduleVisitModal visible={visitModalOpen} lead={lead} onClose={() => setVisitModalOpen(false)} />

      <DealClosingModal
        open={dealModalOpen}
        leadId={lead.id}
        leadName={lead.name}
        onClose={() => setDealModalOpen(false)}
        onSuccess={refreshLead}
      />

      {shareModal}
    </div>
  );
}
