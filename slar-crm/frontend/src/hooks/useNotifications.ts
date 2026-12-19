import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { message } from 'antd';
import { errorText } from '../lib/documents';
import { notificationLink } from '../lib/notificationLink';
import { useAuthStore } from '../store/authStore';
import { AppNotification, useNotificationStore } from '../store/notificationStore';

/** The shared notifications with their actions; a failed action tells the user. */
export function useNotifications() {
  const { notifications, unreadCount, total, pageSize, load, markAsRead, markAllAsRead, remove } = useNotificationStore();
  const role = useAuthStore((s) => s.user?.role);
  const navigate = useNavigate();
  const [loadingMore, setLoadingMore] = useState(false);

  const orTell = (action: Promise<void>, fallback: string) => action.catch((err) => message.error(errorText(err, fallback)));

  return {
    notifications,
    unreadCount,
    load,
    hasMore: total > notifications.length,
    loadingMore,
    loadMore: () => {
      setLoadingMore(true);
      return orTell(load(pageSize + 50), 'The older notifications could not be loaded.').then(() => setLoadingMore(false));
    },
    /** Marks it as read and goes to the record it is about. Returns whether there was one to open. */
    open: (n: AppNotification) => {
      void orTell(markAsRead(n.id), 'Could not mark the notification as read.');
      const link = notificationLink(n, role);
      if (link) navigate(link);
      return !!link;
    },
    markAsRead: (id: string) => orTell(markAsRead(id), 'Could not mark the notification as read.'),
    markAllAsRead: () => orTell(markAllAsRead(), 'Could not mark the notifications as read.'),
    remove: (id: string) => orTell(remove(id), 'Could not delete the notification.'),
  };
}

/** Loads the latest notifications when a screen opens. `failed` holds the error while they could not be loaded. */
export function useLoadNotifications(pageSize: number) {
  const load = useNotificationStore((s) => s.load);
  const [failed, setFailed] = useState<unknown>(null);
  const retry = useCallback(
    () =>
      load(pageSize).then(
        () => setFailed(null),
        (err) => setFailed(err)
      ),
    [load, pageSize]
  );
  useEffect(() => {
    void retry();
  }, [retry]);
  return { failed, retry };
}
