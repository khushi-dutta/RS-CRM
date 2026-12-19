import React, { useState } from 'react';
import { Form, Input, Modal, Alert, message } from 'antd';
import { KeyRound } from 'lucide-react';
import { api, signOut } from '../lib/api';
import { errorText } from '../lib/documents';
import { useAuthStore } from '../store/authStore';
import { Button } from './ui/Button';

interface ChangePasswordModalProps {
  open: boolean;
  forced?: boolean;
  onClose?: () => void;
}

export const ChangePasswordModal: React.FC<ChangePasswordModalProps> = ({
  open,
  forced = false,
  onClose,
}) => {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setTokens = useAuthStore((s) => s.setTokens);
  const logout = () => void signOut();

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      setError(null);
      const { data } = await api.post('/auth/change-password', {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      setTokens(data.accessToken, data.refreshToken, data.user);
      form.resetFields();
      message.success('Password updated');
      onClose?.();
    } catch (err: any) {
      if (err?.errorFields) return;
      setError(errorText(err, 'Failed to change password'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={
        <span className="inline-flex items-center gap-2">
          <KeyRound size={16} strokeWidth={1.75} className="text-[#0071E3]" />
          <span>{forced ? 'Change Temporary Password' : 'Change Password'}</span>
        </span>
      }
      closable={!forced}
      maskClosable={!forced}
      keyboard={!forced}
      destroyOnHidden
      footer={null}
      onCancel={forced ? undefined : onClose}
      width={440}
    >
      {forced && (
        <Alert
          type="warning"
          showIcon
          className="mb-4 rounded-[8px]"
          message="Password update required"
          description="You signed in with a temporary password. Choose a new password to continue."
        />
      )}

      <Form form={form} layout="vertical" requiredMark={false}>
        <Form.Item
          name="currentPassword"
          label={forced ? 'Temporary / Current Password' : 'Current Password'}
          rules={[{ required: true, message: 'Enter your current password' }]}
        >
          <Input.Password placeholder="Current password" autoComplete="current-password" />
        </Form.Item>

        <Form.Item
          name="newPassword"
          label="New Password"
          rules={[
            { required: true, message: 'Enter a new password' },
            { min: 8, message: 'Must be at least 8 characters' },
            {
              validator: (_, val) => {
                if (!val) return Promise.resolve();
                if (!/[A-Za-z]/.test(val) || !/[0-9]/.test(val)) {
                  return Promise.reject(new Error('Include at least one letter and one number'));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <Input.Password placeholder="At least 8 characters (letters + numbers)" autoComplete="new-password" />
        </Form.Item>

        <Form.Item
          name="confirmPassword"
          label="Confirm New Password"
          dependencies={['newPassword']}
          rules={[
            { required: true, message: 'Confirm your new password' },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue('newPassword') === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error('Passwords do not match'));
              },
            }),
          ]}
        >
          <Input.Password placeholder="Repeat new password" autoComplete="new-password" />
        </Form.Item>
      </Form>

      {error && <Alert type="error" showIcon message={error} className="mb-3 rounded-[8px]" />}

      <div className="flex justify-between items-center gap-2 pt-3 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
        {forced ? (
          <Button variant="ghost" onClick={logout} disabled={saving}>
            Sign Out
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          {!forced && (
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
          )}
          <Button variant="primary" loading={saving} onClick={handleSubmit}>
            Update Password
          </Button>
        </div>
      </div>
    </Modal>
  );
};
