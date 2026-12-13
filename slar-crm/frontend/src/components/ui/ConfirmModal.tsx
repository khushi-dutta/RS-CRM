import React from 'react';
import { Modal } from 'antd';
import { AlertTriangle } from 'lucide-react';
import { Button } from './Button';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  return (
    <Modal
      open={open}
      onCancel={loading ? undefined : onCancel}
      footer={null}
      width={420}
      closable={!loading}
      centered
    >
      <div className="flex items-start gap-3.5">
        {destructive && (
          <div className="w-9 h-9 rounded-full bg-[#FEECEC] text-[#B91C1C] flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle size={18} strokeWidth={1.75} />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
            {title}
          </h3>
          {description && (
            <div className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1.5 leading-relaxed">
              {description}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 mt-6 pt-3.5 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10">
        <Button variant="secondary" onClick={onCancel} disabled={loading}>
          {cancelLabel}
        </Button>
        <Button
          variant={destructive ? 'destructive-solid' : 'primary'}
          loading={loading}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
};
