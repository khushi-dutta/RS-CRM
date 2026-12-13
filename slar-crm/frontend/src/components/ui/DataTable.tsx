import React from 'react';
import { Table, TableProps, Input, Select } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Search, ArrowUpDown } from 'lucide-react';
import { EmptyState, TableSkeleton } from './EmptyState';

export interface SegmentedTabOption {
  key: string;
  label: string;
  count?: number;
}

export const SegmentedTabs: React.FC<{
  options: SegmentedTabOption[];
  value: string;
  onChange: (key: string) => void;
  className?: string;
}> = ({ options, value, onChange, className = '' }) => {
  return (
    <div
      className={`inline-flex items-center bg-[#F2F2F7] dark:bg-white/10 p-1 rounded-[8px] gap-0.5 overflow-x-auto max-w-full ${className}`}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            type="button"
            onClick={() => onChange(opt.key)}
            className={[
              'inline-flex items-center gap-1.5 px-3 py-1 rounded-[6px] text-[12.5px] font-medium transition-all duration-150 border-0 cursor-pointer whitespace-nowrap',
              active
                ? 'bg-white dark:bg-[#2C2C2E] text-[#1D1D1F] dark:text-white shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'bg-transparent text-[#6E6E73] dark:text-[#A1A1A6] hover:text-[#1D1D1F] dark:hover:text-white',
            ].join(' ')}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={[
                  'text-[11px] tabular-nums px-1.5 py-0 rounded-full',
                  active
                    ? 'bg-[#F2F2F7] dark:bg-white/10 text-[#1D1D1F] dark:text-white'
                    : 'text-[#86868B]',
                ].join(' ')}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};

export interface TableToolbarProps {
  searchValue?: string;
  onSearchChange?: (val: string) => void;
  searchPlaceholder?: string;
  tabs?: SegmentedTabOption[];
  activeTab?: string;
  onTabChange?: (key: string) => void;
  filters?: React.ReactNode;
  sortOptions?: { value: string; label: string }[];
  sortValue?: string;
  onSortChange?: (val: string) => void;
  selectedCount?: number;
  bulkActions?: React.ReactNode;
  rightExtra?: React.ReactNode;
  className?: string;
}

export const TableToolbar: React.FC<TableToolbarProps> = ({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search...',
  tabs,
  activeTab,
  onTabChange,
  filters,
  sortOptions,
  sortValue,
  onSortChange,
  selectedCount = 0,
  bulkActions,
  rightExtra,
  className = '',
}) => {
  return (
    <div
      className={`px-4 sm:px-5 py-3.5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#1C1C1E] ${className}`}
    >
      {/* Left: Search + Segmented Status Tabs + Filter Pills */}
      <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
        {onSearchChange && (
          <Input
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            allowClear
            prefix={<Search size={15} strokeWidth={1.5} className="text-[#86868B]" />}
            className="w-full sm:w-[240px]"
          />
        )}
        {tabs && tabs.length > 0 && activeTab !== undefined && onTabChange && (
          <SegmentedTabs options={tabs} value={activeTab} onChange={onTabChange} />
        )}
        {filters}
      </div>

      {/* Right: Bulk Action Bar or Sort + Extra */}
      <div className="flex flex-wrap items-center gap-2 max-w-full">
        {selectedCount > 0 && bulkActions ? (
          <div className="inline-flex flex-wrap items-center gap-2 px-3 py-1 rounded-[8px] bg-[#EAF3FF] text-[#0062C4] text-[12.5px] font-medium transition-all">
            <span className="tabular-nums font-semibold">{selectedCount} selected</span>
            <span className="h-3.5 w-[1px] bg-[#0071E3]/25" />
            {bulkActions}
          </div>
        ) : (
          <>
            {sortOptions && sortOptions.length > 0 && onSortChange && (
              <Select
                value={sortValue}
                onChange={onSortChange}
                options={sortOptions}
                suffixIcon={<ArrowUpDown size={13} className="text-[#86868B]" />}
                className="w-full sm:w-auto min-w-[150px]"
              />
            )}
            {rightExtra}
          </>
        )}
      </div>
    </div>
  );
};

export interface DataTableProps<T extends object> extends Omit<TableProps<T>, 'title'> {
  columns: ColumnsType<T>;
  dataSource: T[];
  loading?: boolean;
  rowKey?: string | ((record: T) => string);
  onRowClick?: (record: T) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  toolbar?: TableToolbarProps;
  stickyHeader?: boolean;
}

export function DataTable<T extends object>({
  columns,
  dataSource,
  loading = false,
  rowKey = 'id',
  onRowClick,
  emptyTitle = 'No records found',
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  toolbar,
  stickyHeader = true,
  pagination,
  onRow,
  ...rest
}: DataTableProps<T>) {
  return (
    <div className="w-full min-w-0 bg-white dark:bg-[#1C1C1E] rounded-[12px] shadow-card dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)] overflow-hidden">
      {toolbar && <TableToolbar {...toolbar} />}

      {loading && dataSource.length === 0 ? (
        <TableSkeleton rows={6} columns={Math.min(columns.length || 5, 6)} />
      ) : (
        <Table<T>
          columns={columns}
          dataSource={dataSource}
          loading={loading}
          rowKey={rowKey}
          sticky={stickyHeader ? { offsetHeader: 56 } : false}
          bordered={false}
          scroll={{ x: 'max-content' }}
          pagination={
            pagination === false
              ? false
              : {
                  showSizeChanger: true,
                  showTotal: (total, range) => `${range[0]}–${range[1]} of ${total}`,
                  defaultPageSize: 15,
                  pageSizeOptions: ['10', '15', '25', '50'],
                  className: 'px-4 sm:px-5 py-3 m-0',
                  ...pagination,
                }
          }
          locale={{
            emptyText: (
              <EmptyState
                title={emptyTitle}
                description={emptyDescription}
                actionLabel={emptyActionLabel}
                onAction={onEmptyAction}
              />
            ),
          }}
          onRow={(record, index) => {
            const custom = onRow ? onRow(record, index) : {};
            return {
              ...custom,
              onClick: (e) => {
                custom.onClick?.(e);
                if (onRowClick && !(e.target as HTMLElement).closest('a,button,.ant-checkbox-wrapper,.ant-switch')) {
                  onRowClick(record);
                }
              },
              className: [
                onRowClick ? 'cursor-pointer' : '',
                custom.className || '',
              ]
                .filter(Boolean)
                .join(' '),
            };
          }}
          {...rest}
        />
      )}
    </div>
  );
}
