import React, { useMemo, useState } from 'react';
import { Modal, Form, Select, InputNumber, Input, DatePicker, message, Row, Col, Tooltip } from 'antd';
import { MessageCircle, Mail, CheckCircle2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import CustomerLink from '../../components/CustomerLink';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;
const { TextArea } = Input;

interface ReceivableRow {
  id: string;
  customerId: string;
  customerName: string;
  customerCode?: string;
  invoiceNumber: string;
  amount: number;
  dueDate: string | null;
  daysOverdue: number;
  isDraft: boolean;
  bucket: 'OVERDUE' | 'DUE_THIS_WEEK' | 'DUE_THIS_MONTH' | 'FUTURE';
}

/** Each tab counts and lists the same rows. */
const inTab = (row: ReceivableRow, tab: string) =>
  tab === 'ALL' || row.bucket === tab || (tab === 'DUE_THIS_MONTH' && row.bucket === 'FUTURE');

const Receivables: React.FC = () => {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [paymentModalVisible, setPaymentModalVisible] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<ReceivableRow | null>(null);
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [form] = Form.useForm();

  const { data: grouped, isLoading } = useQuery({
    queryKey: ['finance-receivables'],
    queryFn: async () => (await api.get('/accounts/receivables')).data.data,
    refetchInterval: 30000,
  });

  const rows: ReceivableRow[] = useMemo(() => {
    if (!grouped) return [];
    const now = dayjs();
    const mapGroup = (list: any[] = [], bucket: ReceivableRow['bucket']): ReceivableRow[] =>
      list.map((inv) => ({
        id: inv.id,
        customerId: inv.customerId,
        customerName: inv.customer?.name || 'Customer',
        customerCode: inv.customer?.customerCode,
        invoiceNumber: inv.invoiceNumber,
        amount: inv.dueAmount ?? inv.totalAmount ?? 0,
        dueDate: inv.dueDate || null,
        daysOverdue: inv.dueDate ? Math.max(0, now.diff(dayjs(inv.dueDate), 'day')) : 0,
        isDraft: inv.status === 'DRAFT',
        bucket,
      }));
    return [
      ...mapGroup(grouped.overdue, 'OVERDUE'),
      ...mapGroup(grouped.dueThisWeek, 'DUE_THIS_WEEK'),
      ...mapGroup(grouped.dueThisMonth, 'DUE_THIS_MONTH'),
      ...mapGroup(grouped.future, 'FUTURE'),
    ];
  }, [grouped]);

  const paymentMutation = useMutation({
    mutationFn: (values: any) =>
      api.post('/payments', {
        customerId: selectedRecord!.customerId,
        invoiceId: selectedRecord!.id,
        amount: values.amount,
        milestone: values.milestone,
        mode: values.mode,
        transactionRef: values.transactionRef,
        notes: values.notes,
        paymentDate: values.paymentDate?.toISOString(),
      }),
    onSuccess: () => {
      message.success('Payment recorded successfully');
      setPaymentModalVisible(false);
      form.resetFields();
      ['finance-receivables', 'finance-invoices', 'finance-payments', 'customer'].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
    },
    onError: (err) => message.error(errorText(err, 'Failed to record payment.')),
  });

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Receivables'],
      title: 'Accounts Receivable',
      primaryAction: (
        <Tooltip title="Automated email & WhatsApp reminders are coming soon">
          <span>
            <Button
              variant="primary"
              size="compact"
              disabled
              icon={<Mail size={14} strokeWidth={1.75} />}
            >
              Reminders (Coming soon)
            </Button>
          </span>
        </Tooltip>
      ),
    },
    []
  );

  const handleRecordPayment = (record: ReceivableRow) => {
    setSelectedRecord(record);
    form.setFieldsValue({
      amount: record.amount,
      paymentDate: dayjs(),
      milestone: 'FIRST_INSTALLMENT',
      mode: 'NEFT',
    });
    setPaymentModalVisible(true);
  };

  const submitPayment = () => {
    form.validateFields().then((values) => paymentMutation.mutate(values));
  };

  const filteredData = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return rows.filter(
      (m) =>
        inTab(m, activeTab) &&
        (!q ||
          m.customerName.toLowerCase().includes(q) ||
          m.invoiceNumber.toLowerCase().includes(q) ||
          (m.customerCode || '').toLowerCase().includes(q))
    );
  }, [rows, activeTab, searchText]);

  const columns = [
    {
      title: 'Customer',
      dataIndex: 'customerName',
      key: 'customer',
      render: (t: string, r: ReceivableRow) => (
        <CustomerLink name={t} customerCode={r.customerCode} customerId={r.customerId} />
      ),
    },
    {
      title: 'Invoice No.',
      dataIndex: 'invoiceNumber',
      key: 'invoiceNumber',
      render: (t: string, r: ReceivableRow) => (
        <div>
          <span className="font-mono text-[12.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
            {t}
          </span>
          {r.isDraft && <div className="text-[11.5px] text-[#B45309]">Not marked as sent yet</div>}
        </div>
      ),
    },
    {
      title: 'Balance Due',
      dataIndex: 'amount',
      key: 'amount',
      align: 'right' as const,
      render: (val: number) => (
        <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
          ₹{Math.round(val || 0).toLocaleString('en-IN')}
        </span>
      ),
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
      render: (_: unknown, r: ReceivableRow) =>
        r.bucket === 'OVERDUE' ? (
          <StatusBadge status="OVERDUE" label={`Overdue ${r.daysOverdue}d`} />
        ) : r.bucket === 'DUE_THIS_WEEK' ? (
          <StatusBadge status="WARNING" label="Due this week" />
        ) : (
          <StatusBadge status="INFO" label="Upcoming" />
        ),
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: unknown, r: ReceivableRow) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="primary" size="compact" onClick={() => handleRecordPayment(r)}>
            Record Payment
          </Button>
          <Tooltip title="WhatsApp/Email reminders coming soon">
            <span>
              <Button
                variant="ghost"
                size="icon"
                disabled
                aria-label="Reminders coming soon"
                icon={<MessageCircle size={14} strokeWidth={1.5} />}
              />
            </span>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Accounts Receivable
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Track overdue invoices, collect milestone installments, and dispatch reminders
        </p>
      </div>

      <DataTable
        rowSelection={{
          selectedRowKeys,
          onChange: setSelectedRowKeys,
        }}
        columns={columns}
        dataSource={filteredData}
        rowKey="id"
        loading={isLoading}
        pagination={{ pageSize: 15 }}
        emptyTitle="No pending receivables"
        emptyDescription="All issued customer invoices are currently settled."
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search customer or invoice...',
          activeTab,
          onTabChange: setActiveTab,
          tabs: [
            { key: 'ALL', label: 'All' },
            { key: 'OVERDUE', label: 'Overdue' },
            { key: 'DUE_THIS_WEEK', label: 'Due This Week' },
            { key: 'DUE_THIS_MONTH', label: 'Due Later' },
          ].map((tab) => ({ ...tab, count: rows.filter((row) => inTab(row, tab.key)).length })),
          selectedCount: selectedRowKeys.length,
          bulkActions: (
            <Tooltip title="Automated reminders coming soon">
              <span>
                <Button variant="ghost" size="compact" disabled icon={<Mail size={13} />}>
                  Reminders (Coming soon)
                </Button>
              </span>
            </Tooltip>
          ),
        }}
      />

      <Modal
        title={`Record Payment — ${selectedRecord?.customerName || ''} (${selectedRecord?.invoiceNumber || ''})`}
        open={paymentModalVisible}
        onCancel={() => setPaymentModalVisible(false)}
        footer={null}
        width={560}
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false}>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="amount" label="Payment Amount (₹)" rules={[{ required: true, message: 'Enter amount' }]}>
                <InputNumber className="w-full tabular-nums font-semibold" min={1} max={selectedRecord?.amount} />
              </Form.Item>
              <div className="text-[12px] text-[#6E6E73] -mt-2 mb-3 tabular-nums">
                Outstanding: ₹{(selectedRecord?.amount || 0).toLocaleString('en-IN')}
              </div>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="paymentDate" label="Payment Date" rules={[{ required: true, message: 'Select date' }]}>
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="milestone" label="Milestone" rules={[{ required: true }]}>
                <Select>
                  <Option value="BOOKING">Booking Amount</Option>
                  <Option value="FIRST_INSTALLMENT">First Installment</Option>
                  <Option value="SECOND_INSTALLMENT">Second Installment</Option>
                  <Option value="FINAL">Final Payment</Option>
                  <Option value="OTHER">Other</Option>
                </Select>
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="mode" label="Payment Mode" rules={[{ required: true }]}>
                <Select>
                  <Option value="NEFT">NEFT / RTGS</Option>
                  <Option value="UPI">UPI</Option>
                  <Option value="CHEQUE">Cheque</Option>
                  <Option value="CASH">Cash</Option>
                </Select>
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="transactionRef" label="Transaction Reference (Optional)">
            <Input placeholder="UTR, Cheque Number, or Transaction ID" className="font-mono" />
          </Form.Item>

          <Form.Item name="notes" label="Notes">
            <TextArea rows={2} placeholder="Remarks on collection..." />
          </Form.Item>

          <div className="bg-[#EAF3FF] rounded-[8px] px-3.5 py-2.5 flex items-center gap-2 text-[#0062C4] text-[12.5px]">
            <CheckCircle2 size={15} strokeWidth={1.75} className="shrink-0" />
            <span>The customer balance and invoice status update immediately on save.</span>
          </div>

          <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setPaymentModalVisible(false)} disabled={paymentMutation.isPending}>
              Cancel
            </Button>
            <Button variant="primary" loading={paymentMutation.isPending} onClick={submitPayment}>
              Record Payment
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default Receivables;
