import React, { useState } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Checkbox, Popconfirm, Spin, Tooltip, message, Modal, Select, Input, InputNumber, DatePicker, Image, Form } from 'antd';
import {
  Phone,
  Pencil,
  Mail,
  Copy,
  FileText,
  MapPin,
  ArrowLeft,
  Printer,
  Share2,
  Download,
  PhoneCall,
  PhoneMissed,
  PhoneForwarded,
  FileCheck,
  CreditCard,
  UserPlus,
  Plus,
  Upload as UploadIcon,
  Camera,
  Check,
  UserX,
  AlertCircle,
  Zap,
  Calendar,
  IndianRupee,
} from 'lucide-react';
import dayjs from 'dayjs';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../../lib/api';
import { ACCEPTED_FILES, errorText, fileProblem, openDocument, saveFile, uploadCustomerFiles } from '../../lib/documents';
import { PAYMENT_MODES, PAYMENT_STAGES, isFutureDay, paymentDateForServer } from '../../lib/payments';
import { futureOnly, notInThePast } from '../../lib/schedule';
import { ScheduleVisitModal } from '../../components/ScheduleVisitModal';
import { useAuthStore } from '../../store/authStore';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { DataTable } from '../../components/ui/DataTable';
import { EmptyState } from '../../components/ui/EmptyState';

const getInitials = (name: string) => name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2);
const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(amount);
const formatDate = (date: string | Date) => dayjs(date).format('D MMM YYYY');
const formatDateTime = (date: string | Date) => dayjs(date).format('D MMM YYYY, hh:mm A');
const humanize = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ');

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Active',
  INSTALLATION_DONE: 'Installed',
  COMPLETED: 'Completed',
};

const DOCUMENT_LABELS: Record<string, string> = {
  AADHAAR_FRONT: 'Aadhaar Card (front)',
  AADHAAR_BACK: 'Aadhaar Card (back)',
  ELECTRICITY_BILL: 'Electricity Bill',
  CUSTOMER_SIGNATURE: 'Customer Signature',
  AGREEMENT: 'Customer Agreement',
  INVOICE: 'Invoice',
  SITE_PHOTO: 'Site Photo',
  OTHER: 'Other Document',
};
const REQUIRED_DOCUMENTS = ['AADHAAR_FRONT', 'AADHAAR_BACK', 'ELECTRICITY_BILL'];
const TEAM = [
  { field: 'assignedSalesperson', user: 'salesperson', role: 'SALESPERSON', title: 'Sales' },
  { field: 'assignedDocumentation', user: 'documentationUser', role: 'DOCUMENTATION', title: 'Documentation' },
  { field: 'assignedInstallation', user: 'installationUser', role: 'INSTALLATION', title: 'Installation' },
  { field: 'assignedAccountant', user: 'accountantUser', role: 'ACCOUNTANT', title: 'Finance' },
];
type TeamRole = (typeof TEAM)[number];

const NEXT_STEP: Record<string, { text: string; roles: string[]; button?: string; to?: (id: string) => string }> = {
  DOCUMENTS: { text: 'The scheme and net metering applications have to be approved.', roles: ['DOCUMENTATION', 'ADMIN'], button: 'Open Checklists', to: () => '/documentation/customers' },
  SURVEY: { text: 'The documents are approved. The installer can do the site survey.', roles: ['INSTALLATION', 'ADMIN'], button: 'Start Site Survey', to: (id) => `/installation/survey/${id}` },
  MATERIAL: { text: 'The survey is done. The warehouse has to dispatch the parts.', roles: ['WAREHOUSE', 'ADMIN'], button: 'Open Dispatch Pipeline', to: () => '/warehouse/pipeline' },
  INSTALLATION: { text: 'The parts are dispatched. The system can be installed.', roles: ['INSTALLATION', 'ADMIN'], button: 'Complete Installation', to: (id) => `/installation/complete/${id}` },
  PAYMENT: { text: 'The system is installed. The customer is completed when the balance is paid.', roles: [] },
};

const SitePhoto: React.FC<{ photo: any }> = ({ photo }) => {
  const { data: url, isError } = useQuery({
    queryKey: ['document-url', photo.id],
    queryFn: async () => (await api.get(`/documents/${photo.id}/download`)).data.url as string,
    staleTime: 50 * 60 * 1000,
    retry: false,
  });
  return (
    <div className="relative h-44 w-56 flex-shrink-0 rounded-[10px] overflow-hidden border border-[rgba(0,0,0,0.07)] flex items-center justify-center bg-[#F9FAFB] dark:bg-white/5">
      {isError ? (
        <span className="text-[12px] text-[#6E6E73]">Photo unavailable</span>
      ) : url ? (
        <Image src={url} alt="Site" width="100%" height="100%" style={{ objectFit: 'cover' }} />
      ) : (
        <Spin />
      )}
      <div className="absolute bottom-0 inset-x-0 bg-black/60 px-2.5 py-1.5 pointer-events-none text-white text-[11px] font-medium tabular-nums truncate">
        {formatDate(photo.createdAt)}{photo.uploader?.name ? ` · ${photo.uploader.name}` : ''}
      </div>
    </div>
  );
};

export const CustomerPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const role = useAuthStore((state) => state.user?.role);
  const userId = useAuthStore((state) => state.user?.id);
  const location = useLocation();
  // Opened from a link there is no page of the CRM to go back to; the start page is the next best
  const goBack = () => (location.key === 'default' ? navigate('/') : navigate(-1));

  const [visitOpen, setVisitOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentForm] = Form.useForm();
  const paymentInvoiceId = Form.useWatch('invoiceId', paymentForm);
  const [teamRole, setTeamRole] = useState<TeamRole | null>(null);
  const [newAssignee, setNewAssignee] = useState<string>();
  const [downloading, setDownloading] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm] = Form.useForm();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelForm] = Form.useForm();
  const [refundOpen, setRefundOpen] = useState(false);
  const [refundForm] = Form.useForm();
  const [movingVisit, setMovingVisit] = useState<any>(null);
  const [moveForm] = Form.useForm();

  const { data: customer, isLoading, error, refetch } = useQuery({
    queryKey: ['customer', id],
    queryFn: async () => (await api.get(`/customers/${id}`)).data.data,
    enabled: !!id,
    retry: false,
  });

  usePageHeader(
    {
      breadcrumbs: ['Customers', customer?.name || 'Record'],
      title: customer?.name || 'Customer Record',
      entityId: customer?.customerCode,
      primaryAction: customer?.phone ? (
        <Button variant="primary" size="compact" icon={<PhoneCall size={14} strokeWidth={1.75} />} href={`tel:${customer.phone}`}>
          Call
        </Button>
      ) : undefined,
    },
    [customer?.name, customer?.customerCode, customer?.phone]
  );

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['customer', id] });

  const cancelCustomerMutation = useMutation({
    mutationFn: (values: { reason: string; refundAmount?: number; returnStock?: boolean }) =>
      api.post(`/customers/${id}/cancel`, values),
    onSuccess: () => {
      message.success('Customer cancelled and records updated.');
      setCancelOpen(false);
      cancelForm.resetFields();
      refresh();
      queryClient.invalidateQueries({ queryKey: ['project-head-board'] });
    },
    onError: (err) => message.error(errorText(err, 'Could not cancel customer.')),
  });

  const editMutation = useMutation({
    mutationFn: (values: any) => api.patch(`/customers/${id}`, values),
    onSuccess: () => {
      message.success('Details saved');
      setEditOpen(false);
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The details were not saved. Please try again.')),
  });

  const canCancelCustomer = Boolean(
    role && ['ADMIN', 'PROJECT_HEAD', 'DEALER_ADMIN'].includes(role) && !customer?.isCancelled
  );

  const { data: candidates, isFetching: loadingCandidates, isError: candidatesFailed } = useQuery({
    queryKey: ['users', teamRole?.role],
    queryFn: async () => (await api.get('/users', { params: { role: teamRole!.role } })).data.data as any[],
    enabled: !!teamRole,
  });

  const paymentMutation = useMutation({
    mutationFn: (values: any) =>
      api.post('/payments', {
        customerId: id,
        ...values,
        paymentDate: paymentDateForServer(values.paymentDate),
      }),
    onSuccess: () => {
      message.success('Payment recorded');
      setPaymentOpen(false);
      refresh();
    },
    onError: (err) => {
      message.error(errorText(err, 'The payment was not saved. Please try again.'));
      refresh();
    },
  });

  const refundMutation = useMutation({
    mutationFn: (values: any) =>
      api.post('/payments/refund', { customerId: id, ...values, paymentDate: paymentDateForServer(values.paymentDate) }),
    onSuccess: () => {
      message.success('Refund recorded');
      setRefundOpen(false);
      refresh();
    },
    onError: (err) => {
      message.error(errorText(err, 'The refund was not saved. Please try again.'));
      refresh();
    },
  });

  const moveVisitMutation = useMutation({
    mutationFn: (values: any) => api.patch(`/visits/${movingVisit.id}`, { scheduledAt: values.scheduledAt.toISOString() }),
    onSuccess: () => {
      message.success('Visit moved');
      setMovingVisit(null);
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The visit was not moved. Please try again.')),
  });

  const cancelVisitMutation = useMutation({
    mutationFn: (visitId: string) => api.delete(`/visits/${visitId}`),
    onSuccess: () => {
      message.success('Visit cancelled');
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The visit was not cancelled. Please try again.')),
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      api.post('/project-head/reassign', { customerId: id, roleType: teamRole!.field, newUserId: newAssignee }),
    onSuccess: () => {
      message.success(`${teamRole!.title} assigned`);
      setTeamRole(null);
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The assignment was not saved. Please try again.')),
  });

  const uploadMutation = useMutation({
    mutationFn: ({ type, files }: { type: string; files: File[] }) => uploadCustomerFiles(id!, type, files),
    onSuccess: () => {
      message.success('Uploaded');
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The upload failed. Please try again.')),
  });

  const pickFiles = (type: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const problem = fileProblem(files);
    if (problem) message.error(problem);
    else if (files.length) uploadMutation.mutate({ type, files });
  };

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

  if (error || !customer) {
    const missing = (error as any)?.response?.status === 404;
    return (
      <div className="max-w-xl mx-auto py-8">
        <Card>
          <EmptyState
            icon={missing ? <UserX size={22} strokeWidth={1.5} /> : <AlertCircle size={22} strokeWidth={1.5} />}
            title={missing ? 'Customer record not found' : 'Could not load customer'}
            description={
              missing
                ? 'This record may have been removed or is not assigned to your workspace.'
                : 'Please check your connection and try again.'
            }
          />
          <div className="flex justify-center gap-2 pb-4">
            <Button variant="secondary" icon={<ArrowLeft size={14} />} onClick={goBack}>
              Go Back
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

  const {
    can = {},
    proposal,
    invoices = [],
    payments = [],
    documents = [],
    activity = [],
    bomItems = [],
    docChecklist,
    stage,
  } = customer;

  const copyToClipboard = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success(`${what} copied`);
    } catch {
      message.warning('Could not copy');
    }
  };

  const downloadInvoice = async (invoice: any) => {
    setDownloading(invoice.id);
    try {
      const res = await api.get(`/invoices/${invoice.id}/pdf`, { responseType: 'blob' });
      saveFile(res.data, `${invoice.invoiceNumber}.pdf`);
    } catch {
      message.error('The invoice could not be downloaded. Please try again.');
    } finally {
      setDownloading(null);
    }
  };

  const amountPaid = invoices.reduce((sum: number, i: any) => sum + i.paidAmount, 0);
  const contractTotal = invoices.reduce((sum: number, i: any) => sum + i.paidAmount + i.dueAmount, 0);
  // Nobody pays the open invoices of a cancelled customer any more
  const openInvoices = customer.isCancelled ? [] : invoices.filter((i: any) => i.dueAmount > 0);
  const balanceDue = openInvoices.reduce((sum: number, i: any) => sum + i.dueAmount, 0);
  const received = payments.reduce((sum: number, p: any) => sum + p.amount, 0);
  const refunded = payments.reduce((sum: number, p: any) => sum + (p.amount < 0 ? -p.amount : 0), 0);
  const refundLeft = Math.round((Number(customer.cancellationInfo?.refundAmount || 0) - refunded) * 100) / 100;
  const openRefund = () => {
    refundForm.resetFields();
    refundForm.setFieldsValue({ amount: refundLeft, paymentDate: dayjs(), mode: 'NEFT' });
    setRefundOpen(true);
  };
  const canChangeVisit = (v: any) =>
    can.scheduleVisit && !customer.isCancelled && v.status === 'SCHEDULED' && (role !== 'SALESPERSON' || v.assignedTo === userId);
  const payingInvoice = openInvoices.find((i: any) => i.id === paymentInvoiceId);
  const openPayment = () => {
    paymentForm.resetFields();
    paymentForm.setFieldsValue({ invoiceId: openInvoices[0].id, paymentDate: dayjs(), mode: 'UPI' });
    setPaymentOpen(true);
  };

  const steps = [
    { title: 'Deal Closed', done: true },
    { title: 'Documentation', done: !!docChecklist?.completedAt },
    { title: 'Site Survey', done: (customer.siteSurveys || []).some((s: any) => s.bomGenerated) },
    { title: 'Parts Dispatched', done: bomItems.length > 0 && bomItems.every((i: any) => i.status === 'DISPATCHED') },
    { title: 'Installation', done: customer.status !== 'ACTIVE' },
    { title: 'Completed', done: customer.status === 'COMPLETED' },
  ];
  const nextStep = customer.isCancelled ? undefined : NEXT_STEP[stage];
  const needsInstaller = !customer.installationUser && ['SURVEY', 'MATERIAL', 'INSTALLATION'].includes(stage);
  const currentStep = steps.findIndex((s) => !s.done);

  const nextVisit = (customer.visits || []).find(
    (v: any) => v.status === 'SCHEDULED' && dayjs(v.scheduledAt).isAfter(dayjs().startOf('day'))
  );

  const photos = documents.filter((d: any) => d.type === 'SITE_PHOTO');
  const papers = documents.filter((d: any) => d.type !== 'SITE_PHOTO');
  const missingPapers = REQUIRED_DOCUMENTS.filter((type) => !papers.some((d: any) => d.type === type));

  const address = [customer.address, customer.city, customer.pincode].filter(Boolean).join(', ');
  const mapQuery = customer.lat && customer.lng ? `${customer.lat},${customer.lng}` : address;

  const bomColumns: ColumnsType<any> = [
    {
      title: 'SKU',
      dataIndex: 'sku',
      key: 'sku',
      render: (t: string) => <span className="font-mono text-[12px] text-[#6E6E73] tabular-nums">{t}</span>,
    },
    {
      title: 'Component',
      dataIndex: 'itemName',
      key: 'itemName',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    {
      title: 'Quantity',
      dataIndex: 'quantity',
      key: 'quantity',
      render: (q: number, r: any) => <span className="tabular-nums font-medium">{q} {r.unit}</span>,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (t: string) => <StatusBadge status={t} label={humanize(t)} />,
    },
  ];

  return (
    <div className="space-y-5 pb-10 print:p-0">
      {/* Top Hero Profile Card */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-14 h-14 rounded-full bg-[#EAF3FF] text-[#0071E3] font-semibold text-[18px] flex items-center justify-center shrink-0">
              {getInitials(customer.name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                  {customer.name}
                </h1>
                <StatusBadge
                  status={customer.isCancelled ? 'REJECTED' : customer.status}
                  label={customer.isCancelled ? 'Cancelled' : STATUS_LABELS[customer.status] || customer.status}
                />
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[13px] text-[#6E6E73]">
                <span className="font-mono tabular-nums">{customer.customerCode}</span>
                <span className="tabular-nums">Since {formatDate(customer.createdAt)}</span>
                <span className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] font-medium tabular-nums">
                  <Phone size={13} strokeWidth={1.5} className="text-[#86868B]" />
                  {customer.phone}
                  <Tooltip title="Copy phone">
                    <button
                      type="button"
                      aria-label="Copy phone number"
                      onClick={() => copyToClipboard(customer.phone, 'Phone number')}
                      className="bg-transparent border-0 p-2 -m-2 sm:p-1 sm:-m-1 text-[#86868B] hover:text-[#0071E3] cursor-pointer"
                    >
                      <Copy size={12} />
                    </button>
                  </Tooltip>
                </span>
                {customer.email && (
                  <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1.5 text-[#6E6E73] hover:text-[#0071E3]">
                    <Mail size={13} strokeWidth={1.5} />
                    {customer.email}
                  </a>
                )}
              </div>

              {address && (
                <div className="flex flex-wrap items-center gap-2 mt-2 text-[13px] text-[#6E6E73]">
                  <MapPin size={13} strokeWidth={1.5} className="text-[#86868B] shrink-0" />
                  <span>{address}</span>
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#0071E3] font-medium hover:underline text-[12px]"
                  >
                    Open in Maps
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
            <Button variant="secondary" size="compact" icon={<ArrowLeft size={14} />} onClick={goBack}>
              Back
            </Button>
            <Button variant="secondary" size="compact" icon={<Share2 size={14} />} onClick={() => copyToClipboard(window.location.href, 'Page link')}>
              Copy Link
            </Button>
            <Button variant="secondary" size="compact" icon={<Printer size={14} />} onClick={() => window.print()}>
              Print
            </Button>
            {can.edit && !customer.isCancelled && (
              <Button
                variant="secondary"
                size="compact"
                icon={<Pencil size={14} />}
                onClick={() => {
                  editForm.setFieldsValue(customer);
                  setEditOpen(true);
                }}
              >
                Edit
              </Button>
            )}
            {canCancelCustomer && (
              <Button
                variant="destructive"
                size="compact"
                icon={<UserX size={14} />}
                onClick={() => setCancelOpen(true)}
              >
                Cancel Customer
              </Button>
            )}
          </div>
        </div>
      </Card>

      {customer.isCancelled && (
        <Alert
          type="error"
          showIcon
          message="Customer Cancelled"
          action={
            can.recordPayment && refundLeft > 0 ? (
              <Button variant="secondary" size="compact" onClick={openRefund}>
                Record Refund
              </Button>
            ) : undefined
          }
          description={
            <>
              Reason: <strong>{customer.cancellationInfo?.reason || 'Not recorded'}</strong>
              {Number(customer.cancellationInfo?.refundAmount || 0) > 0 &&
                ` · Approved refund: ${formatCurrency(Number(customer.cancellationInfo.refundAmount))}`}
              {can.viewFinance && refunded > 0 && ` · Paid back: ${formatCurrency(refunded)}`}
              {customer.cancellationInfo?.returnStock ? ' · Dispatched stock returned to warehouse' : ''}
            </>
          }
        />
      )}

      {/* KPI Summary Strip */}
      <KpiStrip cols={can.viewFinance ? 4 : 3}>
        <KpiCard
          label="System Size"
          value={proposal ? `${Number(proposal.systemSizeKw.toFixed(2))} kW` : 'Pending'}
          hint={proposal ? `${proposal.panelCount} × ${proposal.panelBrand}` : 'No accepted proposal'}
          icon={<Zap size={16} strokeWidth={1.5} />}
        />
        {can.viewFinance && (
          <>
            <KpiCard
              label="Total Contract"
              value={invoices.length ? formatCurrency(contractTotal) : 'No invoice'}
              trend={`${invoices.length} invoice${invoices.length === 1 ? '' : 's'}`}
              trendVariant="info"
              icon={<IndianRupee size={16} strokeWidth={1.5} />}
            />
            <KpiCard
              label="Balance Due"
              value={invoices.length ? (customer.isCancelled ? 'Cancelled' : balanceDue <= 0 ? 'Paid in Full' : formatCurrency(balanceDue)) : '—'}
              trend={`Paid: ${formatCurrency(amountPaid)}`}
              trendVariant={customer.isCancelled ? 'neutral' : balanceDue <= 0 && invoices.length ? 'success' : 'warning'}
              icon={<CreditCard size={16} strokeWidth={1.5} />}
            />
          </>
        )}
        <KpiCard
          label="Next Visit"
          value={nextVisit ? formatDate(nextVisit.scheduledAt) : 'None'}
          hint={nextVisit ? humanize(nextVisit.visitType) : 'No scheduled visit'}
          icon={<Calendar size={16} strokeWidth={1.5} />}
        />
      </KpiStrip>

      {/* Fulfillment Journey Grid */}
      <Card title="Fulfillment Journey" subtitle={customer.isCancelled ? 'Stopped because the customer was cancelled' : nextStep ? nextStep.text : 'All milestone stages are complete'}>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {steps.map((s, idx) => {
            const active = currentStep === idx;
            return (
              <div
                key={s.title}
                className={[
                  'flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] border text-[12.5px] font-medium transition-colors',
                  s.done
                    ? 'bg-[#E8F8EE] border-[#22C55E]/20 text-[#157F3D]'
                    : active
                      ? 'bg-[#EAF3FF] border-[#0071E3]/30 text-[#0062C4]'
                      : 'bg-[#F9FAFB] dark:bg-white/5 border-[rgba(0,0,0,0.07)] text-[#86868B]',
                ].join(' ')}
              >
                <span
                  className={[
                    'w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold tabular-nums shrink-0',
                    s.done
                      ? 'bg-[#22C55E] text-white'
                      : active
                        ? 'bg-[#0071E3] text-white'
                        : 'bg-[#E5E5EA] dark:bg-white/10 text-[#6E6E73]',
                  ].join(' ')}
                >
                  {s.done ? <Check size={11} strokeWidth={2.5} /> : idx + 1}
                </span>
                <span className="truncate">{s.title}</span>
              </div>
            );
          })}
        </div>

        {nextStep && (
          <div className="mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] flex flex-wrap items-center justify-between gap-3">
            <div className="text-[13px] text-[#6E6E73]">
              <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Next action: </span>
              {nextStep.text}
              {needsInstaller && <span className="text-[#B45309] font-medium ml-1">(No installer assigned yet)</span>}
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {stage === 'SURVEY' && can.scheduleVisit && (
                <Button variant="secondary" size="compact" onClick={() => setVisitOpen(true)}>
                  Schedule Survey
                </Button>
              )}
              {nextStep.to && role && nextStep.roles.includes(role) && (
                <Button variant="primary" size="compact" onClick={() => navigate(nextStep.to!(customer.id))}>
                  {nextStep.button}
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Main 2-Column Enterprise Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        {/* Left 2/3 Column */}
        <div className="xl:col-span-2 space-y-5 min-w-0">
          <Card title="Dedicated Team" subtitle="Role owners assigned across fulfillment stages">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {TEAM.map((r) => {
                const member = customer[r.user];
                return (
                  <div
                    key={r.field}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] bg-[#F9FAFB] dark:bg-white/5 border border-[rgba(0,0,0,0.07)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={[
                          'w-9 h-9 rounded-full flex items-center justify-center text-[12px] font-semibold shrink-0',
                          member ? 'bg-[#EAF3FF] text-[#0071E3]' : 'bg-[#E5E5EA] dark:bg-white/10 text-[#6E6E73]',
                        ].join(' ')}
                      >
                        {member ? getInitials(member.name) : '?'}
                      </div>
                      <div className="min-w-0">
                        <div className={`text-[13.5px] font-semibold truncate ${member ? 'text-[#1D1D1F] dark:text-[#F5F5F7]' : 'text-[#86868B]'}`}>
                          {member?.name || 'Not assigned'}
                        </div>
                        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
                          {r.title}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 print:hidden">
                      {member?.phone && (
                        <Button
                          variant="ghost"
                          size="icon"
                          tooltip={`Call ${member.name}`}
                          href={`tel:${member.phone}`}
                          icon={<Phone size={14} strokeWidth={1.5} />}
                        />
                      )}
                      {can.reassign && (
                        <Button
                          variant="secondary"
                          size="compact"
                          icon={<UserPlus size={13} strokeWidth={1.5} />}
                          onClick={() => {
                            setNewAssignee(undefined);
                            setTeamRole(r);
                          }}
                        >
                          {member ? 'Change' : 'Assign'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card
            title="Bill of Materials"
            subtitle={
              proposal
                ? `Agreed system: ${proposal.panelCount} × ${proposal.panelBrand} ${proposal.panelModel} with ${proposal.inverterBrand} ${proposal.inverterModel}`
                : 'Hardware requirements generated from site survey'
            }
            noPadding
          >
            <DataTable
              columns={bomColumns}
              dataSource={bomItems}
              rowKey="id"
              pagination={false}
              stickyHeader={false}
              emptyTitle="No parts listed yet"
              emptyDescription="Components appear here automatically when the site survey is completed."
            />
          </Card>

          {can.documents && (
            <Card title="Site Photos" subtitle="Field inspection and installation imagery">
              <div className="flex overflow-x-auto gap-3 pb-1">
                <label className="w-36 h-44 flex flex-col items-center justify-center bg-[#F9FAFB] dark:bg-white/5 rounded-[10px] border border-dashed border-[#0071E3]/40 cursor-pointer hover:bg-[#EAF3FF]/50 transition-colors flex-shrink-0 print:hidden">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="hidden"
                    disabled={uploadMutation.isPending}
                    onChange={pickFiles('SITE_PHOTO')}
                  />
                  {uploadMutation.isPending && uploadMutation.variables?.type === 'SITE_PHOTO' ? (
                    <Spin />
                  ) : (
                    <Camera size={22} strokeWidth={1.5} className="text-[#0071E3] mb-2" />
                  )}
                  <span className="text-[12px] font-medium text-[#0071E3]">Add Photos</span>
                </label>
                {photos.length ? (
                  <Image.PreviewGroup>
                    {photos.map((p: any) => (
                      <SitePhoto key={p.id} photo={p} />
                    ))}
                  </Image.PreviewGroup>
                ) : (
                  <div className="self-center text-[13px] text-[#86868B] px-3">No site photos uploaded yet</div>
                )}
              </div>
            </Card>
          )}
        </div>

        {/* Right 1/3 Column */}
        <div className="space-y-5 min-w-0">
          {can.viewFinance && (
            <Card
              title="Invoices & Payments"
              extra={
                can.recordPayment && openInvoices.length > 0 ? (
                  <Button variant="primary" size="compact" icon={<Plus size={13} />} onClick={openPayment}>
                    Record Payment
                  </Button>
                ) : undefined
              }
            >
              <div className="space-y-3">
                {invoices.map((inv: any) => (
                  <div
                    key={inv.id}
                    className="flex justify-between items-center p-3 rounded-[10px] border border-[rgba(0,0,0,0.07)] bg-[#F9FAFB] dark:bg-white/5"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-[12.5px] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                        {inv.invoiceNumber}
                      </div>
                      <div className="mt-1">
                        <StatusBadge
                          status={customer.isCancelled && inv.status !== 'PAID' ? 'CANCELLED' : inv.status}
                          label={customer.isCancelled && inv.status !== 'PAID' ? 'Cancelled' : humanize(inv.status)}
                        />
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-semibold text-[13.5px] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
                        {formatCurrency(inv.paidAmount + inv.dueAmount)}
                      </div>
                      <Button
                        variant="ghost"
                        size="compact"
                        icon={<Download size={12} />}
                        loading={downloading === inv.id}
                        onClick={() => downloadInvoice(inv)}
                      >
                        PDF
                      </Button>
                    </div>
                  </div>
                ))}

                {payments.length > 0 ? (
                  <div className="divide-y divide-[rgba(0,0,0,0.07)] max-h-60 overflow-y-auto pt-1">
                    {payments.map((pay: any) => (
                      <div key={pay.id} className="flex justify-between items-center py-2.5 gap-3">
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {pay.amount < 0 ? 'Refund' : PAYMENT_STAGES.find((m) => m.value === pay.milestone)?.label || pay.milestone}
                          </div>
                          <div className="text-[11.5px] text-[#6E6E73] tabular-nums truncate">
                            {pay.mode} · {formatDate(pay.paymentDate)}
                            {pay.transactionRef ? ` · ${pay.transactionRef}` : ''}
                          </div>
                        </div>
                        <div className={`font-semibold text-[13.5px] tabular-nums shrink-0 ${pay.amount < 0 ? 'text-[#B91C1C]' : 'text-[#157F3D]'}`}>
                          {formatCurrency(pay.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[13px] text-[#86868B] py-2">No payments recorded yet</div>
                )}

                {invoices.length > 0 && !customer.isCancelled && (
                  <div
                    className={`p-3.5 rounded-[10px] flex justify-between items-center border ${
                      balanceDue <= 0
                        ? 'bg-[#E8F8EE] border-[#22C55E]/20 text-[#157F3D]'
                        : 'bg-[#FEF6E7] border-[#F59E0B]/20 text-[#B45309]'
                    }`}
                  >
                    <span className="text-[12px] font-semibold uppercase tracking-[0.04em]">Balance Due</span>
                    <span className="text-[16px] font-semibold tabular-nums">
                      {balanceDue <= 0 ? 'Paid in Full' : formatCurrency(balanceDue)}
                    </span>
                  </div>
                )}
              </div>
            </Card>
          )}

          {can.documents && (
            <Card
              title="Documents"
              extra={
                <label className="text-[12.5px] font-medium text-[#0071E3] cursor-pointer hover:underline print:hidden">
                  <input
                    type="file"
                    accept={ACCEPTED_FILES}
                    multiple
                    className="hidden"
                    disabled={uploadMutation.isPending}
                    onChange={pickFiles('OTHER')}
                  />
                  + Add file
                </label>
              }
            >
              <div className="space-y-2.5">
                {papers.map((doc: any) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => openDocument(doc.id)}
                    className="w-full text-left flex items-center gap-3 p-3 rounded-[10px] border border-[rgba(0,0,0,0.07)] bg-[#F9FAFB] dark:bg-white/5 cursor-pointer hover:border-[#0071E3]/40 transition-colors"
                  >
                    <FileCheck size={16} strokeWidth={1.75} className="text-[#157F3D] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {DOCUMENT_LABELS[doc.type] || doc.type}
                      </div>
                      <div className="text-[11.5px] text-[#6E6E73] tabular-nums truncate">
                        {formatDate(doc.createdAt)}{doc.uploader?.name ? ` · ${doc.uploader.name}` : ''}
                      </div>
                    </div>
                    <Download size={14} className="text-[#86868B] shrink-0 print:hidden" />
                  </button>
                ))}
                {missingPapers.map((type) => (
                  <label
                    key={type}
                    className="flex items-center gap-3 p-3 rounded-[10px] border border-dashed border-[#F59E0B]/50 bg-[#FEF6E7]/40 cursor-pointer hover:bg-[#FEF6E7] transition-colors"
                  >
                    <input
                      type="file"
                      accept={ACCEPTED_FILES}
                      className="hidden"
                      disabled={uploadMutation.isPending}
                      onChange={pickFiles(type)}
                    />
                    <FileText size={16} strokeWidth={1.5} className="text-[#B45309] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {DOCUMENT_LABELS[type]}
                      </div>
                      <div className="text-[11.5px] text-[#B45309]">Missing · click to upload</div>
                    </div>
                    {uploadMutation.isPending && uploadMutation.variables?.type === type ? (
                      <Spin size="small" />
                    ) : (
                      <UploadIcon size={14} className="text-[#B45309] shrink-0 print:hidden" />
                    )}
                  </label>
                ))}
              </div>
            </Card>
          )}

          <Card title="Visits">
            {customer.visits?.length ? (
              <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10 max-h-72 overflow-y-auto">
                {[...customer.visits].reverse().map((v: any) => (
                  <div key={v.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{humanize(v.visitType)}</div>
                      <div className="text-[11.5px] text-[#6E6E73] tabular-nums">
                        {formatDateTime(v.scheduledAt)}{v.assignee?.name ? ` · ${v.assignee.name}` : ''}
                      </div>
                      {v.notes && <div className="text-[12px] text-[#6E6E73] mt-0.5 break-words">{v.notes}</div>}
                      {canChangeVisit(v) && (
                        <div className="flex gap-1.5 mt-1.5">
                          <Button
                            variant="secondary"
                            size="compact"
                            onClick={() => {
                              moveForm.setFieldsValue({ scheduledAt: dayjs(v.scheduledAt) });
                              setMovingVisit(v);
                            }}
                          >
                            Change Time
                          </Button>
                          <Popconfirm title="Cancel this visit?" okText="Cancel Visit" cancelText="Keep It" onConfirm={() => cancelVisitMutation.mutate(v.id)}>
                            <Button variant="secondary" size="compact">Cancel Visit</Button>
                          </Popconfirm>
                        </div>
                      )}
                    </div>
                    <StatusBadge status={v.status} label={humanize(v.status)} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[13px] text-[#86868B] py-2">No visits to this customer yet</div>
            )}
          </Card>

          <Card title="Calls & Activity">
            {activity.length === 0 ? (
              <EmptyState title="No activity yet" description="Calls, status transitions, and uploads appear here." className="py-6" />
            ) : (
              <div className="max-h-[380px] overflow-y-auto pr-1 space-y-4">
                {activity.map((log: any) => {
                  const missed = log.title === 'CALL_NOT_RECEIVED';
                  return (
                    <div key={log.id} className="flex items-start gap-3">
                      <div
                        className={[
                          'w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5',
                          missed
                            ? 'bg-[#FEECEC] text-[#B91C1C]'
                            : log.kind === 'CALL'
                              ? 'bg-[#EAF3FF] text-[#0071E3]'
                              : 'bg-[#F2F2F7] text-[#6E6E73]',
                        ].join(' ')}
                      >
                        {missed ? (
                          <PhoneMissed size={12} />
                        ) : log.kind === 'CALL' ? (
                          <PhoneForwarded size={12} />
                        ) : (
                          <FileText size={12} />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {log.kind === 'CALL' ? 'Call: ' : ''}
                          {humanize(log.title)}
                        </div>
                        {log.description && (
                          <p className="text-[12.5px] text-[#6E6E73] leading-snug mt-0.5 mb-0 break-words">
                            {log.description}
                          </p>
                        )}
                        <div className="text-[11px] text-[#86868B] mt-1 tabular-nums">
                          {formatDateTime(log.at)}{log.by ? ` · ${log.by}` : ''}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>

      <ScheduleVisitModal visible={visitOpen} customer={customer} onClose={() => setVisitOpen(false)} onSuccess={refresh} />

      <Modal
        title="Record Payment"
        open={paymentOpen}
        onCancel={() => setPaymentOpen(false)}
        footer={null}
        width={480}
        forceRender
      >
        <Form form={paymentForm} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false} onFinish={(values) => paymentMutation.mutate(values)}>
          <Form.Item name="invoiceId" label="Invoice" hidden={openInvoices.length < 2} rules={[{ required: true }]}>
            <Select options={openInvoices.map((i: any) => ({ value: i.id, label: `${i.invoiceNumber} (${formatCurrency(i.dueAmount)} due)` }))} />
          </Form.Item>
          <Form.Item
            name="amount"
            label="Amount Received"
            extra={payingInvoice && `${formatCurrency(payingInvoice.dueAmount)} is due on ${payingInvoice.invoiceNumber}`}
            dependencies={['invoiceId']}
            rules={[
              { required: true, message: 'Please enter the amount' },
              {
                validator: (_, value) =>
                  value == null
                    ? Promise.resolve()
                    : value <= 0
                      ? Promise.reject(new Error('The amount must be more than zero'))
                      : payingInvoice && value > payingInvoice.dueAmount
                        ? Promise.reject(new Error('This is more than the balance due'))
                        : Promise.resolve(),
              },
            ]}
          >
            <InputNumber prefix="₹" precision={2} className="w-full tabular-nums" placeholder="e.g. 50000" />
          </Form.Item>
          <Form.Item name="milestone" label="Payment Stage" rules={[{ required: true, message: 'Please choose the payment stage' }]}>
            <Select options={PAYMENT_STAGES} placeholder="What is this payment for?" />
          </Form.Item>
          <Form.Item name="mode" label="Payment Mode" rules={[{ required: true, message: 'Please choose how it was paid' }]}>
            <Select options={PAYMENT_MODES} />
          </Form.Item>
          <Form.Item name="paymentDate" label="Date Received" rules={[{ required: true, message: 'Please choose the date' }]}>
            <DatePicker className="w-full" allowClear={false} disabledDate={isFutureDay} />
          </Form.Item>
          <Form.Item name="transactionRef" label="Transaction Reference (Optional)">
            <Input maxLength={100} placeholder="UTR, UPI or cheque number" className="font-mono" />
          </Form.Item>
          <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setPaymentOpen(false)} disabled={paymentMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={paymentMutation.isPending} onClick={() => paymentForm.submit()}>
              Record Payment
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal title="Record Refund" open={refundOpen} onCancel={() => setRefundOpen(false)} footer={null} width={440} forceRender>
        <Form form={refundForm} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false} onFinish={(values) => refundMutation.mutate(values)}>
          <Form.Item
            name="amount"
            label="Amount Paid Back (₹)"
            extra={`${formatCurrency(Math.max(0, refundLeft))} of the approved refund is still to be paid`}
            rules={[{ required: true, message: 'Enter the amount' }]}
          >
            <InputNumber min={0.01} max={Math.max(0.01, refundLeft)} precision={2} className="w-full" />
          </Form.Item>
          <Form.Item name="mode" label="Paid By" rules={[{ required: true, message: 'Please choose how it was paid' }]}>
            <Select options={PAYMENT_MODES} />
          </Form.Item>
          <Form.Item name="paymentDate" label="Date Paid" rules={[{ required: true, message: 'Please choose the date' }]}>
            <DatePicker className="w-full" allowClear={false} disabledDate={isFutureDay} />
          </Form.Item>
          <Form.Item name="transactionRef" label="Transaction Reference (Optional)">
            <Input maxLength={100} placeholder="UTR, UPI or cheque number" className="font-mono" />
          </Form.Item>
          <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setRefundOpen(false)} disabled={refundMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={refundMutation.isPending} onClick={() => refundForm.submit()}>
              Record Refund
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title="Change the time of this visit"
        open={!!movingVisit}
        onCancel={() => setMovingVisit(null)}
        onOk={() => moveForm.submit()}
        okText="Save"
        confirmLoading={moveVisitMutation.isPending}
        forceRender
      >
        <Form form={moveForm} layout="vertical" onFinish={(values) => moveVisitMutation.mutate(values)}>
          <Form.Item name="scheduledAt" label="New date and time" rules={[{ required: true, message: 'Choose a date and time' }, notInThePast]}>
            <DatePicker showTime={{ minuteStep: 15 }} format="DD MMM YYYY, HH:mm" className="w-full" {...futureOnly} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Edit Customer Details"
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={() => editForm.submit()}
        okText="Save"
        confirmLoading={editMutation.isPending}
        width={560}
        forceRender
      >
        <Form form={editForm} layout="vertical" requiredMark={false} onFinish={(values) => editMutation.mutate(values)}>
          <Form.Item name="name" label="Name" rules={[{ required: true, whitespace: true, message: 'Enter the name' }]}>
            <Input maxLength={100} />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="phone" label="Phone" rules={[{ required: true, message: 'Enter the phone number' }]}>
              <Input maxLength={20} inputMode="tel" />
            </Form.Item>
            <Form.Item name="altPhone" label="Other Phone">
              <Input maxLength={20} inputMode="tel" />
            </Form.Item>
          </div>
          <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Enter a valid email address' }]}>
            <Input maxLength={150} />
          </Form.Item>
          <Form.Item
            name="address"
            label="Address"
            extra="Visits that are still to come move to the new address too."
            rules={[{ required: true, whitespace: true, message: 'Enter the address' }]}
          >
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="city" label="City" rules={[{ required: true, whitespace: true, message: 'Enter the city' }]}>
              <Input maxLength={100} />
            </Form.Item>
            <Form.Item name="pincode" label="Pincode" rules={[{ required: true, message: 'Enter the pincode' }]}>
              <Input maxLength={6} inputMode="numeric" />
            </Form.Item>
          </div>
        </Form>
      </Modal>

      <Modal
        title={`Assign ${teamRole?.title || ''}`}
        open={!!teamRole}
        onCancel={() => setTeamRole(null)}
        footer={null}
        width={420}
      >
        {teamRole && (
          <div className="space-y-4">
            <div className="text-[13px] text-[#6E6E73]">
              Currently assigned: <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{customer[teamRole.user]?.name || 'Not assigned'}</span>
            </div>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Choose a team member"
              className="w-full"
              loading={loadingCandidates}
              value={newAssignee}
              onChange={setNewAssignee}
              notFoundContent={loadingCandidates ? <Spin size="small" /> : candidatesFailed ? 'Team could not be loaded' : 'No eligible team members'}
              options={(candidates || [])
                .filter((u) => u.id !== customer[teamRole.field] && (!u.dealerId || u.dealerId === customer.dealerId))
                .map((u) => ({ value: u.id, label: u.name }))}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
              <Button variant="secondary" onClick={() => setTeamRole(null)} disabled={assignMutation.isPending}>
                Cancel
              </Button>
              <Button variant="primary" disabled={!newAssignee} loading={assignMutation.isPending} onClick={() => assignMutation.mutate()}>
                Assign
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title="Cancel Customer Order"
        open={cancelOpen}
        onCancel={() => setCancelOpen(false)}
        footer={null}
        width={480}
      >
        <Form
          form={cancelForm}
          layout="vertical"
          initialValues={{ refundAmount: 0, returnStock: true }}
          onFinish={(vals) => cancelCustomerMutation.mutate(vals)}
        >
          <Form.Item
            name="reason"
            label="Cancellation Reason"
            rules={[{ required: true, message: 'Enter cancellation reason' }]}
          >
            <Input.TextArea rows={3} placeholder="Customer cancelled project due to..." />
          </Form.Item>
          <Form.Item
            name="refundAmount"
            label="Planned Refund Amount (₹)"
            extra={can.viewFinance && `${formatCurrency(received)} received from this customer`}
            rules={[
              {
                validator: (_, value) =>
                  can.viewFinance && value > received
                    ? Promise.reject(new Error('The refund cannot be more than the customer has paid'))
                    : Promise.resolve(),
              },
            ]}
          >
            <InputNumber min={0} className="w-full" />
          </Form.Item>
          <Form.Item name="returnStock" valuePropName="checked">
            <Checkbox>Return dispatched BOM items back into warehouse inventory</Checkbox>
          </Form.Item>
          <div className="flex justify-end gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>
              Keep Active
            </Button>
            <Button variant="destructive" type="submit" loading={cancelCustomerMutation.isPending}>
              Confirm Cancellation
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default CustomerPage;
