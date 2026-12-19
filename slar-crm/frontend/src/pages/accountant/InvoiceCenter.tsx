import React, { useMemo, useState } from 'react';
import { Alert, Popconfirm, message } from 'antd';
import { ArrowUpRight, Download, Send } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { api, getAllPages } from '../../lib/api';
import { errorText, saveFile } from '../../lib/documents';
import CustomerLink from '../../components/CustomerLink';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

/** Nobody pays the open invoices of a cancelled customer any more. */
const statusOf = (inv: any): string => (inv.isCancelled && inv.status !== 'PAID' ? 'CANCELLED' : inv.status);

/** Each tab counts and lists the same invoices. */
const inTab = (inv: any, tab: string) =>
  tab === 'ALL' || statusOf(inv) === tab || (tab === 'SENT' && statusOf(inv) === 'PARTIAL');

const InvoiceCenter: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [statusTab, setStatusTab] = useState('ALL');
  const [drawerInvoice, setDrawerInvoice] = useState<any>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const { data: invoices = [], isLoading, isError, isLoadingError, error } = useQuery<any[]>({
    queryKey: ['finance-invoices'],
    queryFn: () => getAllPages('/invoices'),
    refetchInterval: 30000,
  });

  const sendMutation = useMutation({
    mutationFn: (id: string) => api.post(`/invoices/${id}/send`),
    onSuccess: () => {
      message.success('Invoice marked as sent');
      queryClient.invalidateQueries({ queryKey: ['finance-invoices'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not mark invoice as sent.')),
  });

  const handleDownloadPdf = async (inv: any) => {
    setDownloadingId(inv.id);
    try {
      const res = await api.get(`/invoices/${inv.id}/pdf`, { responseType: 'blob' });
      saveFile(res.data, `${inv.invoiceNumber}.pdf`);
    } catch {
      message.error('Could not download invoice PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Invoices'],
      title: 'Invoice Center',
      primaryAction: (
        <Button
          variant="secondary"
          size="compact"
          onClick={() => navigate('/accountant/receivables')}
        >
          View Receivables
        </Button>
      ),
    },
    []
  );

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return invoices.filter((inv) => {
      const name = (inv.customer?.name || '').toLowerCase();
      const code = (inv.customer?.customerCode || '').toLowerCase();
      const num = (inv.invoiceNumber || '').toLowerCase();
      const matchQ = !q || num.includes(q) || name.includes(q) || code.includes(q);
      const matchTab = inTab(inv, statusTab);
      return matchQ && matchTab;
    });
  }, [invoices, searchText, statusTab]);

  const columns = [
    {
      title: 'Invoice No.',
      dataIndex: 'invoiceNumber',
      key: 'invoiceNumber',
      render: (t: string) => (
        <span className="font-mono font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">{t}</span>
      ),
    },
    {
      title: 'Issue Date',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (d: string) => <span className="tabular-nums text-[#6E6E73]">{dayjs(d).format('D MMM YYYY')}</span>,
    },
    {
      title: 'Customer',
      key: 'customer',
      render: (_: unknown, r: any) => (
        <CustomerLink
          name={r.customer?.name || 'Customer'}
          customerId={r.customerId}
          customerCode={r.customer?.customerCode}
        />
      ),
    },
    {
      title: 'Total Amount',
      dataIndex: 'totalAmount',
      key: 'totalAmount',
      align: 'right' as const,
      render: (v: number) => <span className="font-semibold tabular-nums">₹{Math.round(v || 0).toLocaleString('en-IN')}</span>,
    },
    {
      title: 'Due Date',
      dataIndex: 'dueDate',
      key: 'dueDate',
      render: (d: string | null) => (
        <span className="tabular-nums text-[#6E6E73]">{d ? dayjs(d).format('D MMM YYYY') : '—'}</span>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      render: (_: unknown, r: any) => <StatusBadge status={statusOf(r)} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: unknown, r: any) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="icon"
            tooltip="Download PDF"
            aria-label="Download PDF"
            loading={downloadingId === r.id}
            icon={<Download size={14} strokeWidth={1.5} />}
            onClick={() => handleDownloadPdf(r)}
          />
          {!r.sentAt && !['PAID', 'CANCELLED'].includes(statusOf(r)) && (
            <Popconfirm
              title="Have you shared this invoice yourself?"
              description="The CRM does not send it. Download the PDF, share it with the customer, then mark it here."
              okText="Yes, Mark as Sent"
              cancelText="Not Yet"
              onConfirm={() => sendMutation.mutate(r.id)}
            >
              <Button
                variant="primary"
                size="compact"
                loading={sendMutation.isPending && sendMutation.variables === r.id}
                icon={<Send size={13} strokeWidth={1.5} />}
              >
                Mark as Sent
              </Button>
            </Popconfirm>
          )}
          <Button variant="secondary" size="compact" onClick={() => setDrawerInvoice(r)}>
            View
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Invoice Center
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Review milestone tax invoices, download PDFs, and track payment settlement
        </p>
      </div>

      {isError && <Alert type="error" showIcon message={errorText(error, 'The invoices could not be loaded')} />}

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading}
        onRowClick={(r) => setDrawerInvoice(r)}
        pagination={{ pageSize: 15 }}
        emptyTitle="No invoices yet"
        emptyDescription="Customer invoices are generated automatically when deals are closed."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search invoice no. or customer...',
          activeTab: statusTab,
          onTabChange: setStatusTab,
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'DRAFT', label: 'Draft' },
            { key: 'SENT', label: 'Sent' },
            { key: 'OVERDUE', label: 'Overdue' },
            { key: 'PAID', label: 'Paid' },
            { key: 'CANCELLED', label: 'Cancelled' },
          ].map((tab) => ({ ...tab, count: invoices.filter((inv) => inTab(inv, tab.key)).length })),
        }}
      />

      <SlideOverDrawer
        open={!!drawerInvoice}
        onClose={() => setDrawerInvoice(null)}
        title={drawerInvoice?.invoiceNumber || ''}
        subtitle={
          drawerInvoice ? (
            <>
              <span>{drawerInvoice.customer?.name}</span>
              <StatusBadge status={statusOf(drawerInvoice)} />
            </>
          ) : null
        }
        headerExtra={
          drawerInvoice?.customerId ? (
            <Button
              variant="secondary"
              size="compact"
              iconRight={<ArrowUpRight size={13} />}
              onClick={() => navigate(`/customer/${drawerInvoice.customerId}`)}
            >
              Customer Record
            </Button>
          ) : null
        }
      >
        {drawerInvoice && (
          <div className="space-y-4">
            <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[10px] p-4 border border-[rgba(0,0,0,0.07)] space-y-2.5 text-[13.5px] tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#6E6E73]">Customer</span>
                <span className="font-medium">{drawerInvoice.customer?.name || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6E73]">Issue Date</span>
                <span>{dayjs(drawerInvoice.createdAt).format('D MMM YYYY')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6E73]">Due Date</span>
                <span>{drawerInvoice.dueDate ? dayjs(drawerInvoice.dueDate).format('D MMM YYYY') : '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6E73]">Paid Amount</span>
                <span className="text-[#157F3D] font-medium">₹{Math.round(drawerInvoice.paidAmount || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6E6E73]">Balance Due</span>
                <span className="text-[#B91C1C] font-medium">₹{(drawerInvoice.isCancelled ? 0 : Math.round(drawerInvoice.dueAmount || 0)).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[rgba(0,0,0,0.07)]">
                <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Total Amount</span>
                <span className="font-semibold text-[15px]">₹{Math.round(drawerInvoice.totalAmount || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                variant="secondary"
                icon={<Download size={14} />}
                loading={downloadingId === drawerInvoice.id}
                onClick={() => handleDownloadPdf(drawerInvoice)}
              >
                Download PDF
              </Button>
            </div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
};

export default InvoiceCenter;
