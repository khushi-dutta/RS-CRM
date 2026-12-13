import React, { useState, useMemo } from 'react';
import { Select, Spin } from 'antd';
import { Phone, Mail, UserPlus, Clock, Ban, MessageSquare, CheckCircle2, Users } from 'lucide-react';
import { useRawLead, useRawLeads } from '../../api/queries';
import { CallLogModal } from '../../components/CallLogModal';
import dayjs from 'dayjs';
import { KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const CallHistory: React.FC<{ rawLeadId: string }> = ({ rawLeadId }) => {
  const { data, isLoading, isError } = useRawLead(rawLeadId);
  if (isLoading) return <div className="py-6 flex justify-center"><Spin size="small" /></div>;
  if (isError) return <span className="text-[13px] text-[#B91C1C]">The call history could not be loaded.</span>;
  if (!data?.callLogs?.length) return <span className="text-[13px] text-[#6E6E73]">No calls logged yet.</span>;

  return (
    <div className="space-y-2.5">
      {data.callLogs.map((log: any) => (
        <div
          key={log.id}
          className="flex items-start gap-2.5 text-[13px] bg-[#F9FAFB] dark:bg-white/5 border border-[rgba(0,0,0,0.07)] dark:border-white/10 py-2.5 px-3 rounded-[8px]"
        >
          <Phone size={14} strokeWidth={1.5} className="text-[#157F3D] mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                {log.disposition.replace(/_/g, ' ')}
              </span>
              <span className="text-[11.5px] text-[#86868B] tabular-nums shrink-0">
                {dayjs(log.createdAt).format('DD MMM YYYY, hh:mm A')}
              </span>
            </div>
            {(log.caller?.name || log.notes) && (
              <p className="text-[12.5px] text-[#6E6E73] mt-0.5 mb-0">
                {log.caller?.name ? `By ${log.caller.name}` : ''}
                {log.caller?.name && log.notes ? ' — ' : ''}
                {log.notes || ''}
              </p>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};

const RawLeads: React.FC = () => {
  const [activeLead, setActiveLead] = useState<any>(null);
  const [initialDisposition, setInitialDisposition] = useState<string>();
  const [drawerLead, setDrawerLead] = useState<any>(null);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const openCallLog = (record: any, disposition?: string) => {
    setInitialDisposition(disposition);
    setActiveLead(record);
  };

  usePageHeader({
    breadcrumbs: ['Calling', 'Raw Leads'],
    title: 'Raw Leads',
  });

  const queryParams = useMemo(() => {
    const params: any = { page, limit: pageSize };
    if (statusFilter !== 'ALL') params.status = statusFilter;
    return params;
  }, [page, pageSize, statusFilter]);

  const { data, isLoading } = useRawLeads(queryParams);
  const leads = data?.rawLeads || [];
  const total = data?.total || 0;

  const filteredLeads = useMemo(() => {
    if (!searchText) return leads;
    const search = searchText.toLowerCase();
    return leads.filter(
      (lead: any) =>
        lead.name?.toLowerCase().includes(search) ||
        lead.phone?.toLowerCase().includes(search) ||
        lead.email?.toLowerCase().includes(search)
    );
  }, [leads, searchText]);

  const statNew = leads.filter((l: any) => l.status === 'NEW').length;
  const statContacted = leads.filter((l: any) => l.status === 'CALLED' || l.status === 'FOLLOW_UP').length;
  const statConverted = leads.filter((l: any) => l.status === 'CONVERTED').length;

  const columns = [
    {
      title: 'Lead Name',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</span>,
    },
    {
      title: 'Contact',
      key: 'contact',
      render: (_: any, record: any) => (
        <div className="flex flex-col gap-0.5 text-[12.5px]">
          <span className="inline-flex items-center gap-1.5 text-[#0071E3] font-medium tabular-nums">
            <Phone size={12} strokeWidth={1.5} />
            {record.phone}
          </span>
          {record.email && (
            <span className="inline-flex items-center gap-1.5 text-[#6E6E73]">
              <Mail size={12} strokeWidth={1.5} />
              {record.email}
            </span>
          )}
        </div>
      ),
    },
    {
      title: 'Source',
      dataIndex: 'source',
      key: 'source',
      render: (text: string) => <StatusBadge status="NEUTRAL" dot={false} label={text?.replace(/_/g, ' ') || 'Manual'} />,
    },
    {
      title: 'Status',
      key: 'status',
      dataIndex: 'status',
      render: (status: string) => <StatusBadge status={status || 'UNKNOWN'} />,
    },
    {
      title: 'Date',
      key: 'followUpAt',
      dataIndex: 'followUpAt',
      render: (date: string, record: any) => (
        <span className="text-[#6E6E73] tabular-nums">
          {date ? dayjs(date).format('DD MMM YYYY') : record.createdAt ? dayjs(record.createdAt).format('DD MMM YYYY') : '—'}
        </span>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, record: any) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="compact"
            icon={<Phone size={13} strokeWidth={1.5} />}
            onClick={() => openCallLog(record)}
          >
            Log Call
          </Button>
          <Button
            variant="secondary"
            size="compact"
            disabled={record.status === 'CONVERTED'}
            icon={<UserPlus size={13} strokeWidth={1.5} />}
            onClick={() => openCallLog(record, 'CONVERT')}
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
          Raw Leads Queue
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Qualify inbound contacts, record call dispositions, and convert to sales leads
        </p>
      </div>

      <KpiStrip cols={4}>
        <KpiCard label="Total Leads" value={total.toLocaleString('en-IN')} icon={<Users size={16} strokeWidth={1.5} />} />
        <KpiCard label="New (Page)" value={statNew} trendVariant="info" trend="Uncontacted" icon={<MessageSquare size={16} strokeWidth={1.5} />} />
        <KpiCard label="Contacted (Page)" value={statContacted} trendVariant="warning" trend="In follow-up" icon={<Clock size={16} strokeWidth={1.5} />} />
        <KpiCard label="Converted (Page)" value={statConverted} trendVariant="success" trend="Passed to sales" icon={<CheckCircle2 size={16} strokeWidth={1.5} />} />
      </KpiStrip>

      <DataTable
        columns={columns}
        dataSource={filteredLeads}
        rowKey="id"
        loading={isLoading}
        onRowClick={(record) => setDrawerLead(record)}
        emptyTitle="No raw leads match your filters"
        emptyDescription="Clear filters or upload a new campaign spreadsheet."
        pagination={{
          current: page,
          pageSize,
          total,
          showSizeChanger: true,
          onChange: (newPage, newPageSize) => {
            setPage(newPage);
            setPageSize(newPageSize);
          },
          pageSizeOptions: ['10', '20', '50', '100'],
        }}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search name, phone, or email...',
          activeTab: statusFilter,
          onTabChange: (key) => {
            setStatusFilter(key);
            setPage(1);
          },
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'NEW', label: 'New' },
            { key: 'FOLLOW_UP', label: 'Follow-up' },
            { key: 'INTERESTED', label: 'Interested' },
            { key: 'CONVERTED', label: 'Converted' },
          ],
          filters: (
            <Select
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setPage(1);
              }}
              style={{ minWidth: 150 }}
              options={[
                { label: 'All Statuses', value: 'ALL' },
                { label: 'New', value: 'NEW' },
                { label: 'Called', value: 'CALLED' },
                { label: 'Follow Up', value: 'FOLLOW_UP' },
                { label: 'Interested', value: 'INTERESTED' },
                { label: 'Converted', value: 'CONVERTED' },
              ]}
            />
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
              <span className="tabular-nums">{drawerLead.phone}</span>
              <StatusBadge status={drawerLead.status || 'NEW'} />
            </>
          ) : null
        }
        headerExtra={
          drawerLead ? (
            <Button variant="primary" size="compact" icon={<Phone size={13} />} onClick={() => openCallLog(drawerLead)}>
              Log Call
            </Button>
          ) : null
        }
        tabs={
          drawerLead
            ? [
                {
                  key: 'overview',
                  label: 'Overview',
                  content: (
                    <div className="space-y-4">
                      <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
                        <div className="flex justify-between"><span className="text-[#6E6E73]">Phone</span><span className="tabular-nums font-medium">{drawerLead.phone}</span></div>
                        <div className="flex justify-between"><span className="text-[#6E6E73]">Email</span><span>{drawerLead.email || '—'}</span></div>
                        <div className="flex justify-between"><span className="text-[#6E6E73]">Source</span><span>{drawerLead.source?.replace(/_/g, ' ') || 'Manual'}</span></div>
                      </div>

                      {drawerLead.status !== 'CONVERTED' && (
                        <div className="grid grid-cols-2 gap-2">
                          <Button variant="secondary" icon={<Clock size={14} />} onClick={() => openCallLog(drawerLead, 'FOLLOW_UP')}>
                            Follow-up
                          </Button>
                          <Button variant="secondary" icon={<Ban size={14} />} onClick={() => openCallLog(drawerLead, 'CALL_NOT_RECEIVED')}>
                            No Response
                          </Button>
                          <Button variant="primary" icon={<UserPlus size={14} />} onClick={() => openCallLog(drawerLead, 'CONVERT')}>
                            Convert to Lead
                          </Button>
                          <Button variant="destructive" onClick={() => openCallLog(drawerLead, 'NOT_INTERESTED')}>
                            Not Interested
                          </Button>
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'history',
                  label: 'Call History',
                  content: <CallHistory rawLeadId={drawerLead.id} />,
                },
              ]
            : undefined
        }
      />

      {activeLead && (
        <CallLogModal
          visible={Boolean(activeLead)}
          onClose={() => setActiveLead(null)}
          rawLead={activeLead}
          initialDisposition={initialDisposition}
        />
      )}
    </div>
  );
};

export default RawLeads;
