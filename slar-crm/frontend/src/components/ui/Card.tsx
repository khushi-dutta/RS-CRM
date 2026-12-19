import React from 'react';
import { EmptyState } from './EmptyState';
import { Badge, BadgeVariant } from './Badge';

export interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  extra?: React.ReactNode;
  children: React.ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** What the card shows could not be loaded */
  failed?: boolean;
  noPadding?: boolean;
  className?: string;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({
  title,
  subtitle,
  extra,
  children,
  loading = false,
  empty = false,
  emptyTitle = 'No data available',
  emptyDescription,
  failed = false,
  noPadding = false,
  className = '',
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className={[
        'min-w-0 bg-white dark:bg-[#1C1C1E] rounded-[12px] shadow-card dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)] overflow-clip',
        onClick ? 'cursor-pointer hover:shadow-apple-hover transition-shadow duration-150' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {(title || extra) && (
        <div className="px-5 py-3.5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
                {title}
              </h3>
            )}
            {subtitle && (
              <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 mb-0">
                {subtitle}
              </p>
            )}
          </div>
          {extra && <div className="shrink-0 flex items-center gap-2">{extra}</div>}
        </div>
      )}

      <div className={noPadding ? '' : 'p-5'}>
        {loading ? (
          <div className="space-y-3 py-2">
            <div className="h-4 w-1/3 rounded skeleton-shimmer" />
            <div className="h-3 w-full rounded skeleton-shimmer" />
            <div className="h-3 w-5/6 rounded skeleton-shimmer" />
            <div className="h-3 w-2/3 rounded skeleton-shimmer" />
          </div>
        ) : failed ? (
          <EmptyState title="Not loaded" className="py-8" />
        ) : empty ? (
          <EmptyState title={emptyTitle} description={emptyDescription} className="py-8" />
        ) : (
          children
        )}
      </div>
    </div>
  );
};

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  trend?: string;
  trendVariant?: BadgeVariant;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  loading?: boolean;
  /** The figure could not be loaded: shows a dash, never a zero */
  failed?: boolean;
  onClick?: () => void;
  className?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  trend,
  trendVariant = 'neutral',
  hint,
  icon,
  loading = false,
  failed = false,
  onClick,
  className = '',
}) => {
  return (
    <div
      onClick={onClick}
      className={[
        'bg-white dark:bg-[#1C1C1E] rounded-[12px] p-5 shadow-card dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)] flex flex-col justify-between min-h-[116px]',
        onClick ? 'cursor-pointer hover:shadow-apple-hover transition-shadow duration-150' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] dark:text-[#A1A1A6]">
          {label}
        </span>
        {icon && (
          <span className="text-[#86868B] dark:text-[#A1A1A6] shrink-0">{icon}</span>
        )}
      </div>

      {loading ? (
        <div className="my-2">
          <div className="h-7 w-24 rounded skeleton-shimmer" />
        </div>
      ) : (
        <div className="text-[24px] leading-[1.2] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums my-2 break-words">
          {failed ? '—' : value}
        </div>
      )}

      <div className="min-h-[22px] flex items-center gap-2">
        {loading ? (
          <div className="h-4 w-28 rounded skeleton-shimmer" />
        ) : failed ? (
          <span className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">Not loaded</span>
        ) : trend ? (
          <Badge variant={trendVariant} dot={false} className="text-[11.5px] px-2 py-0.5">
            {trend}
          </Badge>
        ) : hint ? (
          <span className="text-[12px] text-[#6E6E73] dark:text-[#A1A1A6]">{hint}</span>
        ) : null}
      </div>
    </div>
  );
};

export const KpiStrip: React.FC<{ children: React.ReactNode; cols?: 3 | 4; className?: string }> = ({
  children,
  cols = 4,
  className = '',
}) => {
  const gridCols = cols === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
  return <div className={`grid ${gridCols} gap-4 ${className}`}>{children}</div>;
};
