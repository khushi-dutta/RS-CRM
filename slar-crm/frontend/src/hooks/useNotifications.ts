import { useEffect } from 'react';
import { message } from 'antd';
import { errorText } from '../lib/documents';
import { useNotificationStore } from '../store/notificationStore';

/** The shared notifications with their actions; a failed action tells the user. */
export function useNotifications() {
  const { notifications, unreadCount, load, markAsRead, markAllAsRead, remove } = useNotificationStore();

  const orTell = (action: Promise<void>, fallback: string) => action.catch((err) => message.error(errorText(err, fallback)));

  return {
    notifications,
    unreadCount,
    load,
    markAsRead: (id: string) => orTell(markAsRead(id), 'Could not mark the notification as read.'),
    markAllAsRead: () => orTell(markAllAsRead(), 'Could not mark the notifications as read.'),
    remove: (id: string) => orTell(remove(id), 'Could not delete the notification.'),
  };
}

/** Loads the latest notifications when a screen opens. */
export function useLoadNotifications(pageSize: number) {
  const load = useNotificationStore((s) => s.load);
  useEffect(() => {
    load(pageSize).catch((err) => console.error('Error fetching notifications:', err));
  }, [load, pageSize]);
}
