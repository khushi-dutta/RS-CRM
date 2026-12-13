import React, { useMemo, useState } from 'react';
import { Alert } from 'antd';
import { ArrowRight, ArrowUpRight, CheckCircle2, Clock, MapPin, Phone } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import CustomerLink from '../../components/CustomerLink';
import { api } from '../../lib/api';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const STAGES: Record<string, string> = {
  DOCUMENTS: 'Waiting for Documents',
  SURVEY: 'Ready for Survey',
  MATERIAL: 'Waiting for Parts',
  INSTALLATION: 'Parts Dispatched',
  PAYMENT: 'Installed · Payment Due',
  COMPLETED: 'Completed',
};

const STAGE_BUCKETS: Record<string, string[]> = {
  SURVEY: ['SURVEY', 'DOCUMENTS'],
  INSTALL: ['INSTALLATION', 'MATERIAL'],
  DONE: ['PAYMENT', 'COMPLETED'],
};

const MyCustomers: React.FC = () => {
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [drawerCustomer, setDrawerCustomer] = useState<any>(null);
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Installation', 'Assigned Sites'],
    title: 'Assigned Sites',
  });

  const { data: customers = [], isLoading, isError } = useQuery<any[]>({
    queryKey: ['installation-my-customers'],
    queryFn: async () => (await api.get('/installation/my-customers')).data.data || [],
    refetchInterval: 30000,
  });

  const visibleCustomers = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return customers.filter((c) => {
      const matchTab = activeTab === 'ALL' || (STAGE_BUCKETS[activeTab] || []).includes(c.stage);
      const matchQ =
        !q ||
        [c.name, c.customerCode, c.address, c.city, c.phone]
          .filter(Boolean)
          .some((v: string) => v.toLowerCase().includes(q));
      return matchTab && matchQ;
    });
  }, [customers, activeTab, searchText]);

  const countInBucket = (bucket: string) =>
    customers.filter((c) => (STAGE_BUCKETS[bucket] || []).includes(c.stage)).length;

  const renderStageAction = (customer: any) => {
    if (customer.stage === 'SURVEY') {
      return (
        <Button
          variant="primary"
          size="compact"
          iconRight={<ArrowRight size={13} strokeWidth={1.75} />}
          onClick={() => navigate(`/installation/survey/${customer.id}`)}
        >
          Start Survey
        </Button>
      );
    }
    if (customer.stage === 'MATERIAL') {
      return (
        <Button variant="secondary" size="compact" onClick={() => navigate(`/installation/survey/${customer.id}`)}>
          Edit Survey
        </Button>
      );
    }
    if (customer.stage === 'INSTALLATION') {
      return (
        <Button
          variant="primary"
          size="compact"
          icon={<CheckCircle2 size={13} strokeWidth={1.75} />}
          onClick={() => navigate(`/installation/complete/${customer.id}`)}
        >
          Complete Install
        </Button>
      );
    }
    return null;
  };

  const columns: ColumnsType<any> = [
    {
      title: 'Customer',
      key: 'customer',
      render: (_, c) => (
        <CustomerLink name={c.name} customerId={c.id} customerCode={c.customerCode} />
      ),
    },
    {
      title: 'Site Location',
      key: 'location',
      render: (_, c) => (
        <span className="text-[13px] text-[#6E6E73] line-clamp-1 max-w-[260px]">
          {[c.address, c.city].filter(Boolean).join(', ') || 'Address not provided'}
        </span>
      ),
    },
    {
      title: 'Schedule / Milestone',
      key: 'schedule',
      render: (_, c) =>
        c.surveyAt ? (
          <span className="inline-flex items-center gap-1.5 text-[12.5px] text-[#6E6E73] tabular-nums">
            <Clock size={12} strokeWidth={1.5} className="text-[#86868B]" />
            Survey {dayjs(c.surveyAt).format('D MMM, hh:mm A')}
          </span>
        ) : c.installedAt ? (
          <span className="text-[12.5px] text-[#157F3D] tabular-nums">
            Installed {dayjs(c.installedAt).format('D MMM YYYY')}
          </span>
        ) : (
          <span className="text-[12.5px] text-[#86868B]">—</span>
        ),
    },
    {
      title: 'Stage',
      dataIndex: 'stage',
      key: 'stage',
      render: (stage: string) => <StatusBadge status={stage} label={STAGES[stage] || stage} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right',
      render: (_, c) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="secondary" size="compact" onClick={() => navigate(`/customer/${c.id}`)}>
            Record
          </Button>
          {renderStageAction(c)}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          My Installation Sites
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Execute site surveys, confirm BOM parts, and commission solar systems
        </p>
      </div>

      {isError && (
        <Alert type="error" showIcon message="The customers could not be loaded. Please refresh the page." />
      )}

      <DataTable
        columns={columns}
        dataSource={visibleCustomers}
        rowKey="id"
        loading={isLoading}
        onRowClick={(c) => setDrawerCustomer(c)}
        pagination={{ pageSize: 12 }}
        emptyTitle="No assigned sites"
        emptyDescription="Customers assigned to you for site survey or installation will appear here."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search customer, code, or address...',
          activeTab,
          onTabChange: setActiveTab,
          tabs: [
            { key: 'ALL', label: 'All', count: customers.length },
            { key: 'SURVEY', label: 'Site Survey', count: countInBucket('SURVEY') },
            { key: 'INSTALL', label: 'Installation', count: countInBucket('INSTALL') },
            { key: 'DONE', label: 'Installed', count: countInBucket('DONE') },
          ],
        }}
      />

      <SlideOverDrawer
        open={!!drawerCustomer}
        onClose={() => setDrawerCustomer(null)}
        width={480}
        title={drawerCustomer?.name || ''}
        subtitle={
          drawerCustomer ? (
            <>
              <span className="font-mono tabular-nums">{drawerCustomer.customerCode}</span>
              <StatusBadge status={drawerCustomer.stage} label={STAGES[drawerCustomer.stage] || drawerCustomer.stage} />
            </>
          ) : null
        }
        headerExtra={
          drawerCustomer ? (
            <Button
              variant="secondary"
              size="compact"
              iconRight={<ArrowUpRight size={13} />}
              onClick={() => navigate(`/customer/${drawerCustomer.id}`)}
            >
              Open Record
            </Button>
          ) : null
        }
      >
        {drawerCustomer && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
              {drawerCustomer.phone && (
                <div className="flex justify-between">
                  <span className="text-[#6E6E73] flex items-center gap-1.5"><Phone size={13} /> Phone</span>
                  <a href={`tel:${drawerCustomer.phone}`} className="tabular-nums text-[#0071E3] font-medium">
                    {drawerCustomer.phone}
                  </a>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <span className="text-[#6E6E73] flex items-center gap-1.5 shrink-0"><MapPin size={13} /> Address</span>
                <span className="text-right">
                  {[drawerCustomer.address, drawerCustomer.city].filter(Boolean).join(', ') || '—'}
                </span>
              </div>
              {drawerCustomer.surveyAt && (
                <div className="flex justify-between">
                  <span className="text-[#6E6E73]">Survey Scheduled</span>
                  <span className="tabular-nums font-medium">{dayjs(drawerCustomer.surveyAt).format('D MMM YYYY, hh:mm A')}</span>
                </div>
              )}
              {drawerCustomer.installedAt && (
                <div className="flex justify-between">
                  <span className="text-[#6E6E73]">Installed On</span>
                  <span className="tabular-nums font-medium">{dayjs(drawerCustomer.installedAt).format('D MMM YYYY')}</span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {renderStageAction(drawerCustomer)}
              <Button variant="secondary" onClick={() => navigate(`/customer/${drawerCustomer.id}`)}>
                View Full Customer Record
              </Button>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
};

export default MyCustomers;
