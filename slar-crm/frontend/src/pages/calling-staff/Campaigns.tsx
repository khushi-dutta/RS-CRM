import React, { useMemo, useState } from 'react';
import { Alert, Form, Input, Select, Table, message } from 'antd';
import { Plus, Upload, Eye } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import {
  useCampaigns,
  useCreateCampaign,
  useTemplates,
  useParseExcel,
  useBulkUploadLeads,
} from '../../api/queries';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { Stepper, StickyStepFooter } from '../../components/ui/Stepper';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { errorText } from '../../lib/documents';

const Campaigns: React.FC = () => {
  const navigate = useNavigate();
  const campaignsQuery = useCampaigns({ limit: 100 });
  const { data: campaignData, isLoading } = campaignsQuery;
  const createCampaign = useCreateCampaign();
  const parseExcel = useParseExcel();
  const bulkUpload = useBulkUploadLeads();
  const { data: templatesData } = useTemplates();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [searchText, setSearchText] = useState('');
  const [statusTab, setStatusTab] = useState('ALL');
  const [form] = Form.useForm();
  const channel = Form.useWatch('type', form);
  // A template made for both channels fits either one
  const fitsChannel = (template: any, type?: string) => !type || template.type === type || template.type === 'BOTH';

  const [parsedData, setParsedData] = useState<any>(null);
  const [mappedContacts, setMappedContacts] = useState<any[]>([]);

  usePageHeader(
    {
      breadcrumbs: ['Calling', 'Campaigns'],
      title: 'Campaigns',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Plus size={15} strokeWidth={1.75} />}
          onClick={() => setDrawerOpen(true)}
        >
          New Campaign
        </Button>
      ),
    },
    []
  );

  const onDrop = async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return;
    try {
      const res = await parseExcel.mutateAsync(acceptedFiles[0]);
      setParsedData(res);
      const mapped = res.parsedData.map((row: any) => {
        const out: any = {};
        Object.keys(row).forEach((k) => {
          const lk = k.toLowerCase();
          if (lk.includes('name')) out.name = row[k];
          if (lk.includes('phone') || lk.includes('mobile')) out.phone = String(row[k]);
          if (lk.includes('email')) out.email = row[k];
        });
        return out;
      });
      const valid = mapped.filter((m: any) => m.name && m.phone);
      setMappedContacts(valid);
      message.success(`Parsed ${res.totalRows} rows, mapped ${valid.length} valid contacts.`);
    } catch (err: any) {
      message.error(errorText(err, 'The file could not be read'));
    }
  };

  const { getRootProps, getInputProps } = useDropzone({
    onDrop,
    accept: { 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'] },
  });

  const handleNext = () => {
    if (currentStep === 0) {
      form.validateFields(['name', 'type', 'templateId']).then(() => setCurrentStep(1), () => undefined);
    } else {
      setCurrentStep((c) => c + 1);
    }
  };

  const handleFinish = async () => {
    try {
      const values = form.getFieldsValue();
      const scheduledAt = values.scheduleType === 'LATER' ? values.scheduledAt?.toISOString() : new Date().toISOString();

      const newCamp = await createCampaign.mutateAsync({
        name: values.name,
        type: values.type,
        templateId: values.templateId,
        scheduledAt: values.scheduleType === 'LATER' ? scheduledAt : null,
      });

      if (mappedContacts.length > 0) {
        const records = mappedContacts.map((m) => ({ ...m, campaignId: newCamp.id, source: 'EXCEL_UPLOAD' }));
        const { inserted, attached } = await bulkUpload.mutateAsync(records);
        const left = records.length - inserted - attached;
        if (left > 0) {
          message.warning(`${left} of ${records.length} contacts were not added: they are leads already, belong to another campaign, or are incomplete.`, 8);
        }
      }

      message.info('Campaign saved as draft. Automated WhatsApp & Email dispatch is coming soon.');
      setDrawerOpen(false);
      setCurrentStep(0);
      form.resetFields();
      setParsedData(null);
      setMappedContacts([]);
    } catch (err: any) {
      message.error(errorText(err, 'Failed to create campaign'));
    }
  };

  const campaigns = useMemo(() => campaignData?.campaigns || [], [campaignData]);
  const filteredCampaigns = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return campaigns.filter((c: any) => {
      const matchQ = !q || c.name?.toLowerCase().includes(q) || c.type?.toLowerCase().includes(q);
      const matchTab = statusTab === 'ALL' || c.status === statusTab;
      return matchQ && matchTab;
    });
  }, [campaigns, searchText, statusTab]);

  const columns = [
    {
      title: 'Campaign Name',
      dataIndex: 'name',
      key: 'name',
      render: (text: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</span>,
    },
    {
      title: 'Channel',
      dataIndex: 'type',
      key: 'type',
      render: (text: string) => <span className="text-[#6E6E73]">{text}</span>,
    },
    {
      title: 'Status',
      key: 'status',
      render: (_: any, r: any) => <StatusBadge status={r.status} />,
    },
    {
      title: 'Started',
      key: 'startedAt',
      render: (_: any, r: any) => (
        <span className="text-[#6E6E73] tabular-nums">
          {r.startedAt && dayjs(r.startedAt).isBefore(dayjs()) ? dayjs(r.startedAt).format('D MMM YYYY, h:mm A') : 'Not started'}
        </span>
      ),
    },
    {
      title: 'Sent',
      dataIndex: 'sent',
      key: 'sent',
      align: 'right' as const,
      render: (text: number) => <span className="tabular-nums font-medium">{text}</span>,
    },
    {
      title: 'Delivered',
      dataIndex: 'delivered',
      key: 'delivered',
      align: 'right' as const,
      render: (text: number) => <span className="tabular-nums font-medium text-[#157F3D]">{text}</span>,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, r: any) => (
        <Button
          variant="ghost"
          size="compact"
          icon={<Eye size={14} strokeWidth={1.5} />}
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/calling-staff/campaigns/${r.id}`);
          }}
        >
          Details
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Campaigns
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Prepare WhatsApp and email campaigns. Sending them is coming soon.
        </p>
      </div>

      <LoadError queries={[campaignsQuery]} message="The campaigns could not be loaded" />

      <DataTable
        columns={columns}
        dataSource={filteredCampaigns}
        rowKey="id"
        loading={isLoading}
        failed={campaignsQuery.isLoadingError}
        onRowClick={(r) => navigate(`/calling-staff/campaigns/${r.id}`)}
        emptyTitle="No campaigns found"
        emptyDescription="Create an outreach campaign to engage uploaded lead lists."
        emptyActionLabel="New Campaign"
        onEmptyAction={() => setDrawerOpen(true)}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search campaigns...',
          activeTab: statusTab,
          onTabChange: setStatusTab,
          tabs: [
            { key: 'ALL', label: 'All', count: campaigns.length },
            { key: 'DRAFT', label: 'Draft', count: campaigns.filter((c: any) => c.status === 'DRAFT').length },
            { key: 'PAUSED', label: 'Paused', count: campaigns.filter((c: any) => c.status === 'PAUSED').length },
            { key: 'RUNNING', label: 'Running', count: campaigns.filter((c: any) => c.status === 'RUNNING').length },
            { key: 'SCHEDULED', label: 'Scheduled', count: campaigns.filter((c: any) => c.status === 'SCHEDULED').length },
            { key: 'COMPLETED', label: 'Completed', count: campaigns.filter((c: any) => c.status === 'COMPLETED').length },
          ],
        }}
      />

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={600}
        title="Create New Campaign"
        subtitle="3-step outreach setup"
        noPadding
        footer={
          <StickyStepFooter
            onBack={() => setCurrentStep((c) => Math.max(0, c - 1))}
            backDisabled={currentStep === 0}
            onNext={currentStep < 2 ? handleNext : handleFinish}
            nextLabel={currentStep < 2 ? 'Continue' : 'Save Draft'}
            nextLoading={createCampaign.isPending || bulkUpload.isPending}
          />
        }
      >
        <div className="p-6 space-y-6">
          <Stepper
            current={currentStep}
            onChange={(step) => step <= currentStep && setCurrentStep(step)}
            steps={[{ title: 'Details' }, { title: 'Contacts' }, { title: 'Schedule' }]}
          />

          <Form
            form={form}
            layout="vertical"
            validateTrigger={['onBlur', 'onSubmit']}
            requiredMark={false}
            initialValues={{ scheduleType: 'DRAFT' }}
          >
            <div className={currentStep === 0 ? 'block' : 'hidden'}>
              <Form.Item name="name" label="Campaign Name" rules={[{ required: true, message: 'Campaign name is required' }]}>
                <Input placeholder="e.g. Summer Solar Offer" />
              </Form.Item>
              <Form.Item name="type" label="Channel" rules={[{ required: true, message: 'Select a channel' }]}>
                <Select
                  placeholder="Select channel"
                  onChange={(type) => {
                    const chosen = templatesData?.find((t: any) => t.id === form.getFieldValue('templateId'));
                    if (chosen && !fitsChannel(chosen, type)) form.setFieldsValue({ templateId: undefined });
                  }}
                >
                  <Select.Option value="WHATSAPP">WhatsApp</Select.Option>
                  <Select.Option value="EMAIL">Email</Select.Option>
                  <Select.Option value="BOTH">Both</Select.Option>
                </Select>
              </Form.Item>
              <Form.Item name="templateId" label="Message Template" rules={[{ required: true, message: 'Select a template' }]}>
                <Select
                  placeholder={channel ? 'Choose template' : 'Choose the channel first'}
                  disabled={!channel}
                  notFoundContent="No template for this channel yet. Create one under Templates."
                >
                  {templatesData?.filter((t: any) => fitsChannel(t, channel)).map((t: any) => (
                    <Select.Option key={t.id} value={t.id}>
                      {t.name} ({t.type})
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
            </div>

            <div className={currentStep === 1 ? 'block' : 'hidden'}>
              <div
                {...getRootProps()}
                className="border border-dashed border-[rgba(0,0,0,0.16)] rounded-[12px] p-8 text-center cursor-pointer hover:border-[#0071E3] transition-colors bg-[#F9FAFB] dark:bg-white/5 mb-5"
              >
                <input {...getInputProps()} />
                <div className="w-10 h-10 rounded-full bg-[#EAF3FF] text-[#0071E3] flex items-center justify-center mx-auto mb-3">
                  <Upload size={18} strokeWidth={1.5} />
                </div>
                <p className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                  Click or drag Excel file (.xlsx) to upload contacts
                </p>
                <p className="text-[12px] text-[#86868B] mt-1 mb-0">
                  Automatically maps Name, Phone, and Email columns.
                </p>
              </div>

              {parsedData && (
                <div>
                  <div className="text-[12.5px] font-semibold text-[#1D1D1F] mb-2 tabular-nums">
                    Preview (First 5 rows) — {mappedContacts.length} valid mapped contacts
                  </div>
                  <Table
                    dataSource={parsedData.previewRows.map((r: any, i: number) => ({ ...r, key: i }))}
                    columns={parsedData.headers.map((h: string) => ({ title: h, dataIndex: h, key: h }))}
                    pagination={false}
                    size="small"
                    scroll={{ x: true, y: 260 }}
                  />
                </div>
              )}
            </div>

            <div className={currentStep === 2 ? 'block' : 'hidden'}>
              <Alert
                type="info"
                showIcon
                className="mb-4"
                message="Automated Email & WhatsApp sending is coming soon"
                description="Campaign drafts and uploaded contact lists are saved to the database. Background sending workers will be enabled in a future release."
              />
              <Form.Item name="scheduleType" label="Delivery Status">
                <Select disabled>
                  <Select.Option value="DRAFT">Save as Draft (Automated Dispatch Coming Soon)</Select.Option>
                </Select>
              </Form.Item>
            </div>
          </Form>
        </div>
      </SlideOverDrawer>
    </div>
  );
};

export default Campaigns;
