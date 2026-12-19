import React, { useState } from 'react';
import { Input, Select } from 'antd';
import { Search, Bell, CheckCheck } from 'lucide-react';
import type { AppNotification } from '../../store/notificationStore';
import { useLoadNotifications, useNotifications } from '../../hooks/useNotifications';
import { formatDistanceToNow, format } from 'date-fns';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { LoadError } from '../../components/ui/LoadError';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;

const NotificationsPage: React.FC = () => {
  const { notifications, unreadCount, open, markAllAsRead, hasMore, loadMore, loadingMore } = useNotifications();
  const { failed, retry } = useLoadNotifications(100);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');

  const allRead = unreadCount === 0;

  usePageHeader(
    {
      breadcrumbs: ['Workspace', 'Notifications'],
      title: 'All Notifications',
      primaryAction: (
        <Button
          variant="secondary"
          size="compact"
          icon={<CheckCheck size={14} strokeWidth={1.5} />}
          onClick={markAllAsRead}
          disabled={allRead}
        >
          Mark All Read
        </Button>
      ),
    },
    [allRead]
  );

  const filtered = notifications.filter((n) => {
    const matchesSearch =
      !search ||
      n.title.toLowerCase().includes(search.toLowerCase()) ||
      n.message.toLowerCase().includes(search.toLowerCase());
    const matchesType = typeFilter === 'ALL' || n.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const grouped: Record<string, AppNotification[]> = {};
  for (const n of filtered) {
    const day = format(new Date(n.createdAt), 'yyyy-MM-dd');
    if (!grouped[day]) grouped[day] = [];
    grouped[day].push(n);
  }
  const sortedDays = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  const today = format(new Date(), 'yyyy-MM-dd');
  const yesterday = format(new Date(Date.now() - 86400000), 'yyyy-MM-dd');
  const dayLabel = (day: string) =>
    day === today ? 'Today' : day === yesterday ? 'Yesterday' : format(new Date(day), 'MMMM d, yyyy');

  const uniqueTypes = [...new Set(notifications.map((n) => n.type))];

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          All Notifications
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          System alerts, payment updates, SLA escalations, and task reminders
        </p>
      </div>

      <Card>
        <div className="flex flex-wrap gap-3">
          <Input
            placeholder="Search notifications..."
            prefix={<Search size={15} strokeWidth={1.5} className="text-[#86868B]" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-[260px]"
          />
          <Select value={typeFilter} onChange={setTypeFilter} className="w-full sm:w-[200px]">
            <Option value="ALL">All Types</Option>
            {uniqueTypes.map((t) => (
              <Option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </Option>
            ))}
          </Select>
        </div>
      </Card>

      <LoadError
        queries={[{ isError: !!failed, error: failed, isFetching: false, refetch: retry }]}
        message="Your notifications could not be loaded"
      />

      {filtered.length === 0 ? (
        !failed && (
        <Card>
          <EmptyState
            icon={<Bell size={20} strokeWidth={1.5} />}
            title="No notifications found"
            description="Notifications will appear here when updates arrive."
          />
        </Card>
        )
      ) : (
        sortedDays.map((day) => (
          <div key={day} className="space-y-2.5">
            <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] pl-1">
              {dayLabel(day)}
            </div>
            <Card noPadding>
              <div className="divide-y divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
                {grouped[day].map((n) => (
                  <div
                    key={n.id}
                    onClick={() => open(n)}
                    className={`flex items-start justify-between gap-4 px-5 py-3.5 cursor-pointer hover:bg-[#F5F5F7] dark:hover:bg-white/5 transition-colors ${
                      !n.isRead ? 'bg-[rgba(0,113,227,0.04)]' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <StatusBadge status={n.type} dot={false} />
                        {!n.isRead && <span className="w-2 h-2 rounded-full bg-[#0071E3] inline-block" />}
                      </div>
                      <div className={`text-[13.5px] ${!n.isRead ? 'font-semibold text-[#1D1D1F] dark:text-white' : 'text-[#1D1D1F] dark:text-[#F5F5F7]'}`}>
                        {n.title}
                      </div>
                      <div className="text-[12.5px] text-[#6E6E73] mt-0.5">{n.message}</div>
                    </div>
                    <div className="text-[11.5px] text-[#86868B] shrink-0 pt-0.5 tabular-nums">
                      {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        ))
      )}

      {hasMore && (
        <div className="text-center">
          <Button variant="secondary" loading={loadingMore} onClick={loadMore}>Show Older</Button>
        </div>
      )}
    </div>
  );
};

export default NotificationsPage;
