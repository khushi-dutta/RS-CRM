import { useEffect, useState } from 'react';
import { Modal, Form, Input, DatePicker, Radio, message } from 'antd';
import { CheckCircle2, XCircle, RefreshCw } from 'lucide-react';
import dayjs from 'dayjs';
import { api } from '../lib/api';
import { errorText } from '../lib/documents';
import { Button } from './ui/Button';

export type VisitOutcome = 'AGREED' | 'FOLLOW_UP' | 'NOT_INTERESTED';

interface Props {
  visit: any | null;
  onClose: () => void;
  onSaved: (outcome: VisitOutcome) => void;
}

export default function VisitOutcomeModal({ visit, onClose, onSaved }: Props) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const outcome: VisitOutcome | undefined = Form.useWatch('outcome', form);

  useEffect(() => {
    if (visit) form.resetFields();
  }, [visit?.id, form]);

  const save = async (values: any) => {
    try {
      setSaving(true);
      await api.post(`/visits/${visit.id}/outcome`, {
        ...values,
        followUpDate: values.followUpDate?.format('YYYY-MM-DD'),
      });
      message.success('Visit outcome saved');
      onSaved(values.outcome);
    } catch (err: any) {
      message.error(errorText(err, 'The outcome was not saved. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Sales Visit Outcome — ${visit?.lead?.name || ''}`}
      open={!!visit}
      onCancel={onClose}
      footer={null}
      width={480}
      forceRender
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={save}
        validateTrigger={['onBlur', 'onSubmit']}
        requiredMark={false}
      >
        <Form.Item
          name="outcome"
          label="Visit Outcome"
          rules={[{ required: true, message: 'Please choose an outcome' }]}
        >
          <Radio.Group className="flex flex-col gap-2 w-full">
            <Radio
              value="AGREED"
              className="m-0 px-3 py-2.5 rounded-[8px] border border-[rgba(0,0,0,0.08)] hover:bg-[#F9FAFB] flex items-center"
            >
              <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#1D1D1F]">
                <CheckCircle2 size={16} strokeWidth={1.5} className="text-[#157F3D]" />
                Customer agreed to proceed
              </span>
            </Radio>
            <Radio
              value="FOLLOW_UP"
              className="m-0 px-3 py-2.5 rounded-[8px] border border-[rgba(0,0,0,0.08)] hover:bg-[#F9FAFB] flex items-center"
            >
              <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#1D1D1F]">
                <RefreshCw size={16} strokeWidth={1.5} className="text-[#0071E3]" />
                Follow-up needed
              </span>
            </Radio>
            <Radio
              value="NOT_INTERESTED"
              className="m-0 px-3 py-2.5 rounded-[8px] border border-[rgba(0,0,0,0.08)] hover:bg-[#F9FAFB] flex items-center"
            >
              <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[#1D1D1F]">
                <XCircle size={16} strokeWidth={1.5} className="text-[#B91C1C]" />
                Not interested
              </span>
            </Radio>
          </Radio.Group>
        </Form.Item>

        {outcome === 'AGREED' && (
          <div className="mb-3.5 px-3.5 py-2.5 rounded-[8px] bg-[#E8F8EE] text-[#157F3D] text-[12.5px]">
            Next, open the lead record to finalize the proposal and close the deal.
          </div>
        )}
        {outcome === 'FOLLOW_UP' && (
          <Form.Item name="followUpDate" label="Follow-up Date" rules={[{ required: true, message: 'Please select a date' }]}>
            <DatePicker className="w-full" disabledDate={(d) => d.isBefore(dayjs(), 'day')} />
          </Form.Item>
        )}
        {outcome === 'NOT_INTERESTED' && (
          <Form.Item name="lostReason" label="Loss Reason" rules={[{ required: true, whitespace: true, message: 'Please provide the reason' }]}>
            <Input placeholder="e.g. Chose a competitor, pricing mismatch" />
          </Form.Item>
        )}
        <Form.Item name="notes" label="Notes (optional)">
          <Input.TextArea rows={3} placeholder="Add visit observations..." />
        </Form.Item>

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={saving}>
            Save Outcome
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
