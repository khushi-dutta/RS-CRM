import { useEffect, useState } from 'react';
import { DatePicker, Select, message } from 'antd';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api as backendApi } from '../../lib/api';
import { Phone, MapPin, Plus, Upload, Download, Mail, XCircle, Eye, ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { ColumnsType } from 'antd/es/table';
import { AddLeadModal } from '../../components/AddLeadModal';
import { UploadLeadsModal } from '../../components/UploadLeadsModal';
import { LogInteractionModal, InteractionOutcome } from '../../components/LogInteractionModal';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { useSalespeople, useZones } from '../../api/queries';
import { useAuthStore } from '../../store/authStore';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { RangePicker } = DatePicker;

const STATUS_LABELS: Record<string, string> = {
  NEW: 'New',
  FOLLOW_UP: 'Follow Up',
  VISIT_SCHEDULED: 'Visit Scheduled',
  PROPOSAL_SENT: 'Proposal Sent',
  NEGOTIATION: 'Negotiation',
  WON: 'Won',
  LOST: 'Lost',
};

interface Lead {
  id: string;
  leadCode: string;
  name: string;
  phone: string;
  email?: string;
  city?: string;
  address?: string;
  status: string;
  createdAt?: string;
}

export default function LeadsBoard() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [isAddModalVisible, setAddModalVisible] = useState(false);
  const [isUploadModalVisible, setUploadModalVisible] = useState(false);
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null);

  const [interactionLead, setInteractionLead] = useState<Lead | null>(null);
  const [interactionOutcome, setInteractionOutcome] = useState<InteractionOutcome>();
  const [salesVisitLead, setSalesVisitLead] = useState<Lead | null>(null);

  const [dateRange, setDateRange] = useState<any>(null);
  const [zoneId, setZoneId] = useState<string>();
  const [assignedSalesperson, setAssignedSalesperson] = useState<string>();
  const [status, setStatus] = useState<string>('ALL');

  const isSalesperson = useAuthStore((state) => state.user?.role) === 'SALESPERSON';
  const { data: zones } = useZones();
  const { data: salespeople } = useSalespeople(!isSalesperson);

  usePageHeader(
    {
      breadcrumbs: ['Sales', 'Leads Pipeline'],
      title: 'Leads Pipeline',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Plus size={14} strokeWidth={1.75} />}
          onClick={() => setAddModalVisible(true)}
        >
          New Lead
        </Button>
      ),
    },
    []
  );

  // Waits until typing stops, so that not every letter asks the server
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const filters: Record<string, string> = {};
  if (dateRange?.[0]) filters.dateFrom = dateRange[0].toISOString();
  if (dateRange?.[1]) filters.dateTo = dateRange[1].toISOString();
  if (zoneId) filters.zoneId = zoneId;
  if (assignedSalesperson) filters.assignedSalesperson = assignedSalesperson;
  if (status !== 'ALL') filters.status = status;
  if (search) filters.search = search;

  const filterKey = JSON.stringify(filters);
  useEffect(() => setPage(1), [filterKey]);

  const leadsQuery = useQuery({
    queryKey: ['sales-leads', filterKey, page, pageSize],
    queryFn: async () => {
      const res = await backendApi.get('/leads', { params: { ...filters, page, limit: pageSize } });
      return res.data.data as { leads: Lead[]; total: number };
    },
    placeholderData: keepPreviousData,
  });
  const { data, isFetching, isPlaceholderData } = leadsQuery;

  const leads = data?.leads || [];
  const total = data?.total || 0;

  // The last lead of the last page can move to another status, which leaves that page empty
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (data && !isPlaceholderData && page > lastPage) setPage(lastPage);
  }, [data, isPlaceholderData, page, lastPage]);

  const handleExport = async () => {
    try {
      const res = await backendApi.get('/leads/export/csv', { params: filters, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'leads.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      message.error(total ? 'Could not export the leads' : 'There are no leads to export');
    }
  };

  const logInteraction = (record: Lead, outcome?: InteractionOutcome) => {
    setInteractionOutcome(outcome);
    setInteractionLead(record);
  };

  const columns: ColumnsType<Lead> = [
    {
      title: 'Lead',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: Lead) => (
        <div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate('/salesperson/leads/' + record.id);
            }}
            className="bg-transparent border-0 p-0 font-medium text-[#0071E3] hover:underline cursor-pointer text-left"
          >
            {name}
          </button>
          <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{record.leadCode}</div>
        </div>
      ),
    },
    {
      title: 'Contact',
      key: 'contact',
      render: (_, record: Lead) => (
        <div className="flex flex-col gap-0.5 text-[12.5px]" onClick={(e) => e.stopPropagation()}>
          <a
            href={`tel:${record.phone}`}
            className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#0071E3] tabular-nums w-fit"
          >
            <Phone size={12} strokeWidth={1.5} className="text-[#86868B]" />
            {record.phone}
          </a>
          {record.email && (
            <a
              href={`mailto:${record.email}`}
              className="inline-flex items-center gap-1.5 text-[#6E6E73] hover:text-[#0071E3] w-fit"
            >
              <Mail size={12} strokeWidth={1.5} className="text-[#86868B]" />
              {record.email}
            </a>
          )}
        </div>
      ),
    },
    {
      title: 'Location',
      key: 'address',
      render: (_, record: Lead) => (
        <span className="text-[#6E6E73] line-clamp-1">{record.address || record.city || '—'}</span>
      ),
    },
    {
      title: 'Created',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (date?: string) => (
        <span className="tabular-nums text-[#6E6E73]">
          {date ? new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
        </span>
      ),
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (s: string) => <StatusBadge status={s} label={STATUS_LABELS[s] || s} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right',
      render: (_, record: Lead) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {record.status !== 'WON' && (
            <>
              <Button
                variant="ghost"
                size="icon"
                tooltip="Mark Lost"
                disabled={record.status === 'LOST'}
                onClick={() => logInteraction(record, 'LOST')}
                icon={<XCircle size={14} strokeWidth={1.5} className="text-[#B91C1C]" />}
              />
              <Button
                variant="ghost"
                size="icon"
                tooltip="Log Follow-up"
                onClick={() => logInteraction(record, 'FOLLOW_UP')}
                icon={<Phone size={14} strokeWidth={1.5} />}
              />
              <Button
                variant="ghost"
                size="icon"
                tooltip="Schedule Sales Visit"
                onClick={() => setSalesVisitLead(record)}
                icon={<MapPin size={14} strokeWidth={1.5} />}
              />
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            tooltip="Open Lead"
            onClick={() => navigate('/salesperson/leads/' + record.id)}
            icon={<Eye size={14} strokeWidth={1.5} />}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Customer Leads
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage your active sales pipeline, schedule site visits, and send proposals
        </p>
      </div>

      <LoadError queries={[leadsQuery]} message="The leads could not be loaded" />

      <DataTable
        columns={columns}
        dataSource={leads}
        rowKey="id"
        loading={isFetching && (!data || isPlaceholderData)}
        failed={leadsQuery.isLoadingError}
        onRowClick={(record) => setDrawerLead(record)}
        pagination={{
          current: page,
          pageSize,
          total,
          onChange: (nextPage, nextSize) => {
            setPage(nextSize === pageSize ? nextPage : 1);
            setPageSize(nextSize);
          },
        }}
        emptyTitle="No leads found"
        emptyDescription="Add a new lead or import an Excel sheet to get started."
        emptyActionLabel="New Lead"
        onEmptyAction={() => setAddModalVisible(true)}
        toolbar={{
          searchValue: searchTerm,
          onSearchChange: setSearchTerm,
          searchPlaceholder: 'Search name, phone, or code...',
          activeTab: status,
          onTabChange: setStatus,
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'NEW', label: 'New' },
            { key: 'FOLLOW_UP', label: 'Follow-up' },
            { key: 'VISIT_SCHEDULED', label: 'Visit Scheduled' },
            { key: 'PROPOSAL_SENT', label: 'Proposal' },
            { key: 'NEGOTIATION', label: 'Negotiation' },
            { key: 'WON', label: 'Won' },
            { key: 'LOST', label: 'Lost' },
          ],
          filters: (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <RangePicker className="w-full sm:w-auto" onChange={(dates) => setDateRange(dates)} />
              <Select
                allowClear
                placeholder="Zone"
                onChange={(val) => setZoneId(val)}
                className="w-full sm:w-auto min-w-[130px]"
                options={(zones || []).map((z) => ({ value: z.id, label: z.name }))}
              />
              {!isSalesperson && (
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Salesperson"
                  onChange={(val) => setAssignedSalesperson(val)}
                  className="w-full sm:w-auto min-w-[140px]"
                  options={(salespeople || []).map((u) => ({ value: u.id, label: u.name }))}
                />
              )}
            </div>
          ),
          rightExtra: (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="compact" icon={<Upload size={13} strokeWidth={1.5} />} onClick={() => setUploadModalVisible(true)}>
                Import
              </Button>
              <Button variant="secondary" size="compact" icon={<Download size={13} strokeWidth={1.5} />} onClick={handleExport}>
                Export
              </Button>
            </div>
          ),
        }}
      />

      <SlideOverDrawer
        open={!!drawerLead}
        onClose={() => setDrawerLead(null)}
        title={drawerLead?.name || ''}
        subtitle={
          drawerLead ? (
            <>
              <span className="font-mono tabular-nums">{drawerLead.leadCode}</span>
              <StatusBadge status={drawerLead.status} label={STATUS_LABELS[drawerLead.status] || drawerLead.status} />
            </>
          ) : null
        }
        headerExtra={
          drawerLead ? (
            <Button
              variant="primary"
              size="compact"
              iconRight={<ArrowUpRight size={13} />}
              onClick={() => navigate('/salesperson/leads/' + drawerLead.id)}
            >
              Full Lead View
            </Button>
          ) : null
        }
      >
        {drawerLead && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
              <div className="flex justify-between"><span className="text-[#6E6E73]">Phone</span><span className="tabular-nums font-medium">{drawerLead.phone}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Email</span><span>{drawerLead.email || '—'}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Location</span><span className="text-right max-w-[240px]">{drawerLead.address || drawerLead.city || '—'}</span></div>
            </div>
            {drawerLead.status !== 'WON' && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" icon={<Phone size={14} />} onClick={() => logInteraction(drawerLead, 'FOLLOW_UP')}>
                  Log Follow-up
                </Button>
                <Button variant="secondary" icon={<MapPin size={14} />} onClick={() => setSalesVisitLead(drawerLead)}>
                  Schedule Visit
                </Button>
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      <AddLeadModal
        visible={isAddModalVisible}
        onClose={() => setAddModalVisible(false)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['sales-leads'] })}
      />
      <UploadLeadsModal
        visible={isUploadModalVisible}
        onClose={() => setUploadModalVisible(false)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['sales-leads'] })}
      />
      <LogInteractionModal
        visible={!!interactionLead}
        lead={interactionLead}
        defaultOutcome={interactionOutcome}
        onClose={() => setInteractionLead(null)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['sales-leads'] })}
      />
      <ScheduleVisitModal
        visible={!!salesVisitLead}
        lead={salesVisitLead}
        onClose={() => setSalesVisitLead(null)}
        onSuccess={() => queryClient.invalidateQueries({ queryKey: ['sales-leads'] })}
      />
    </div>
  );
}
