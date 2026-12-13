import React from 'react';
import { Check } from 'lucide-react';
import { Button } from './Button';

export interface StepItem {
  key?: string;
  title: string;
  description?: string;
}

export interface StepperProps {
  steps: StepItem[];
  current: number;
  onChange?: (stepIndex: number) => void;
  className?: string;
}

export const Stepper: React.FC<StepperProps> = ({
  steps,
  current,
  onChange,
  className = '',
}) => {
  return (
    <div className={`w-full overflow-x-auto pb-1 ${className}`}>
      <div className="flex items-center w-full min-w-max sm:min-w-0">
        {steps.map((step, index) => {
          const isCompleted = index < current;
          const isCurrent = index === current;
          const clickable = Boolean(onChange && index <= current);

          return (
            <React.Fragment key={step.key || step.title || index}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onChange?.(index)}
                className={[
                  'flex items-center gap-2.5 bg-transparent border-0 p-0 text-left shrink-0',
                  clickable ? 'cursor-pointer' : 'cursor-default',
                ].join(' ')}
              >
                <span
                  className={[
                    'w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-semibold tabular-nums transition-colors duration-150 shrink-0',
                    isCompleted
                      ? 'bg-[#0071E3] text-white'
                      : isCurrent
                        ? 'bg-white dark:bg-[#1C1C1E] text-[#0071E3] ring-2 ring-[#0071E3]'
                        : 'bg-white dark:bg-[#1C1C1E] text-[#86868B] ring-[1.5px] ring-[#E5E5EA] dark:ring-white/20',
                  ].join(' ')}
                >
                  {isCompleted ? <Check size={13} strokeWidth={2.5} /> : index + 1}
                </span>
                <span className="flex flex-col">
                  <span
                    className={[
                      'text-[13px] leading-tight whitespace-nowrap',
                      isCurrent
                        ? 'font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]'
                        : isCompleted
                          ? 'font-medium text-[#1D1D1F] dark:text-[#F5F5F7]'
                          : 'font-medium text-[#86868B]',
                    ].join(' ')}
                  >
                    {step.title}
                  </span>
                  {step.description && (
                    <span className="text-[11px] text-[#86868B] hidden sm:block">
                      {step.description}
                    </span>
                  )}
                </span>
              </button>

              {index < steps.length - 1 && (
                <div className="flex-1 mx-3 min-w-[20px]">
                  <div
                    className={[
                      'h-[1.5px] w-full rounded-full transition-colors duration-150',
                      index < current ? 'bg-[#0071E3]' : 'bg-[#E5E5EA] dark:bg-white/15',
                    ].join(' ')}
                  />
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export interface PipelineSegment {
  key: string;
  label: string;
  count: number;
  color?: string;
}

export interface PipelineProgressProps {
  segments: PipelineSegment[];
  total?: number;
  activeKey?: string;
  onSelect?: (key: string) => void;
  className?: string;
}

export const PipelineProgress: React.FC<PipelineProgressProps> = ({
  segments,
  total,
  activeKey,
  onSelect,
  className = '',
}) => {
  const computedTotal = total ?? segments.reduce((sum, s) => sum + s.count, 0);

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex h-2.5 w-full rounded-full overflow-hidden bg-[#F2F2F7] dark:bg-white/10 gap-[2px]">
        {segments.map((seg) => {
          const pct = computedTotal > 0 ? (seg.count / computedTotal) * 100 : 0;
          if (pct <= 0) return null;
          return (
            <div
              key={seg.key}
              style={{
                width: `${pct}%`,
                backgroundColor: seg.color || '#0071E3',
              }}
              className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-300"
              title={`${seg.label}: ${seg.count} (${Math.round(pct)}%)`}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {segments.map((seg) => {
          const pct = computedTotal > 0 ? Math.round((seg.count / computedTotal) * 100) : 0;
          const isActive = activeKey === seg.key;
          return (
            <button
              key={seg.key}
              type="button"
              onClick={() => onSelect?.(seg.key)}
              className={[
                'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium transition-colors border',
                onSelect ? 'cursor-pointer' : 'cursor-default',
                isActive
                  ? 'bg-[#EAF3FF] border-[#0071E3]/30 text-[#0062C4]'
                  : 'bg-[#F9FAFB] dark:bg-white/5 border-[rgba(0,0,0,0.06)] dark:border-white/10 text-[#6E6E73] dark:text-[#A1A1A6]',
              ].join(' ')}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: seg.color || '#0071E3' }}
              />
              <span>{seg.label}</span>
              <span className="tabular-nums font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                {seg.count}
              </span>
              <span className="tabular-nums text-[#86868B] text-[11px]">({pct}%)</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface StickyStepFooterProps {
  onBack?: () => void;
  backLabel?: string;
  backDisabled?: boolean;
  onSaveDraft?: () => void;
  saveDraftLabel?: string;
  saveDraftLoading?: boolean;
  onNext?: () => void;
  nextLabel?: string;
  nextLoading?: boolean;
  nextDisabled?: boolean;
  extraLeft?: React.ReactNode;
  className?: string;
}

export const StickyStepFooter: React.FC<StickyStepFooterProps> = ({
  onBack,
  backLabel = 'Back',
  backDisabled = false,
  onSaveDraft,
  saveDraftLabel = 'Save Draft',
  saveDraftLoading = false,
  onNext,
  nextLabel = 'Continue',
  nextLoading = false,
  nextDisabled = false,
  extraLeft,
  className = '',
}) => {
  return (
    <div
      className={`sticky bottom-0 z-10 bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-md border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 px-5 py-3.5 flex items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-center gap-2">
        {onBack && (
          <Button variant="secondary" onClick={onBack} disabled={backDisabled || nextLoading}>
            {backLabel}
          </Button>
        )}
        {extraLeft}
      </div>
      <div className="flex items-center gap-2">
        {onSaveDraft && (
          <Button
            variant="ghost"
            onClick={onSaveDraft}
            loading={saveDraftLoading}
            disabled={nextLoading}
          >
            {saveDraftLabel}
          </Button>
        )}
        {onNext && (
          <Button
            variant="primary"
            onClick={onNext}
            loading={nextLoading}
            disabled={nextDisabled}
          >
            {nextLabel}
          </Button>
        )}
      </div>
    </div>
  );
};
