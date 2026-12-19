import React from 'react';
import { Modal, Form, Input, DatePicker, Radio, Select, message } from 'antd';
import { Calendar, Ban, PhoneMissed, AlertTriangle, ThumbsUp, CheckCircle2 } from 'lucide-react';
import { useAddCallLog, useConvertLead, useSalespeople, useZones } from '../api/queries';
import { Button } from './ui/Button';
import { errorText } from '../lib/documents';
import { futureOnly, notInThePast } from '../lib/schedule';

interface CallLogModalProps {
  visible: boolean;
  onClose: () => void;
  rawLead: any;
  initialDisposition?: string;
}

const { TextArea } = Input;

const DISPOSITIONS = [
  { value: 'FOLLOW_UP', label: 'Follow Up Later', icon: Calendar, iconColor: 'text-[#0071E3]' },
  { value: 'INTERESTED', label: 'Interested', icon: ThumbsUp, iconColor: 'text-[#157F3D]' },
  { value: 'CONVERT', label: 'Convert to Sales Lead', icon: CheckCircle2, iconColor: 'text-[#0071E3]' },
  { value: 'NOT_INTERESTED', label: 'Not Interested', icon: Ban, iconColor: 'text-[#B91C1C]' },
  { value: 'CALL_NOT_RECEIVED', label: 'Call Not Received / Busy', icon: PhoneMissed, iconColor: 'text-[#B45309]' },
  { value: 'WRONG_NUMBER', label: 'Invalid / Wrong Number', icon: AlertTriangle, iconColor: 'text-[#6E6E73]' },
];

export const CallLogModal: React.FC<CallLogModalProps> = ({ visible, onClose, rawLead, initialDisposition }) => {
  const [form] = Form.useForm();
  const disposition = Form.useWatch('disposition', form);
  const converting = disposition === 'CONVERT';

  const { data: salespeople, isError: salespeopleFailed } = useSalespeople(converting);
  const { data: zones, isError: zonesFailed } = useZones(converting);
  const eligible = (salespeople || []).filter((u) => (u.dealerId || null) === (rawLead?.dealerId || null));

  const addCallLog = useAddCallLog();
  const convertLead = useConvertLead();
  const saving = addCallLog.isPending || convertLead.isPending;

  const handleFinish = async () => {
    try {
      const values = await form.validateFields();

      if (values.disposition === 'CONVERT') {
        await convertLead.mutateAsync({
          id: rawLead.id,
          data: {
            assignedSalesperson: values.assignedSalesperson,
            zoneId: values.zoneId,
            notes: values.notes,
          },
        });
        message.success('Lead converted and assigned');
      } else {
        await addCallLog.mutateAsync({
          id: rawLead.id,
          data: {
            callType: 'OUTBOUND',
            disposition: values.disposition,
            notes: values.notes,
            followUpAt: values.followUpAt?.toISOString(),
          },
        });
        message.success('Call log saved');
      }
      onClose();
      form.resetFields();
    } catch (err: any) {
      if (err.errorFields) return;
      message.error(errorText(err, 'The call log was not saved'));
    }
  };

  return (
    <Modal
      title={`Log Call — ${rawLead?.name || ''}`}
      open={visible}
      onCancel={onClose}
      footer={null}
      width={560}
    >
      <Form
        form={form}
        layout="vertical"
        validateTrigger={['onBlur', 'onSubmit']}
        requiredMark={false}
        initialValues={{ disposition: initialDisposition }}
      >
        <Form.Item name="disposition" label="Call Outcome" rules={[{ required: true, message: 'Select an outcome' }]}>
          <Radio.Group className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
            {DISPOSITIONS.map((d) => {
              const Icon = d.icon;
              return (
                <Radio
                  key={d.value}
                  value={d.value}
                  className="m-0 px-3 py-2 rounded-[8px] border border-[rgba(0,0,0,0.08)] dark:border-white/10 hover:bg-[#F9FAFB] dark:hover:bg-white/5 flex items-center"
                >
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                    <Icon size={15} strokeWidth={1.5} className={d.iconColor} />
                    {d.label}
                  </span>
                </Radio>
              );
            })}
          </Radio.Group>
        </Form.Item>

        {disposition === 'FOLLOW_UP' && (
          <Form.Item name="followUpAt" label="Schedule Follow-Up" rules={[{ required: true, message: 'Select date and time' }, notInThePast]}>
            <DatePicker showTime={{ format: 'HH:mm' }} format="DD MMM YYYY, HH:mm" className="w-full" {...futureOnly} />
          </Form.Item>
        )}

        {converting && (
          <div className="space-y-0">
            <div className="bg-[#EAF3FF] text-[#0062C4] px-3.5 py-2.5 rounded-[8px] mb-3.5 text-[12.5px]">
              Converts this raw lead into an active sales lead and assigns it to the selected representative.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <Form.Item
                name="assignedSalesperson"
                label="Salesperson"
                rules={[{ required: true, message: 'Please choose a salesperson' }]}
                help={salespeopleFailed ? 'The salespeople could not be loaded' : undefined}
                validateStatus={salespeopleFailed ? 'error' : undefined}
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Assign salesperson"
                  notFoundContent="No active salesperson for this lead"
                  options={eligible.map((u) => ({ value: u.id, label: u.name }))}
                  onChange={(id) => {
                    const zoneId = eligible.find((u) => u.id === id)?.zoneId;
                    if (zoneId && !form.getFieldValue('zoneId')) form.setFieldsValue({ zoneId });
                  }}
                />
              </Form.Item>
              <Form.Item
                name="zoneId"
                label="Territory Zone"
                rules={[{ required: true, message: 'Please choose a zone' }]}
                help={zonesFailed ? 'The zones could not be loaded' : undefined}
                validateStatus={zonesFailed ? 'error' : undefined}
              >
                <Select
                  showSearch
                  optionFilterProp="label"
                  placeholder="Select zone"
                  options={(zones || []).map((z) => ({ value: z.id, label: z.city ? `${z.name} (${z.city})` : z.name }))}
                />
              </Form.Item>
            </div>
          </div>
        )}

        <Form.Item name="notes" label="Call Notes" rules={[{ required: true, message: 'Please enter conversation notes' }]}>
          <TextArea rows={3} placeholder="Enter details of the conversation..." />
        </Form.Item>

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={handleFinish}>
            {converting ? 'Convert Lead' : 'Save Call Log'}
          </Button>
        </div>
      </Form>
    </Modal>
  );
};
