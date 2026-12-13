import React from 'react';
import { Inbox } from 'lucide-react';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  actionIcon?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  actionIcon,
  className = '',
}) => {
  return (
    <div className={`flex flex-col items-center justify-center text-center py-12 px-6 ${className}`}>
      <div className="w-11 h-11 rounded-full bg-[#F2F2F7] dark:bg-white/10 flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1A6] mb-3.5">
        {icon || <Inbox size={20} strokeWidth={1.5} />}
      </div>
      <div className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] tracking-[-0.01em]">
        {title}
      </div>
      {description && (
        <p className="text-[13px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1 max-w-sm mb-0">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button variant="primary" size="compact" icon={actionIcon} onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
};

export interface TableSkeletonProps {
  rows?: number;
  columns?: number;
}

export const TableSkeleton: React.FC<TableSkeletonProps> = ({ rows = 5, columns = 5 }) => {
  return (
    <div className="w-full overflow-hidden">
      <div className="h-[38px] bg-[#F9FAFB] dark:bg-white/5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 px-4 flex items-center gap-4">
        {Array.from({ length: columns }).map((_, c) => (
          <div key={c} className="flex-1">
            <div className="h-2.5 w-20 rounded skeleton-shimmer" />
          </div>
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="h-[44px] px-4 flex items-center gap-4 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 last:border-b-0"
        >
          {Array.from({ length: columns }).map((_, c) => (
            <div key={c} className="flex-1">
              <div
                className="h-3 rounded skeleton-shimmer"
                style={{ width: `${55 + ((r * 17 + c * 23) % 35)}%` }}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};
