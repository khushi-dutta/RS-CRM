import React from 'react';
import { Modal, Typography } from 'antd';
import { ShieldAlert } from 'lucide-react';
import { Button } from './ui/Button';

export interface TemporaryPassword {
  name: string;
  email: string;
  password: string;
}

const TemporaryPasswordModal: React.FC<{ account: TemporaryPassword | null; onClose: () => void }> = ({
  account,
  onClose,
}) => (
  <Modal
    title={`Temporary Credentials — ${account?.name ?? ''}`}
    open={!!account}
    onCancel={onClose}
    maskClosable={false}
    keyboard={false}
    destroyOnHidden
    width={440}
    footer={null}
  >
    {account && (
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-[8px] bg-[#FEF6E7] text-[#B45309] text-[12.5px]">
          <ShieldAlert size={16} strokeWidth={1.75} className="shrink-0 mt-0.5" />
          <span>This password is displayed once and is not sent automatically. Share it securely with the user.</span>
        </div>

        <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3.5 border border-[rgba(0,0,0,0.07)] dark:border-white/10 space-y-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
              Email Address
            </div>
            <Typography.Text copyable className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
              {account.email}
            </Typography.Text>
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
              Temporary Password
            </div>
            <Typography.Text copyable className="font-mono text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums">
              {account.password}
            </Typography.Text>
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Button variant="primary" onClick={onClose}>
            Done, Credentials Saved
          </Button>
        </div>
      </div>
    )}
  </Modal>
);

export default TemporaryPasswordModal;
