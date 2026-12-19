import React from 'react';
import { Form, Input, Modal, message } from 'antd';
import { useCreateRawLead } from '../api/queries';
import { errorText } from '../lib/documents';
import { Button } from './ui/Button';

interface AddRawLeadModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}

/** Adds one contact to the calling queue by hand. */
export const AddRawLeadModal: React.FC<AddRawLeadModalProps> = ({ open, onClose, onAdded }) => {
  const [form] = Form.useForm();
  const createRawLead = useCreateRawLead();

  const save = async (values: Record<string, string | undefined>) => {
    // Empty boxes are left out, and spaces around the text are not saved
    const data = Object.fromEntries(
      Object.entries(values)
        .map(([key, value]) => [key, value?.trim()])
        .filter(([, value]) => value)
    );
    try {
      await createRawLead.mutateAsync(data);
      message.success('Raw lead added');
      onAdded();
      onClose();
    } catch (err) {
      message.error(errorText(err, 'The raw lead could not be added'));
    }
  };

  return (
    <Modal title="Add Raw Lead" open={open} onCancel={onClose} footer={null} width={480} destroyOnHidden>
      <Form form={form} layout="vertical" requiredMark={false} preserve={false} onFinish={save}>
        <Form.Item name="name" label="Full Name" rules={[{ required: true, whitespace: true, message: 'Name is required' }]}>
          <Input placeholder="Enter contact name" autoFocus />
        </Form.Item>
        <Form.Item
          name="phone"
          label="Phone Number"
          validateTrigger="onBlur"
          rules={[
            { required: true, whitespace: true, message: 'Phone is required' },
            {
              validator: (_, value) =>
                !value?.trim() || /^\+?\d{10,13}$/.test(value.replace(/[\s\-()]/g, ''))
                  ? Promise.resolve()
                  : Promise.reject(new Error('Enter a phone number of 10 to 13 digits')),
            },
          ]}
        >
          <Input placeholder="Enter phone number" type="tel" className="tabular-nums" />
        </Form.Item>
        <Form.Item
          name="email"
          label="Email Address (optional)"
          validateTrigger="onBlur"
          rules={[{ type: 'email', message: 'Enter a valid email address' }]}
        >
          <Input placeholder="name@example.com" type="email" />
        </Form.Item>
        <Form.Item name="address" label="Address (optional)">
          <Input placeholder="Enter address" />
        </Form.Item>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <Form.Item name="city" label="City (optional)">
            <Input placeholder="Enter city" />
          </Form.Item>
          <Form.Item name="pincode" label="Pincode (optional)">
            <Input placeholder="Enter pincode" inputMode="numeric" className="tabular-nums" />
          </Form.Item>
        </div>

        <div className="flex justify-end gap-2 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={createRawLead.isPending}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={createRawLead.isPending}>
            Add Raw Lead
          </Button>
        </div>
      </Form>
    </Modal>
  );
};
