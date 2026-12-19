import { useState } from 'react';
import { Dropdown } from 'antd';
import { Bell, CheckCheck, ArrowRight, AlertCircle, CreditCard, Package, Clock, User } from 'lucide-react';
import type { AppNotification } from '../store/notificationStore';
import { useNotifications } from '../hooks/useNotifications';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';

const typeIcon = (type: string) => {
  if (type.includes('PAYMENT') || type.includes('INVOICE')) return <CreditCard size={15} strokeWidth={1.5} className="text-[#157F3D]" />;
  if (type.includes('STOCK') || type.includes('BOM') || type.includes('DISPATCH')) return <Package size={15} strokeWidth={1.5} className="text-[#B45309]" />;
  if (type.includes('DELAY') || type.includes('ESCALAT')) return <AlertCircle size={15} strokeWidth={1.5} className="text-[#B91C1C]" />;
  if (type.includes('VISIT') || type.includes('FOLLOW')) return <Clock size={15} strokeWidth={1.5} className="text-[#0071E3]" />;
  if (type.includes('USER') || type.includes('ASSIGN')) return <User size={15} strokeWidth={1.5} className="text-[#4B5563]" />;
  return <Bell size={15} strokeWidth={1.5} className="text-[#6E6E73]" />;
};

function NotificationItem({ n, onRead }: { n: AppNotification; onRead: (id: string) => void }) {
  return (
    <div
      onClick={() => onRead(n.id)}
      className={`flex gap-3 px-4 py-3 cursor-pointer hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 last:border-0 ${
        !n.isRead ? 'bg-[rgba(0,113,227,0.04)]' : ''
      }`}
    >
      <div className="mt-0.5 shrink-0">{typeIcon(n.type)}</div>
      <div className="flex-1 min-w-0">
        <div className={`text-[13px] ${!n.isRead ? 'font-semibold text-[#1D1D1F] dark:text-white' : 'font-medium text-[#1D1D1F] dark:text-[#F5F5F7]'}`}>
          {n.title}
        </div>
        <div className="text-[12px] text-[#6E6E73] truncate">{n.message}</div>
        <div className="text-[11px] text-[#86868B] mt-0.5 tabular-nums">
          {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
        </div>
      </div>
      {!n.isRead && <div className="w-2 h-2 rounded-full bg-[#0071E3] mt-1.5 shrink-0" />}
    </div>
  );
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();

  const recent = notifications.slice(0, 8);

  const dropdown = (
    <div className="w-[360px] bg-white dark:bg-[#1C1C1E] rounded-[12px] shadow-popover overflow-hidden">
      <div className="px-4 py-3 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 flex items-center justify-between bg-[#F9FAFB] dark:bg-white/5">
        <span className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">Notifications</span>
        {unreadCount > 0 && (
          <Button
            variant="ghost"
            size="compact"
            icon={<CheckCheck size={14} strokeWidth={1.5} />}
            onClick={markAllAsRead}
            className="text-[#0071E3]"
          >
            Mark all read
          </Button>
        )}
      </div>

      <div className="max-h-[400px] overflow-y-auto">
        {recent.length === 0 ? (
          <EmptyState
            icon={<Bell size={18} strokeWidth={1.5} />}
            title="All caught up"
            description="No unread notifications right now."
            className="py-8"
          />
        ) : (
          recent.map((n) => (
            <NotificationItem key={n.id} n={n} onRead={(id) => { markAsRead(id); setOpen(false); }} />
          ))
        )}
      </div>

      <button
        type="button"
        className="w-full px-4 py-2.5 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 bg-transparent hover:bg-[#F5F5F7] dark:hover:bg-white/5 text-[#0071E3] text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer border-x-0 border-b-0 transition-colors"
        onClick={() => { navigate('/notifications'); setOpen(false); }}
      >
        <span>View All Notifications</span>
        <ArrowRight size={14} strokeWidth={1.5} />
      </button>
    </div>
  );

  return (
    <Dropdown
      open={open}
      onOpenChange={setOpen}
      dropdownRender={() => dropdown}
      trigger={['click']}
      placement="bottomRight"
    >
      <button
        type="button"
        className="relative w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-[#F2F2F7] dark:hover:bg-white/10 transition-colors text-[#6E6E73] border-0 bg-transparent cursor-pointer"
        aria-label="Notifications"
      >
        <Bell size={17} strokeWidth={1.5} />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0071E3] ring-2 ring-white dark:ring-[#1C1C1E]" />
        )}
      </button>
    </Dropdown>
  );
}

export default NotificationBell;
