import React, { useState } from "react";
import { Modal, Form, Input, message } from "antd";
import { api as backendApi } from "../lib/api";
import { Button } from "./ui/Button";
import { errorText } from '../lib/documents';

interface AddLeadModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AddLeadModal: React.FC<AddLeadModalProps> = ({ visible, onClose, onSuccess }) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);

  const handleFinish = async (values: any) => {
    try {
      setLoading(true);
      await backendApi.post('/leads', values);
      message.success("Lead created successfully");
      form.resetFields();
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      message.error(errorText(err, "Failed to create lead"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      title="Add New Lead"
      open={visible}
      onCancel={onClose}
      footer={null}
      width={540}
      destroyOnHidden
    >
      <Form
        layout="vertical"
        form={form}
        onFinish={handleFinish}
        validateTrigger={['onBlur', 'onSubmit']}
        requiredMark={false}
      >
        <div className="max-h-[62vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="name" label="Full Name" rules={[{ required: true, message: "Name is required" }]}>
              <Input placeholder="Enter customer name" />
            </Form.Item>
            <Form.Item name="phone" label="Phone Number" rules={[{ required: true, message: "Phone is required" }]}>
              <Input placeholder="Enter phone number" className="tabular-nums" />
            </Form.Item>
          </div>
          <Form.Item name="email" label="Email Address" rules={[{ type: 'email', message: 'Enter a valid email address' }]}>
            <Input placeholder="name@example.com" type="email" />
          </Form.Item>
          <Form.Item name="address" label="Street Address">
            <Input.TextArea placeholder="Enter full site address" rows={2} />
          </Form.Item>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
            <Form.Item name="city" label="City">
              <Input placeholder="Enter city" />
            </Form.Item>
            <Form.Item name="pincode" label="Pincode">
              <Input placeholder="Enter pincode" className="tabular-nums" />
            </Form.Item>
          </div>
          <Form.Item name="googleMapsLink" label="Google Maps Link">
            <Input placeholder="https://maps.google.com/..." type="url" />
          </Form.Item>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item name="lat" label="Latitude">
              <Input placeholder="28.7041" type="number" step="any" className="tabular-nums" />
            </Form.Item>
            <Form.Item name="lng" label="Longitude">
              <Input placeholder="77.1025" type="number" step="any" className="tabular-nums" />
            </Form.Item>
          </div>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea placeholder="Optional lead context..." rows={3} />
          </Form.Item>
        </div>

        <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" loading={loading}>
            Create Lead
          </Button>
        </div>
      </Form>
    </Modal>
  );
};
