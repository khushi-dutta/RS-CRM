import React, { useState, useEffect } from 'react';
import { List } from 'antd';
import { Bell, CheckCheck, Trash2, Clock, Package, User } from 'lucide-react';
import { api } from '../lib/api';
import { useNotificationStore } from '../store/notificationStore';
import { formatDistanceToNow } from 'date-fns';
import { NotificationDemo } from './NotificationDemo';
import { SlideOverDrawer } from './ui/SlideOverDrawer';
import { Button } from './ui/Button';
import { StatusBadge } from './ui/Badge';
import { EmptyState } from './ui/EmptyState';
import '../styles/notifications.css';

interface Notification {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  entityType?: string;
  entityId?: string;
  createdAt: string;
}

interface NotificationPanelProps {
  visible: boolean;
  onClose: () => void;
}

const getNotificationIcon = (type: string) => {
  switch (type) {
    case 'TASK_DUE_SOON':
    case 'TASK_OVERDUE':
    case 'TASK_OVERDUE_ALERT':
      return <Clock size={16} strokeWidth={1.5} className="text-[#B45309]" />;
    case 'TASK_ASSIGNED':
    case 'TASK_COMPLETED':
      return <User size={16} strokeWidth={1.5} className="text-[#0071E3]" />;
    case 'LOW_STOCK':
    case 'LOW_STOCK_SUMMARY':
      return <Package size={16} strokeWidth={1.5} className="text-[#B91C1C]" />;
    default:
      return <Bell size={16} strokeWidth={1.5} className="text-[#6E6E73]" />;
  }
};

export const NotificationPanel: React.FC<NotificationPanelProps> = ({ visible, onClose }) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const { setNotifications: setStoreNotifications } = useNotificationStore();

  const fetchNotifications = async () => {
    try {
      setLoading(true);
      const response = await api.get('/notifications');
      setNotifications(response.data.notifications);
      setUnreadCount(response.data.unreadCount);
      setStoreNotifications(response.data.notifications);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      fetchNotifications();
    }
  }, [visible]);

  const markAsRead = async (id: string) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  };

  const markAllAsRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
    }
  };

  const deleteNotification = async (id: string) => {
    try {
      await api.delete(`/notifications/${id}`);
      const notification = notifications.find((n) => n.id === id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      if (notification && !notification.isRead) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
    } catch (error) {
      console.error('Error deleting notification:', error);
    }
  };

  const handleNotificationClick = (notification: Notification) => {
    if (!notification.isRead) {
      markAsRead(notification.id);
    }
  };

  return (
    <SlideOverDrawer
      open={visible}
      onClose={onClose}
      width={480}
      noPadding
      title="Notifications"
      subtitle={
        unreadCount > 0 ? (
          <span className="tabular-nums">{unreadCount} unread updates</span>
        ) : (
          'All caught up'
        )
      }
      headerExtra={
        unreadCount > 0 ? (
          <Button
            variant="ghost"
            size="compact"
            icon={<CheckCheck size={14} strokeWidth={1.5} />}
            onClick={markAllAsRead}
            className="text-[#0071E3]"
          >
            Mark all read
          </Button>
        ) : null
      }
    >
      <NotificationDemo onRefresh={fetchNotifications} />

      {loading ? (
        <div className="p-6 space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-16 rounded-[8px] skeleton-shimmer" />
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell size={20} strokeWidth={1.5} />}
          title="No notifications yet"
          description="Use the sample controls above to preview real-time alerts."
        />
      ) : (
        <List
          dataSource={notifications}
          renderItem={(notification) => (
            <div
              key={notification.id}
              onClick={() => handleNotificationClick(notification)}
              className={`flex items-start gap-3 px-5 py-3.5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 cursor-pointer hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors ${
                !notification.isRead ? 'bg-[rgba(0,113,227,0.04)]' : ''
              }`}
            >
              <div className="w-9 h-9 rounded-full bg-[#F2F2F7] dark:bg-white/10 flex items-center justify-center shrink-0 mt-0.5">
                {getNotificationIcon(notification.type)}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[13.5px] truncate ${
                      !notification.isRead
                        ? 'font-semibold text-[#1D1D1F] dark:text-white'
                        : 'font-medium text-[#1D1D1F] dark:text-[#F5F5F7]'
                    }`}
                  >
                    {notification.title}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {!notification.isRead && <span className="w-2 h-2 rounded-full bg-[#0071E3]" />}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete notification"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotification(notification.id);
                      }}
                      icon={<Trash2 size={14} strokeWidth={1.5} />}
                    />
                  </div>
                </div>
                <p className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 mb-1.5">
                  {notification.message}
                </p>
                <div className="flex items-center gap-2">
                  <StatusBadge status={notification.type} dot={false} />
                  <span className="text-[11.5px] text-[#86868B] tabular-nums">
                    {formatDistanceToNow(new Date(notification.createdAt), { addSuffix: true })}
                  </span>
                </div>
              </div>
            </div>
          )}
        />
      )}
    </SlideOverDrawer>
  );
};
