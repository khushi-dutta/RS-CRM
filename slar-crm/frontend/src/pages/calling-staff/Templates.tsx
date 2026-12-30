import React, { useMemo, useState } from 'react';
import { Form, Input, Select, message, Popconfirm } from 'antd';
import { Plus, Edit, Trash2 } from 'lucide-react';
import { TemplateRichText } from './TemplateRichText';
import { sanitizeTemplateHtml } from './template-html';
import { useTemplates, useCreateTemplate, useUpdateTemplate, useDeleteTemplate } from '../../api/queries';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { errorText } from '../../lib/documents';

const { TextArea } = Input;

const Templates: React.FC = () => {
  const templatesQuery = useTemplates();
  const { data: templates = [], isLoading } = templatesQuery;
  const createTemplate = useCreateTemplate();
  const updateTemplate = useUpdateTemplate();
  const deleteTemplate = useDeleteTemplate();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [channelTab, setChannelTab] = useState('ALL');
  const [form] = Form.useForm();

  const [previewBody, setPreviewBody] = useState('');
  const [templateType, setTemplateType] = useState('WHATSAPP');

  const openDrawer = (record?: any) => {
    if (record) {
      setEditingId(record.id);
      const body = record.type === 'WHATSAPP' ? record.body : sanitizeTemplateHtml(record.body);
      form.setFieldsValue({
        name: record.name,
        type: record.type,
        subject: record.subject,
        body,
        variables: record.variables,
      });
      setPreviewBody(body);
      setTemplateType(record.type);
    } else {
      setEditingId(null);
      form.resetFields();
      form.setFieldsValue({ type: 'WHATSAPP', variables: ['name', 'dealerName'] });
      setPreviewBody('');
      setTemplateType('WHATSAPP');
    }
    setDrawerOpen(true);
  };

  usePageHeader(
    {
      breadcrumbs: ['Calling', 'Templates'],
      title: 'Message Templates',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Plus size={15} strokeWidth={1.75} />}
          onClick={() => openDrawer()}
        >
          New Template
        </Button>
      ),
    },
    []
  );

  const handleSave = async () => {
    try {
      const values = await form.validateFields();
      if (values.type !== 'WHATSAPP') values.body = sanitizeTemplateHtml(values.body);
      if (editingId) {
        await updateTemplate.mutateAsync({ id: editingId, data: values });
        message.success('Template updated');
      } else {
        await createTemplate.mutateAsync(values);
        message.success('Template created');
      }
      setDrawerOpen(false);
    } catch (err: any) {
      if (err.errorFields) return;
      message.error(errorText(err, 'Failed to save template'));
    }
  };

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return templates.filter((t: any) => {
      const matchQ = !q || t.name?.toLowerCase().includes(q) || t.subject?.toLowerCase().includes(q);
      const matchTab = channelTab === 'ALL' || t.type === channelTab;
      return matchQ && matchTab;
    });
  }, [templates, searchText, channelTab]);

  const columns = [
    {
      title: 'Template Name',
      dataIndex: 'name',
      key: 'name',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    {
      title: 'Channel',
      dataIndex: 'type',
      key: 'type',
      render: (t: string) => <StatusBadge status={t === 'WHATSAPP' ? 'ACTIVE' : t === 'EMAIL' ? 'SENT' : 'WARNING'} label={t} />,
    },
    {
      title: 'Subject',
      dataIndex: 'subject',
      key: 'subject',
      render: (val: string) => <span className="text-[#6E6E73]">{val || '—'}</span>,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, r: any) => (
        <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="ghost" size="icon" aria-label="Edit template" icon={<Edit size={14} strokeWidth={1.5} />} onClick={() => openDrawer(r)} />
          <Popconfirm
            title="Delete this template?"
            onConfirm={async () => {
              try {
                await deleteTemplate.mutateAsync(r.id);
                message.success('Template deleted');
              } catch (err: any) {
                message.error(errorText(err, 'Failed to delete template'));
              }
            }}
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete template"
              icon={<Trash2 size={14} strokeWidth={1.5} className="text-[#B91C1C]" />}
              loading={deleteTemplate.isPending && r.id === deleteTemplate.variables}
            />
          </Popconfirm>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Template Builder
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Create reusable WhatsApp and Email templates with dynamic personalization variables
        </p>
      </div>

      <LoadError queries={[templatesQuery]} message="The templates could not be loaded" />

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey="id"
        loading={isLoading}
        failed={templatesQuery.isLoadingError}
        onRowClick={(r) => openDrawer(r)}
        emptyTitle="No templates yet"
        emptyDescription="Create your first message template for outbound campaigns."
        emptyActionLabel="New Template"
        onEmptyAction={() => openDrawer()}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search templates...',
          activeTab: channelTab,
          onTabChange: setChannelTab,
          tabs: [
            { key: 'ALL', label: 'All', count: templates.length },
            { key: 'WHATSAPP', label: 'WhatsApp', count: templates.filter((t: any) => t.type === 'WHATSAPP').length },
            { key: 'EMAIL', label: 'Email', count: templates.filter((t: any) => t.type === 'EMAIL').length },
          ],
        }}
      />

      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={680}
        title={editingId ? 'Edit Template' : 'Create Template'}
        subtitle="Configure message content and preview variables"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleSave}
              loading={createTemplate.isPending || updateTemplate.isPending}
            >
              Save Template
            </Button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <Form
              form={form}
              layout="vertical"
              requiredMark={false}
              onValuesChange={(_, all) => {
                setPreviewBody(all.body || '');
                if (all.type) setTemplateType(all.type);
              }}
            >
              <Form.Item name="name" label="Template Name" rules={[{ required: true, message: 'Name is required' }]}>
                <Input placeholder="e.g. Welcome Message" />
              </Form.Item>
              <Form.Item name="type" label="Channel" rules={[{ required: true }]}>
                <Select>
                  <Select.Option value="WHATSAPP">WhatsApp</Select.Option>
                  <Select.Option value="EMAIL">Email</Select.Option>
                  <Select.Option value="BOTH">Both</Select.Option>
                </Select>
              </Form.Item>

              {templateType !== 'WHATSAPP' && (
                <Form.Item name="subject" label="Email Subject">
                  <Input placeholder="Subject line" />
                </Form.Item>
              )}

              <Form.Item name="variables" label="Available Variables">
                <Select mode="tags" placeholder="e.g. name, date" />
              </Form.Item>

              <Form.Item name="body" label="Message Body" rules={[{ required: true, message: 'Message body is required' }]}>
                {templateType === 'EMAIL' || templateType === 'BOTH' ? (
                  <TemplateRichText />
                ) : (
                  <TextArea rows={7} placeholder="Hello {{name}}, your appointment is at {{time}}..." />
                )}
              </Form.Item>
            </Form>
          </div>

          <div className="bg-[#F9FAFB] dark:bg-white/5 p-4 rounded-[12px] border border-[rgba(0,0,0,0.07)] dark:border-white/10 flex flex-col">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-3">
              Live Preview
            </div>
            <div className="p-4 bg-white dark:bg-[#1C1C1E] rounded-[8px] border border-[rgba(0,0,0,0.06)] flex-1 text-[13.5px] leading-relaxed">
              {templateType === 'WHATSAPP' ? (
                <div className="whitespace-pre-wrap">
                  {previewBody || 'Preview appears here as you type...'}
                </div>
              ) : (
                <div
                  dangerouslySetInnerHTML={{
                    __html: sanitizeTemplateHtml(
                      previewBody.replace(
                        /{{(.*?)}}/g,
                        (_match, varName: string) => {
                          const escaped = varName
                            .replace(/&/g, '&amp;')
                            .replace(/</g, '&lt;')
                            .replace(/>/g, '&gt;')
                            .replace(/"/g, '&quot;');
                          return `<span class="rounded bg-[#FEF6E7] px-1 text-[#B45309]">{{${escaped}}}</span>`;
                        }
                      )
                    ),
                  }}
                />
              )}
            </div>
            <div className="mt-3 px-3 py-2 bg-[#EAF3FF] text-[#0062C4] text-[12px] rounded-[8px]">
              Use <code>{'{{variableName}}'}</code> syntax to insert dynamic fields.
            </div>
          </div>
        </div>
      </SlideOverDrawer>
    </div>
  );
};

export default Templates;
