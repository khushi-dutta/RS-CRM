import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

export interface PageHeaderConfig {
  title?: string;
  breadcrumbs?: string[];
  entityId?: string;
  primaryAction?: React.ReactNode;
}

interface PageHeaderContextValue {
  config: PageHeaderConfig;
  setHeader: (cfg: PageHeaderConfig) => void;
  resetHeader: () => void;
}

const PageHeaderContext = createContext<PageHeaderContextValue>({
  config: {},
  setHeader: () => {},
  resetHeader: () => {},
});

export const PageHeaderProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<PageHeaderConfig>({});
  const setHeader = useCallback((cfg: PageHeaderConfig) => setConfig(cfg), []);
  const resetHeader = useCallback(() => setConfig({}), []);

  return (
    <PageHeaderContext.Provider value={{ config, setHeader, resetHeader }}>
      {children}
    </PageHeaderContext.Provider>
  );
};

export const usePageHeaderContext = () => useContext(PageHeaderContext);

/**
 * Call inside any page to populate the Top Contextual Header with breadcrumb,
 * page title, optional entity ID, and the single Primary Page Action button.
 */
export const usePageHeader = (cfg: PageHeaderConfig, deps: React.DependencyList = []) => {
  const { setHeader, resetHeader } = usePageHeaderContext();
  useEffect(() => {
    setHeader(cfg);
    return () => resetHeader();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
};

/**
 * Clean inline PageTitleRow for sub-headers or secondary toolbar actions inside a page.
 */
export const PageHeaderRow: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, actions, className = '' }) => (
  <div className={`flex flex-wrap items-center justify-between gap-3 mb-5 ${className}`}>
    <div className="min-w-0">
      <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
        {title}
      </h1>
      {subtitle && (
        <p className="text-[13.5px] text-[#6E6E73] dark:text-[#A1A1A6] mt-0.5 mb-0">{subtitle}</p>
      )}
    </div>
    {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
  </div>
);
