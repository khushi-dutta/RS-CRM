import React from 'react';

export type BadgeVariant = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export interface BadgeProps {
  variant?: BadgeVariant;
  children: React.ReactNode;
  dot?: boolean;
  pill?: boolean;
  className?: string;
}

const VARIANT_STYLES: Record<BadgeVariant, { bg: string; text: string; dot: string }> = {
  success: {
    bg: 'bg-[#E8F8EE]',
    text: 'text-[#157F3D]',
    dot: 'bg-[#22C55E]',
  },
  warning: {
    bg: 'bg-[#FEF6E7]',
    text: 'text-[#B45309]',
    dot: 'bg-[#F59E0B]',
  },
  danger: {
    bg: 'bg-[#FEECEC]',
    text: 'text-[#B91C1C]',
    dot: 'bg-[#EF4444]',
  },
  neutral: {
    bg: 'bg-[#F2F2F7]',
    text: 'text-[#4B5563]',
    dot: 'bg-[#6B7280]',
  },
  info: {
    bg: 'bg-[#EAF3FF]',
    text: 'text-[#0062C4]',
    dot: 'bg-[#0071E3]',
  },
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  children,
  dot = true,
  pill = true,
  className = '',
}) => {
  const styles = VARIANT_STYLES[variant];
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[12px] font-medium leading-[1.35] whitespace-nowrap tabular-nums',
        pill ? 'rounded-full' : 'rounded-[6px]',
        styles.bg,
        styles.text,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} />}
      <span>{children}</span>
    </span>
  );
};

export function mapStatusToVariant(status?: string | null): BadgeVariant {
  const s = (status || '').toUpperCase();
  if (
    [
      'APPROVED',
      'PAID',
      'IN_STOCK',
      'IN STOCK',
      'COMPLETED',
      'COMPLETE',
      'WON',
      'ACTIVE',
      'DISBURSED',
      'READY',
      'READY_TO_DISPATCH',
      'ACCEPTED',
      'CONVERTED',
      'INTERESTED',
      'SUCCESS',
      'PASS',
      'GREEN',
      'ON_TRACK',
    ].includes(s)
  ) {
    return 'success';
  }
  if (
    [
      'PENDING',
      'LOW_STOCK',
      'LOW STOCK',
      'IN_REVIEW',
      'PARTIAL',
      'WARNING',
      'AMBER',
      'VISIT_SCHEDULED',
      'INSTALLATION_DONE',
      'PAUSED',
      'CALLED',
      'SANCTIONED',
      'HIGH',
    ].includes(s)
  ) {
    return 'warning';
  }
  if (
    [
      'OVERDUE',
      'REJECTED',
      'OUT_OF_STOCK',
      'OUT OF STOCK',
      'LOST',
      'BLOCKED',
      'CRITICAL',
      'RED',
      'CANCELLED',
      'FAILED',
      'ERROR',
      'URGENT',
      'NOT_INTERESTED',
      'WRONG_NUMBER',
      'INACTIVE',
    ].includes(s)
  ) {
    return 'danger';
  }
  if (
    [
      'IN_PROGRESS',
      'SENT',
      'PROPOSAL_SENT',
      'FOLLOW_UP',
      'NEGOTIATION',
      'SUBMITTED',
      'RUNNING',
      'SCHEDULED',
      'PROCESSING',
      'MEDIUM',
    ].includes(s)
  ) {
    return 'info';
  }
  return 'neutral';
}

export const StatusBadge: React.FC<{
  status: string;
  label?: string;
  variant?: BadgeVariant;
  dot?: boolean;
  className?: string;
}> = ({ status, label, variant, dot = true, className }) => {
  const resolvedVariant = variant || mapStatusToVariant(status);
  const display =
    label ||
    status
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <Badge variant={resolvedVariant} dot={dot} className={className}>
      {display}
    </Badge>
  );
};
