import React, { useState } from 'react';
import { message, Popconfirm } from 'antd';
import { Bell, Plus, Trash2, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { Button } from './ui/Button';

interface NotificationDemoProps {
  onRefresh?: () => void;
}

export const NotificationDemo: React.FC<NotificationDemoProps> = ({ onRefresh }) => {
  const [loading, setLoading] = useState(false);
  const [clearLoading, setClearLoading] = useState(false);

  const createDemoNotifications = async () => {
    try {
      setLoading(true);
      await api.post('/notifications/demo');
      message.success('Sample notifications generated');
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error creating demo notifications:', error);
      message.error('Failed to create demo notifications');
    } finally {
      setLoading(false);
    }
  };

  const clearNotifications = async () => {
    try {
      setClearLoading(true);
      await api.delete('/notifications/clear');
      message.success('All notifications cleared');
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error clearing notifications:', error);
      message.error('Failed to clear notifications');
    } finally {
      setClearLoading(false);
    }
  };

  const createTestNotification = async () => {
    try {
      await api.post('/notifications/test', {
        type: 'TEST',
        title: 'Test Notification',
        message: `Test notification created at ${new Date().toLocaleTimeString()}`,
      });
      message.success('Test notification created');
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error creating test notification:', error);
      message.error('Failed to create test notification');
    }
  };

  return (
    <div className="bg-[#F9FAFB] dark:bg-white/5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 px-5 py-3.5">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
          <Bell size={13} strokeWidth={1.75} />
          <span>Notification Sandbox</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="compact"
          icon={<Plus size={14} strokeWidth={1.5} />}
          loading={loading}
          onClick={createDemoNotifications}
        >
          Sample Alerts
        </Button>

        <Button
          variant="secondary"
          size="compact"
          icon={<RefreshCw size={14} strokeWidth={1.5} />}
          onClick={createTestNotification}
        >
          Send Test
        </Button>

        <Popconfirm
          title="Clear all notifications?"
          description="This will permanently delete all your notifications."
          onConfirm={clearNotifications}
          okText="Clear All"
          cancelText="Cancel"
          okButtonProps={{ danger: true }}
        >
          <Button
            variant="destructive"
            size="compact"
            icon={<Trash2 size={14} strokeWidth={1.5} />}
            loading={clearLoading}
          >
            Clear All
          </Button>
        </Popconfirm>
      </div>
    </div>
  );
};
