import React from 'react';
import { Card } from './ui/Card';

interface DashboardCardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  loading?: boolean;
  empty?: boolean;
  emptyMessage?: string;
  emptyDescription?: string;
  children: React.ReactNode;
  className?: string;
  bodyStyle?: React.CSSProperties;
  extra?: React.ReactNode;
  onClick?: () => void;
}

export const DashboardCard: React.FC<DashboardCardProps> = ({
  title,
  subtitle,
  loading = false,
  empty = false,
  emptyMessage = 'No data available',
  emptyDescription,
  children,
  className = '',
  bodyStyle,
  extra,
  onClick,
}) => {
  const noPadding = bodyStyle?.padding === 0;
  // Strip legacy border-l-4 accent stripes to keep cards whisper-quiet
  const cleanClassName = className
    .replace(/\bborder-l-4\b/g, '')
    .replace(/\bborder-l?-(red|amber|orange|green|emerald|blue|indigo|purple|slate)-\d+\b/g, '')
    .replace(/\bbg-(red|amber|orange|green|emerald|blue|indigo|purple)-\d+\/\d+\b/g, '')
    .replace(/\bdark:bg-(red|amber|orange|green|emerald|blue|indigo|purple)-\d+\/\d+\b/g, '')
    .trim();

  return (
    <Card
      title={title}
      subtitle={subtitle}
      extra={extra}
      loading={loading}
      empty={empty}
      emptyTitle={emptyMessage}
      emptyDescription={emptyDescription}
      noPadding={noPadding}
      className={cleanClassName}
      onClick={onClick}
    >
      {children}
    </Card>
  );
};
