import React, { useEffect, useState } from 'react';
import { Drawer } from 'antd';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface DrawerTab {
  key: string;
  label: string;
  badge?: React.ReactNode;
  content: React.ReactNode;
}

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerExtra?: React.ReactNode;
  width?: number;
  tabs?: DrawerTab[];
  activeTab?: string;
  onTabChange?: (key: string) => void;
  footer?: React.ReactNode;
  children?: React.ReactNode;
  noPadding?: boolean;
}

export const SlideOverDrawer: React.FC<SlideOverDrawerProps> = ({
  open,
  onClose,
  title,
  subtitle,
  headerExtra,
  width = 520,
  tabs,
  activeTab,
  onTabChange,
  footer,
  children,
  noPadding = false,
}) => {
  const [internalTab, setInternalTab] = useState(tabs?.[0]?.key || '');

  useEffect(() => {
    if (tabs?.length && !tabs.some((t) => t.key === internalTab)) {
      setInternalTab(tabs[0].key);
    }
  }, [tabs, internalTab]);

  const currentTabKey = activeTab ?? internalTab;
  const handleTabSelect = (key: string) => {
    setInternalTab(key);
    onTabChange?.(key);
  };

  const activeContent = tabs?.find((t) => t.key === currentTabKey)?.content;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={width}
      closable={false}
      destroyOnHidden={false}
      styles={{
        header: { display: 'none' },
        body: { padding: 0, display: 'flex', flexDirection: 'column', height: '100%' },
        footer: { padding: 0, borderTop: 'none' },
      }}
    >
      {/* Sticky Drawer Header */}
      <div className="shrink-0 bg-white dark:bg-[#1C1C1E] border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 px-4 sm:px-6 pt-4 sm:pt-5 pb-3.5 sm:pb-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0 break-words">
              {title}
            </h2>
            {subtitle && (
              <div className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1A6] mt-1 flex items-center gap-2 flex-wrap">
                {subtitle}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {headerExtra}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close drawer"
              onClick={onClose}
              icon={<X size={16} strokeWidth={1.75} />}
            />
          </div>
        </div>

        {tabs && tabs.length > 0 && (
          <div className="mt-4 inline-flex items-center bg-[#F2F2F7] dark:bg-white/10 p-1 rounded-[8px] gap-1 max-w-full overflow-x-auto">
            {tabs.map((tab) => {
              const active = tab.key === currentTabKey;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleTabSelect(tab.key)}
                  className={[
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-[12.5px] font-medium transition-all duration-150 border-0 cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-white dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'bg-transparent text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white',
                  ].join(' ')}
                >
                  <span>{tab.label}</span>
                  {tab.badge}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Body */}
      <div className={`flex-1 overflow-y-auto ${noPadding ? '' : 'p-4 sm:p-6'}`}>
        {tabs && tabs.length > 0 ? activeContent : children}
      </div>

      {/* Sticky Footer */}
      {footer && (
        <div className="shrink-0 bg-white dark:bg-[#1C1C1E] border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 px-4 sm:px-6 py-3.5">
          {footer}
        </div>
      )}
    </Drawer>
  );
};
