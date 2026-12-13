import { useState } from 'react';
import { DatePicker } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { Phone, MapPin, Mail, FileText, Sun, ArrowUpRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { ColumnsType } from 'antd/es/table';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { api } from '../../lib/api';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { RangePicker } = DatePicker;

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  INSTALLATION_DONE: 'Installed',
  COMPLETED: 'Completed',
};

interface Customer {
  id: string;
  customerCode: string;
  name: string;
  phone: string;
  email?: string;
  city?: string;
  address?: string;
  status: string;
  createdAt?: string;
}

export default function CustomerBoard() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [status, setStatus] = useState<string>('ALL');
  const [dateRange, setDateRange] = useState<any>(null);
  const [visitCustomer, setVisitCustomer] = useState<Customer | null>(null);
  const [drawerCustomer, setDrawerCustomer] = useState<Customer | null>(null);

  usePageHeader({
    breadcrumbs: ['Sales', 'Customers'],
    title: 'Customers',
  });

  const { data: customers, isLoading, isError } = useQuery({
    queryKey: ['my-customers'],
    queryFn: async () => (await api.get('/customers')).data.data as Customer[],
  });

  const filteredCustomers = (customers || []).filter(
    (c: Customer) =>
      (!dateRange ||
        (dateRange[0].startOf('day').isBefore(c.createdAt) && dateRange[1].endOf('day').isAfter(c.createdAt))) &&
      (c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.phone.includes(searchTerm) ||
        c.customerCode.toLowerCase().includes(searchTerm.toLowerCase())) &&
      (status === 'ALL' || c.status === status)
  );

  const columns: ColumnsType<Customer> = [
    {
      title: 'Customer',
      dataIndex: 'name',
      key: 'name',
      render: (name: string, record: Customer) => (
        <div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate('/customer/' + record.id);
            }}
            className="bg-transparent border-0 p-0 font-medium text-[#0071E3] hover:underline cursor-pointer text-left"
          >
            {name}
          </button>
          <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{record.customerCode}</div>
        </div>
      ),
    },
    {
      title: 'Contact',
      key: 'contact',
      render: (_, record: Customer) => (
        <div className="flex flex-col gap-0.5 text-[12.5px]" onClick={(e) => e.stopPropagation()}>
          <a href={`tel:${record.phone}`} className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#0071E3] tabular-nums w-fit">
            <Phone size={12} strokeWidth={1.5} className="text-[#86868B]" />
            {record.phone}
          </a>
          {record.email && (
            <a href={`mailto:${record.email}`} className="inline-flex items-center gap-1.5 text-[#6E6E73] hover:text-[#0071E3] w-fit">
              <Mail size={12} strokeWidth={1.5} className="text-[#86868B]" />
              {record.email}
            </a>
          )}
        </div>
      ),
    },
    {
      title: 'Address',
      key: 'address',
      render: (_, record: Customer) => (
        <span className="text-[#6E6E73] line-clamp-1">{record.address || record.city || '—'}</span>
      ),
    },
    {
      title: 'Created Date',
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
      render: (_, record: Customer) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" tooltip="Customer Record" icon={<FileText size={14} strokeWidth={1.5} />} onClick={() => navigate('/customer/' + record.id)} />
          <Button variant="ghost" size="icon" tooltip="Solar Studio" icon={<Sun size={14} strokeWidth={1.5} />} onClick={() => navigate('/studio')} />
          <Button variant="ghost" size="icon" tooltip="Schedule Visit" icon={<MapPin size={14} strokeWidth={1.5} />} onClick={() => setVisitCustomer(record)} />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          My Customers
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Converted accounts across active, installed, and completed stages
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={filteredCustomers}
        rowKey="id"
        loading={isLoading}
        onRowClick={(record) => setDrawerCustomer(record)}
        pagination={{ pageSize: 12 }}
        emptyTitle={isError ? 'Could not load customers' : 'No customers yet'}
        emptyDescription="Close a deal on an active lead to create a customer record."
        toolbar={{
          searchValue: searchTerm,
          onSearchChange: setSearchTerm,
          searchPlaceholder: 'Search customer, phone, or code...',
          activeTab: status,
          onTabChange: setStatus,
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'ACTIVE', label: 'Active' },
            { key: 'INSTALLATION_DONE', label: 'Installed' },
            { key: 'COMPLETED', label: 'Completed' },
          ],
          filters: <RangePicker onChange={setDateRange} />,
        }}
      />

      <SlideOverDrawer
        open={!!drawerCustomer}
        onClose={() => setDrawerCustomer(null)}
        title={drawerCustomer?.name || ''}
        subtitle={
          drawerCustomer ? (
            <>
              <span className="font-mono tabular-nums">{drawerCustomer.customerCode}</span>
              <StatusBadge status={drawerCustomer.status} label={STATUS_LABELS[drawerCustomer.status] || drawerCustomer.status} />
            </>
          ) : null
        }
        headerExtra={
          drawerCustomer ? (
            <Button
              variant="primary"
              size="compact"
              iconRight={<ArrowUpRight size={13} />}
              onClick={() => navigate('/customer/' + drawerCustomer.id)}
            >
              Open Record
            </Button>
          ) : null
        }
      >
        {drawerCustomer && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px]">
              <div className="flex justify-between"><span className="text-[#6E6E73]">Phone</span><span className="tabular-nums font-medium">{drawerCustomer.phone}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Email</span><span>{drawerCustomer.email || '—'}</span></div>
              <div className="flex justify-between"><span className="text-[#6E6E73]">Address</span><span className="text-right max-w-[240px]">{drawerCustomer.address || drawerCustomer.city || '—'}</span></div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" icon={<Sun size={14} />} onClick={() => navigate('/studio')}>
                Open Solar Studio
              </Button>
              <Button variant="secondary" icon={<MapPin size={14} />} onClick={() => setVisitCustomer(drawerCustomer)}>
                Schedule Visit
              </Button>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <ScheduleVisitModal visible={!!visitCustomer} customer={visitCustomer} onClose={() => setVisitCustomer(null)} />
    </div>
  );
}
