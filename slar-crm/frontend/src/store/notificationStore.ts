import { create } from 'zustand';
import { api } from '../lib/api';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  entityType?: string;
  entityId?: string;
  isRead: boolean;
  createdAt: string;
}

interface NotificationState {
  notifications: AppNotification[];
  /** All unread notifications on the server, not only those in the list */
  unreadCount: number;
  /** How many there are on the server, and how many of them are asked for */
  total: number;
  pageSize: number;
  addNotification: (n: AppNotification) => void;
  /** Loads the latest notifications from the server. A refresh keeps the length the list has. */
  load: (pageSize?: number) => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** One list for the bell, the panel and the page. A change shows only after the server has saved it. */
export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  total: 0,
  pageSize: 30,

  addNotification: (n) => {
    // A refresh may have brought it already
    if (get().notifications.some((known) => known.id === n.id)) return;
    set((state) => ({
      notifications: [n, ...state.notifications],
      total: state.total + 1,
      unreadCount: state.unreadCount + (n.isRead ? 0 : 1),
    }));
  },

  load: async (wanted) => {
    const pageSize = Math.max(wanted ?? 0, get().pageSize);
    const { data } = await api.get('/notifications', { params: { pageSize } });
    set({ notifications: data.notifications, unreadCount: data.unreadCount, total: data.pagination.total, pageSize });
  },

  markAsRead: async (id) => {
    if (get().notifications.find((n) => n.id === id)?.isRead) return;
    await api.patch(`/notifications/${id}/read`);
    set((state) => {
      // Two quick clicks count once
      const wasUnread = state.notifications.some((n) => n.id === id && !n.isRead);
      return {
        notifications: state.notifications.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
        unreadCount: Math.max(0, state.unreadCount - (wasUnread ? 1 : 0)),
      };
    });
  },

  markAllAsRead: async () => {
    await api.patch('/notifications/read-all');
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
      unreadCount: 0,
    }));
  },

  remove: async (id) => {
    await api.delete(`/notifications/${id}`);
    set((state) => ({
      notifications: state.notifications.filter((n) => n.id !== id),
      total: Math.max(0, state.total - 1),
      unreadCount: Math.max(0, state.unreadCount - (state.notifications.some((n) => n.id === id && !n.isRead) ? 1 : 0)),
    }));
  },
}));
