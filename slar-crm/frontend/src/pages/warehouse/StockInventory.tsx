import React, { useState } from 'react';
import { Form, Input, InputNumber, Modal, Select, message } from 'antd';
import { ArrowDownToLine, ArrowUpToLine, Download, History, Pencil, Plus } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { errorText, saveCsv } from '../../lib/documents';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const CATEGORIES = [
  { value: 'PANEL', label: 'Panels' },
  { value: 'INVERTER', label: 'Inverters' },
  { value: 'STRUCTURE', label: 'Structure' },
  { value: 'CABLE', label: 'Cables' },
  { value: 'ACCESSORY', label: 'Accessories' },
  { value: 'OTHER', label: 'Other' },
];

const statusOf = (item: any) => (item.isOutOfStock ? 'OUT_OF_STOCK' : item.isLowStock ? 'LOW_STOCK' : 'IN_STOCK');
const statusLabel = (item: any) => (item.isOutOfStock ? 'Out of Stock' : item.isLowStock ? 'Low Stock' : 'In Stock');

const StockInventory: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('ALL');
  const [level, setLevel] = useState('ALL');
  const [searchText, setSearchText] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [drawerItem, setDrawerItem] = useState<any>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form] = Form.useForm();
  const [addForm] = Form.useForm();
  const type = Form.useWatch('type', form);
  const quantity = Form.useWatch('quantity', form) || 0;

  const { data: stock = [], isLoading, isError, isLoadingError } = useQuery<any[]>({
    queryKey: ['warehouse-stock'],
    queryFn: async () => (await api.get('/warehouse/stock')).data.data,
  });

  const refresh = () =>
    ['warehouse-stock', 'warehouse-transactions', 'warehouse-pipeline'].forEach((key) =>
      queryClient.invalidateQueries({ queryKey: [key] })
    );

  const change = useMutation({
    mutationFn: (values: any) => api.post(`/warehouse/stock/${selected.id}/transaction`, values),
    onSuccess: () => {
      message.success('Stock updated');
      setSelected(null);
      refresh();
    },
    onError: (err) => {
      message.error(errorText(err, 'The stock was not changed. Please try again.'));
      refresh();
    },
  });

  const add = useMutation({
    mutationFn: (values: any) =>
      editing ? api.put(`/warehouse/stock/${editing.id}`, values) : api.post('/warehouse/stock', values),
    onSuccess: () => {
      message.success(editing ? 'Item updated' : 'Item added');
      setAddOpen(false);
      refresh();
    },
    onError: (err) => message.error(errorText(err, 'The item was not saved. Please try again.')),
  });

  const openChange = (item: any, changeType: string) => {
    form.resetFields();
    form.setFieldsValue({ type: changeType, quantity: 1 });
    setSelected(item);
  };

  const openAdd = () => {
    addForm.resetFields();
    setEditing(null);
    setAddOpen(true);
  };

  const openEdit = (item: any) => {
    addForm.resetFields();
    addForm.setFieldsValue(item);
    setEditing(item);
    setDrawerItem(null);
    setAddOpen(true);
  };

  usePageHeader(
    {
      breadcrumbs: ['Warehouse', 'Stock Inventory'],
      title: 'Stock Inventory',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Plus size={14} strokeWidth={1.75} />}
          onClick={openAdd}
        >
          Add Item
        </Button>
      ),
    },
    []
  );

  const search = searchText.trim().toLowerCase();
  const items = stock.filter(
    (item) =>
      (activeTab === 'ALL' || item.category === activeTab) &&
      (level === 'ALL' || (level === 'NEEDED' ? item.isLowStock || item.isOutOfStock : statusOf(item) === level)) &&
      `${item.name} ${item.sku}`.toLowerCase().includes(search)
  );
  const newQuantity = (selected?.quantity || 0) + (type === 'OUT' ? -quantity : quantity);

  const columns = [
    {
      title: 'SKU',
      dataIndex: 'sku',
      render: (text: string) => <span className="font-mono text-[12px] text-[#6E6E73] tabular-nums">{text}</span>,
    },
    {
      title: 'Item Name',
      dataIndex: 'name',
      render: (text: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</span>,
    },
    {
      title: 'Category',
      dataIndex: 'category',
      render: (text: string) => <StatusBadge status="INFO" dot={false} label={text} />,
    },
    {
      title: 'Quantity',
      dataIndex: 'quantity',
      sorter: (a: any, b: any) => a.quantity - b.quantity,
      render: (q: number, item: any) => (
        <span className="font-semibold tabular-nums text-[#1D1D1F] dark:text-[#F5F5F7]">
          {q} <span className="text-[12px] text-[#6E6E73] font-normal">{item.unit}</span>
        </span>
      ),
    },
    {
      title: 'Status',
      key: 'status',
      render: (_: unknown, item: any) => <StatusBadge status={statusOf(item)} label={statusLabel(item)} />,
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: unknown, item: any) => (
        <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
          <Button variant="secondary" size="compact" icon={<ArrowDownToLine size={13} className="text-[#157F3D]" />} onClick={() => openChange(item, 'IN')}>
            In
          </Button>
          <Button
            variant="secondary"
            size="compact"
            icon={<ArrowUpToLine size={13} className="text-[#B91C1C]" />}
            onClick={() => openChange(item, 'OUT')}
            disabled={item.isOutOfStock}
          >
            Out
          </Button>
          <Button
            variant="ghost"
            size="icon"
            tooltip="Edit details"
            aria-label={`Edit ${item.sku}`}
            icon={<Pencil size={14} strokeWidth={1.5} />}
            onClick={() => openEdit(item)}
          />
          <Button
            variant="ghost"
            size="icon"
            tooltip="History"
            aria-label={`History of ${item.sku}`}
            icon={<History size={14} strokeWidth={1.5} />}
            onClick={() => navigate(`/warehouse/history?search=${encodeURIComponent(item.sku)}`)}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Stock Inventory
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Manage solar hardware SKUs, inward stock receipts, and threshold alerts
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={items}
        rowKey="id"
        failed={isLoadingError}
        loading={isLoading}
        onRowClick={(item) => setDrawerItem(item)}
        pagination={{ pageSize: 12 }}
        emptyTitle={isError ? 'Could not load stock' : stock.length ? 'No matching items' : 'No stock items yet'}
        emptyDescription="Add inventory items matching your installer BOM SKUs."
        emptyActionLabel="Add Item"
        onEmptyAction={openAdd}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search SKU or item name...',
          activeTab,
          onTabChange: setActiveTab,
          tabs: [{ key: 'ALL', label: 'All' }, ...CATEGORIES.map((c) => ({ key: c.value, label: c.label }))],
          filters: (
            <Select
              value={level}
              onChange={setLevel}
              className="w-full sm:w-auto min-w-[170px]"
              aria-label="Stock level"
              options={[
                { value: 'ALL', label: 'Any stock level' },
                { value: 'NEEDED', label: 'Low or out of stock' },
                { value: 'LOW_STOCK', label: 'Low stock' },
                { value: 'OUT_OF_STOCK', label: 'Out of stock' },
                { value: 'IN_STOCK', label: 'In stock' },
              ]}
            />
          ),
          rightExtra: (
            <Button
              variant="secondary"
              size="compact"
              icon={<Download size={14} strokeWidth={1.5} />}
              disabled={!items.length}
              onClick={() =>
                saveCsv(
                  'stock.csv',
                  ['SKU', 'Item', 'Category', 'Quantity', 'Unit', 'Low stock level', 'Status'],
                  items.map((i) => [i.sku, i.name, i.category, i.quantity, i.unit, i.lowStockThreshold, statusLabel(i)])
                )
              }
            >
              Export CSV
            </Button>
          ),
        }}
      />

      <SlideOverDrawer
        open={!!drawerItem}
        onClose={() => setDrawerItem(null)}
        title={drawerItem?.name || ''}
        subtitle={
          drawerItem ? (
            <>
              <span className="font-mono tabular-nums">{drawerItem.sku}</span>
              <StatusBadge status={statusOf(drawerItem)} label={statusLabel(drawerItem)} />
            </>
          ) : null
        }
      >
        {drawerItem && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 tabular-nums">
              <div className="p-3.5 rounded-[8px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Available</div>
                <div className="text-[20px] font-semibold mt-1">{drawerItem.quantity} {drawerItem.unit}</div>
              </div>
              <div className="p-3.5 rounded-[8px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)]">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">Low Threshold</div>
                <div className="text-[20px] font-semibold mt-1">{drawerItem.lowStockThreshold} {drawerItem.unit}</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={<ArrowDownToLine size={14} />} onClick={() => { openChange(drawerItem, 'IN'); setDrawerItem(null); }}>
                Stock In
              </Button>
              <Button variant="secondary" disabled={drawerItem.isOutOfStock} icon={<ArrowUpToLine size={14} />} onClick={() => { openChange(drawerItem, 'OUT'); setDrawerItem(null); }}>
                Stock Out
              </Button>
              <Button variant="ghost" icon={<History size={14} />} onClick={() => navigate(`/warehouse/history?search=${encodeURIComponent(drawerItem.sku)}`)}>
                View History
              </Button>
              <Button variant="ghost" icon={<Pencil size={14} />} onClick={() => openEdit(drawerItem)}>
                Edit Details
              </Button>
            </div>
          </div>
        )}
      </SlideOverDrawer>

      <Modal
        title={`Stock Transaction — ${selected?.name || ''} (${selected?.sku || ''})`}
        open={!!selected}
        onCancel={() => setSelected(null)}
        footer={null}
        width={480}
        forceRender
      >
        <Form form={form} layout="vertical" validateTrigger={['onBlur', 'onSubmit']} requiredMark={false} onFinish={(values) => change.mutate(values)}>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item name="type" label="Transaction Type" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'IN', label: 'Stock IN (+)' },
                  { value: 'OUT', label: 'Stock OUT (-)' },
                  { value: 'ADJUSTMENT', label: 'Adjustment' },
                ]}
              />
            </Form.Item>
            <Form.Item
              name="quantity"
              label="Quantity"
              dependencies={['type']}
              rules={[
                { required: true, message: 'Enter quantity' },
                {
                  validator: (_, value) => {
                    if (value == null) return Promise.resolve();
                    if (type !== 'ADJUSTMENT' && value <= 0) return Promise.reject(new Error('Must be above zero'));
                    if (value === 0) return Promise.reject(new Error('Cannot be zero'));
                    return newQuantity < 0 ? Promise.reject(new Error(`Only ${selected?.quantity} in stock`)) : Promise.resolve();
                  },
                },
              ]}
            >
              <InputNumber className="w-full tabular-nums" />
            </Form.Item>
          </div>
          <Form.Item name="reference" label="Reference (Invoice or Customer Code)" rules={[{ required: true, message: 'Enter a reference' }]}>
            <Input maxLength={100} placeholder="e.g. SUP-INV-2041" />
          </Form.Item>
          <Form.Item name="notes" label="Notes">
            <Input.TextArea rows={2} maxLength={500} />
          </Form.Item>
          <div className="text-[12.5px] text-[#6E6E73] bg-[#F9FAFB] px-3 py-2 rounded-[8px] tabular-nums">
            Current: <strong>{selected?.quantity}</strong> → Projected: <strong>{newQuantity}</strong> {selected?.unit}
          </div>
          <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setSelected(null)} disabled={change.isPending}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={change.isPending}>
              Confirm Transaction
            </Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title={editing ? `Edit ${editing.sku}` : 'Add Stock Item'}
        open={addOpen}
        onCancel={() => setAddOpen(false)}
        footer={null}
        width={480}
        forceRender
      >
        <Form
          form={addForm}
          layout="vertical"
          validateTrigger={['onBlur', 'onSubmit']}
          requiredMark={false}
          initialValues={{ category: 'PANEL', unit: 'pcs', quantity: 0, lowStockThreshold: 10 }}
          onFinish={(values) => add.mutate(values)}
        >
          <Form.Item
            name="sku"
            label="SKU"
            extra={editing ? 'Surveys and dispatches use this SKU, so it stays the same.' : 'Match the installer BOM SKU so parts link automatically at dispatch.'}
            rules={[{ required: true, whitespace: true, message: 'Enter the SKU' }]}
          >
            <Input maxLength={60} className="font-mono" disabled={!!editing} />
          </Form.Item>
          <Form.Item name="name" label="Item Name" rules={[{ required: true, whitespace: true, message: 'Enter the name' }]}>
            <Input maxLength={200} />
          </Form.Item>
          <div className="grid grid-cols-2 gap-x-4">
            <Form.Item name="category" label="Category">
              <Select options={CATEGORIES} />
            </Form.Item>
            <Form.Item name="unit" label="Unit" rules={[{ required: true, whitespace: true, message: 'Enter the unit' }]}>
              <Input maxLength={20} />
            </Form.Item>
            <Form.Item name="quantity" label="Quantity in Stock" extra={editing && 'Change it with In, Out or an adjustment.'} rules={[{ required: true, message: 'Enter quantity' }]}>
              <InputNumber className="w-full tabular-nums" min={0} disabled={!!editing} />
            </Form.Item>
            <Form.Item name="lowStockThreshold" label="Low Stock Threshold" rules={[{ required: true, message: 'Enter level' }]}>
              <InputNumber className="w-full tabular-nums" min={0} />
            </Form.Item>
          </div>
          <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-[rgba(0,0,0,0.07)]">
            <Button variant="secondary" onClick={() => setAddOpen(false)} disabled={add.isPending}>
              Cancel
            </Button>
            <Button variant="primary" type="submit" loading={add.isPending}>
              {editing ? 'Save Changes' : 'Add Item'}
            </Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};

export default StockInventory;
