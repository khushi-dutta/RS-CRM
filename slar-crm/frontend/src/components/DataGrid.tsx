import { TableProps } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DataTable, TableToolbarProps } from './ui/DataTable';

interface DataGridProps<T> extends Omit<TableProps<T>, 'title'> {
  columns: ColumnsType<T>;
  dataSource: T[];
  loading?: boolean;
  rowKey?: string | ((record: T) => string);
  onRowClick?: (record: T) => void;
  toolbar?: TableToolbarProps;
}

export function DataGrid<T extends object>({
  columns,
  dataSource,
  loading = false,
  rowKey = 'id',
  onRowClick,
  toolbar,
  ...rest
}: DataGridProps<T>) {
  return (
    <DataTable
      columns={columns}
      dataSource={dataSource}
      loading={loading}
      rowKey={rowKey}
      onRowClick={onRowClick}
      toolbar={toolbar}
      {...rest}
    />
  );
}
