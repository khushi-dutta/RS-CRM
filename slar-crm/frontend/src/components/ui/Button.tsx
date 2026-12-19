import React from 'react';
import { Tooltip } from 'antd';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'destructive-solid';
export type ButtonSize = 'default' | 'compact' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
  tooltip?: string;
  fullWidth?: boolean;
  href?: string;
  target?: string;
  rel?: string;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'bg-[#0071E3] hover:bg-[#0077ED] active:bg-[#0062C4] text-white border-0',
  secondary:
    'bg-white dark:bg-[#1C1C1E] hover:bg-[#F5F5F7] dark:hover:bg-[#2C2C2E] text-[#1D1D1F] dark:text-[#F5F5F7] border border-[rgba(0,0,0,0.12)] dark:border-white/15',
  ghost:
    'bg-transparent hover:bg-[#F2F2F7] dark:hover:bg-white/10 text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white border-0',
  destructive:
    'bg-[#FEECEC] hover:bg-[#FDD8D8] dark:hover:bg-[#EF4444]/30 text-[#B91C1C] border-0',
  'destructive-solid':
    'bg-[#DC2626] hover:bg-[#B91C1C] text-white border-0',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  // Larger on a phone, where they are pressed with a thumb
  default: 'h-11 sm:h-9 px-4 sm:px-3.5 text-[14px] sm:text-[13px]',
  compact: 'h-10 sm:h-8 px-3.5 sm:px-3 text-[13px] sm:text-[12.5px]',
  icon: 'h-10 w-10 sm:h-8 sm:w-8 p-0 text-[13px]',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'secondary',
      size = 'default',
      loading = false,
      disabled = false,
      icon,
      iconRight,
      tooltip,
      fullWidth = false,
      href,
      target,
      rel,
      className = '',
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const isDisabled = disabled || loading;
    // A button that is only an icon is announced by its tooltip
    const label = props['aria-label'] ?? (children ? undefined : tooltip);
    const classes = [
      'relative inline-flex items-center justify-center gap-[6px] rounded-[8px] font-medium transition-colors duration-150 select-none whitespace-nowrap no-underline',
      VARIANT_CLASSES[variant],
      SIZE_CLASSES[size],
      fullWidth ? 'w-full' : '',
      isDisabled ? 'opacity-[0.45] cursor-not-allowed' : 'cursor-pointer',
      className,
    ]
      .filter(Boolean)
      .join(' ');

    const inner = loading ? (
      <>
        <span className="inline-flex items-center justify-center gap-[6px] opacity-0">
          {icon && <span className="inline-flex shrink-0">{icon}</span>}
          {children}
          {iconRight && <span className="inline-flex shrink-0">{iconRight}</span>}
        </span>
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 size={14} className="animate-spin" />
        </span>
      </>
    ) : (
      <>
        {icon && <span className="inline-flex shrink-0 items-center">{icon}</span>}
        {children}
        {iconRight && <span className="inline-flex shrink-0 items-center">{iconRight}</span>}
      </>
    );

    const btn =
      href && !isDisabled ? (
        <a
          href={href}
          target={target}
          rel={rel}
          className={classes}
          aria-label={label}
          onClick={props.onClick as unknown as React.MouseEventHandler<HTMLAnchorElement>}
        >
          {inner}
        </a>
      ) : (
        <button
          ref={ref}
          type={type}
          disabled={isDisabled}
          aria-busy={loading}
          className={classes}
          {...props}
          aria-label={label}
        >
          {inner}
        </button>
      );

    if (tooltip) {
      return <Tooltip title={tooltip}>{isDisabled ? <span className="inline-flex">{btn}</span> : btn}</Tooltip>;
    }

    return btn;
  }
);

Button.displayName = 'Button';
