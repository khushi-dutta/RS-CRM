import React from 'react';

export interface FormFieldProps {
  label: string;
  required?: boolean;
  error?: string | null;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  required = false,
  error,
  hint,
  children,
  className = '',
}) => {
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label className="text-[12px] font-semibold text-[#6E6E73] dark:text-[#A1A1A6] tracking-[0.01em] flex items-center gap-1">
        <span>{label}</span>
        {required && <span className="text-[#DC2626]">*</span>}
      </label>
      <div className={error ? '[&_.ant-input]:!border-[#EF4444] [&_.ant-select-selector]:!border-[#EF4444] [&_input]:!border-[#EF4444] [&_textarea]:!border-[#EF4444]' : ''}>
        {children}
      </div>
      {error ? (
        <span className="text-[12px] text-[#DC2626] leading-snug">{error}</span>
      ) : hint ? (
        <span className="text-[12px] text-[#86868B] leading-snug">{hint}</span>
      ) : null}
    </div>
  );
};
