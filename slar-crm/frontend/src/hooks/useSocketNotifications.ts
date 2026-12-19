import { useEffect } from 'react';
import { io, Socket } from 'socket.io-client';
import { notification as antdNotification } from 'antd';
import { useAuthStore } from '../store/authStore';
import { useNotificationStore, AppNotification } from '../store/notificationStore';
import { useQueryClient } from '@tanstack/react-query';

let socket: Socket | null = null;

export function useSocketNotifications() {
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);
  const addNotification = useNotificationStore((s) => s.addNotification);
  const loadNotifications = useNotificationStore((s) => s.load);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!user?.id || !accessToken) return;

    socket = io(import.meta.env.VITE_API_URL?.replace('/api', '') || 'http://localhost:4000', {
      transports: ['websocket'],
      auth: { token: accessToken },
    });

    socket.on('notification', (payload: AppNotification) => {
      addNotification(payload);

      // Show antd toast
      antdNotification.open({
        message: payload.title,
        description: payload.message,
        placement: 'topRight',
        duration: 5,
      });
    });

    // Notifications saved together (a deal closed, parts dispatched): reload the list once they are stored
    let reloadTimer: ReturnType<typeof setTimeout> | undefined;
    socket.on('notifications_changed', (data: { items?: { title: string; message: string }[] }) => {
      for (const item of (data?.items ?? []).slice(0, 3)) {
        antdNotification.open({ message: item.title, description: item.message, placement: 'topRight', duration: 5 });
      }
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(() => void loadNotifications().catch(() => undefined), 1000);
    });

    // In case the connection dropped for a while, the list is also refreshed every two minutes
    const poll = setInterval(() => void loadNotifications().catch(() => undefined), 120_000);

    socket.on('escalation_triggered', (data: any) => {
      // High-priority alert
      antdNotification.error({
        message: 'Task Escalated!',
        description: `A task has been escalated to level ${data.escalation?.escalationLevel || 1}. Reason: ${data.escalation?.reason}`,
        placement: 'topRight',
        duration: 0, // Doesn't close automatically
      });
    });

    // Global real-time data sync listener
    socket.on('entity_updated', (data: { entityType: string; entityId: string }) => {
      if (data.entityType === 'CUSTOMER') {
        queryClient.invalidateQueries({ queryKey: ['customer', data.entityId] });
        queryClient.invalidateQueries({ queryKey: ['customers'] });
      } else if (data.entityType === 'LEAD') {
        queryClient.invalidateQueries({ queryKey: ['lead', data.entityId] });
        queryClient.invalidateQueries({ queryKey: ['leads'] });
      }
    });

    return () => {
      clearTimeout(reloadTimer);
      clearInterval(poll);
      socket?.disconnect();
      socket = null;
    };
  }, [user?.id, accessToken, queryClient, addNotification, loadNotifications]);
}
