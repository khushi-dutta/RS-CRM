import React, { useEffect, useState } from 'react';
import { Pagination, Table, TableProps, Input, Select } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Search, ArrowUpDown } from 'lucide-react';
import { EmptyState, TableSkeleton } from './EmptyState';
import { useIsPhone } from '../../hooks/useIsPhone';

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
              'inline-flex items-center gap-1.5 px-3 min-h-[38px] sm:min-h-0 py-1 rounded-[6px] text-[12.5px] font-medium transition-all duration-150 border-0 cursor-pointer whitespace-nowrap',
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
                    : 'text-[#6E6E73]',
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
      <div className="flex flex-wrap items-center gap-2.5 basis-full sm:basis-0 flex-1 min-w-0">
        {onSearchChange && (
          <Input
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            allowClear
            aria-label={searchPlaceholder}
            prefix={<Search size={15} strokeWidth={1.5} className="text-[#86868B]" />}
            className="w-full sm:w-[var(--search-width)]"
            // Wide enough to read the whole hint
            style={{ '--search-width': `${Math.max(240, searchPlaceholder.length * 7 + 62)}px` } as React.CSSProperties}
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
  /** The rows could not be loaded: says so instead of "nothing found" */
  failed?: boolean;
}

const isActions = (column: any) =>
  /^actions?$/i.test(String(column.key ?? '')) || (typeof column.title === 'string' && /^actions?$/i.test(column.title));

const valueAt = (row: any, path: any) =>
  path === undefined ? undefined : (Array.isArray(path) ? path : [path]).reduce((value, key) => value?.[key], row);

/** The rows of a table as cards, so that nobody has to scroll sideways on a phone to read a row or reach its buttons. */
function PhoneRows<T extends object>({
  columns,
  rows,
  rowKey,
  rowProps,
  pagination,
  empty,
  loading,
}: {
  columns: ColumnsType<T>;
  rows: T[];
  rowKey: string | ((record: T) => string);
  rowProps: (record: T, index: number) => React.HTMLAttributes<HTMLElement>;
  pagination: TableProps<T>['pagination'];
  empty: React.ReactNode;
  loading: boolean;
}) {
  const [sort, setSort] = useState<string>();
  const [ownPage, setOwnPage] = useState(1);
  const paging = pagination || {};
  const [ownSize, setOwnSize] = useState(paging.pageSize ?? paging.defaultPageSize ?? 15);

  const cols = columns as any[];
  const sortable = cols.filter((c) => typeof c.sorter === 'function' && typeof c.title === 'string');
  const [sortTitle, sortOrder] = sort?.split('|') ?? [];
  const sorter = sortable.find((c) => c.title === sortTitle)?.sorter;
  const sorted = sorter ? [...rows].sort((a, b) => sorter(a, b) * (sortOrder === 'desc' ? -1 : 1)) : rows;

  const total = paging.total ?? rows.length;
  // The same rule as the table: with fewer rows than the total, the server already sent just this page
  const fromServer = total > rows.length;
  const size = paging.current === undefined ? ownSize : paging.pageSize ?? ownSize;
  const lastPage = Math.max(1, Math.ceil(total / size));
  const page = paging.current ?? Math.min(ownPage, lastPage);
  useEffect(() => setOwnPage(1), [sort]);
  const shown = pagination === false || fromServer ? sorted : sorted.slice((page - 1) * size, page * size);

  const cell = (column: any, row: T, index: number): React.ReactNode => {
    const value = valueAt(row, column.dataIndex);
    return column.render ? column.render(value, row, index) : value;
  };
  const actions = cols.filter(isActions);
  const [heading, ...details] = cols.filter((c) => !isActions(c));

  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className={loading ? 'opacity-60' : ''} aria-busy={loading}>
      {sortable.length > 0 && (
        <div className="px-4 py-2.5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <Select
            allowClear
            aria-label="Sort by"
            placeholder="Sort by"
            className="w-full"
            value={sort}
            onChange={setSort}
            options={sortable.flatMap((c) => [
              { value: `${c.title}|asc`, label: `${c.title}: low to high` },
              { value: `${c.title}|desc`, label: `${c.title}: high to low` },
            ])}
          />
        </div>
      )}
      <ul className="list-none m-0 p-0 divide-y divide-solid divide-x-0 divide-[rgba(0,0,0,0.07)] dark:divide-white/10">
        {shown.map((row, index) => (
          <li key={typeof rowKey === 'function' ? rowKey(row) : String((row as any)[rowKey])} {...rowProps(row, index)}>
            <div className="px-4 py-3.5 space-y-2">
              <div className="text-[14.5px] min-w-0 break-words">{heading && cell(heading, row, index)}</div>
              {details.map((column, i) => (
                <div key={column.key ?? i} className="flex items-start justify-between gap-4 text-[13.5px]">
                  <span className="shrink-0 max-w-[45%] text-[12px] leading-[1.6] text-[#6E6E73] dark:text-[#A1A1A6]">{column.title}</span>
                  <div className="min-w-0 text-right break-words [&_.truncate]:whitespace-normal">{cell(column, row, index)}</div>
                </div>
              ))}
              {actions.map((column, i) => (
                <div key={i} className="pt-1.5 [&>div]:flex-wrap">{cell(column, row, index)}</div>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {pagination !== false && total > 0 && (
        <div className="px-4 py-3 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 flex justify-center">
          <Pagination
            simple
            current={page}
            pageSize={size}
            total={total}
            onChange={(nextPage, nextSize) => {
              setOwnPage(nextPage);
              setOwnSize(nextSize);
              paging.onChange?.(nextPage, nextSize);
            }}
          />
        </div>
      )}
    </div>
  );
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
  failed = false,
  ...rest
}: DataTableProps<T>) {
  const isPhone = useIsPhone();

  const empty = failed ? (
    <EmptyState title="Not loaded" description="The list could not be loaded, so it may not be empty." />
  ) : (
    <EmptyState title={emptyTitle} description={emptyDescription} actionLabel={emptyActionLabel} onAction={onEmptyAction} />
  );

  const rowProps = (record: T, index?: number): React.HTMLAttributes<any> => {
    const custom = onRow ? onRow(record, index) : {};
    return {
      ...custom,
      onClick: (e) => {
        custom.onClick?.(e);
        if (onRowClick && !(e.target as HTMLElement).closest('a,button,.ant-checkbox-wrapper,.ant-switch')) {
          onRowClick(record);
        }
      },
      className: [onRowClick ? 'cursor-pointer' : '', custom.className || ''].filter(Boolean).join(' '),
    };
  };

  return (
    <div className="w-full min-w-0 bg-white dark:bg-[#1C1C1E] rounded-[12px] shadow-card dark:shadow-[0_1px_2px_rgba(0,0,0,0.3),0_0_0_1px_rgba(255,255,255,0.08)] overflow-clip">
      {toolbar && (
        <TableToolbar
          {...toolbar}
          // A count of 0 would be a claim about a list that has not been seen
          tabs={failed ? toolbar.tabs?.map((tab) => ({ ...tab, count: undefined })) : toolbar.tabs}
        />
      )}

      {loading && dataSource.length === 0 ? (
        <TableSkeleton rows={6} columns={Math.min(columns.length || 5, 6)} />
      ) : isPhone ? (
        <PhoneRows
          columns={columns}
          rows={dataSource}
          rowKey={rowKey}
          rowProps={rowProps}
          pagination={pagination}
          empty={empty}
          loading={loading}
        />
      ) : (
        <Table<T>
          // The buttons of a row stay in view when the table is wider than the screen
          columns={columns.map((c) => (isActions(c) ? { fixed: 'right' as const, ...c } : c))}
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
          locale={{ emptyText: empty }}
          onRow={rowProps}
          {...rest}
        />
      )}
    </div>
  );
}
