import React, { useMemo } from 'react';
import { Package, AlertTriangle, XCircle, Truck } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import backendApi from '../../lib/axios';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip as RechartsTooltip, Legend } from 'recharts';
import { Card, KpiCard, KpiStrip } from '../../components/ui/Card';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { LoadError } from '../../components/ui/LoadError';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const COLORS = ['#22C55E', '#F59E0B', '#EF4444'];

const READINESS = [
  { status: 'READY_TO_DISPATCH', name: 'Fully Ready' },
  { status: 'PARTIAL', name: 'Partial Stock' },
  { status: 'BLOCKED', name: 'Waiting Restock' },
];

function shortages(pipeline: any[]) {
  const parts = new Map<string, any>();
  for (const { items } of pipeline) {
    for (const item of items) {
      const part = parts.get(item.sku) || {
        sku: item.sku,
        item: item.itemName,
        unit: item.unit,
        available: item.availableQty,
        needed: 0,
        neededFor: 0,
      };
      part.needed += item.quantity;
      part.neededFor += 1;
      parts.set(item.sku, part);
    }
  }
  return [...parts.values()]
    .map((part) => ({ ...part, shortage: part.needed - part.available }))
    .filter((part) => part.shortage > 0)
    .sort((x, y) => y.neededFor - x.neededFor || y.shortage - x.shortage)
    .slice(0, 10);
}

const Dashboard: React.FC = () => {
  const navigate = useNavigate();

  usePageHeader({
    breadcrumbs: ['Warehouse', 'Overview'],
    title: 'Warehouse Overview',
    primaryAction: (
      <Button
        variant="primary"
        size="compact"
        icon={<Truck size={14} strokeWidth={1.75} />}
        onClick={() => navigate('/warehouse/pipeline')}
      >
        Dispatch Pipeline
      </Button>
    ),
  });

  const stockQuery = useQuery<any[]>({
    queryKey: ['warehouse-stock'],
    queryFn: async () => (await backendApi.get('/warehouse/stock')).data.data,
    refetchInterval: 30000,
  });
  const pipelineQuery = useQuery<any[]>({
    queryKey: ['warehouse-pipeline'],
    queryFn: async () => (await backendApi.get('/warehouse/pipeline')).data.data,
    refetchInterval: 30000,
  });

  const stock = stockQuery.data || [];
  const stats = {
    inStock: stock.filter((i) => !i.isOutOfStock).length,
    lowStock: stock.filter((i) => i.isLowStock && !i.isOutOfStock).length,
    outOfStock: stock.filter((i) => i.isOutOfStock).length,
    readyOrders: (pipelineQuery.data || []).filter((p) => p.pipelineStatus === 'READY_TO_DISPATCH').length,
  };
  const pipeline = pipelineQuery.data || [];
  const neededItems = useMemo(() => shortages(pipelineQuery.data || []), [pipelineQuery.data]);
  const readiness = READINESS.map(({ status, name }) => ({
    name,
    value: pipeline.filter((p) => p.pipelineStatus === status).length,
  }));

  const shortageColumns = [
    {
      title: 'Rank',
      width: 64,
      render: (_: any, __: any, idx: number) => <span className="font-semibold text-[#86868B] tabular-nums">#{idx + 1}</span>,
    },
    {
      title: 'Item Name',
      dataIndex: 'item',
      key: 'item',
      render: (text: string, part: any) => (
        <div>
          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{text}</div>
          <div className="text-[11.5px] text-[#6E6E73] font-mono tabular-nums">{part.sku}</div>
        </div>
      ),
    },
    {
      title: 'Shortage Qty',
      dataIndex: 'shortage',
      key: 'shortage',
      render: (val: number, part: any) => (
        <span className="text-[#B91C1C] font-semibold tabular-nums">
          {val} {part.unit}
        </span>
      ),
    },
    {
      title: 'Orders Affected',
      dataIndex: 'neededFor',
      key: 'neededFor',
      align: 'right' as const,
      render: (val: number) => <StatusBadge status="INFO" dot={false} label={`${val} customer${val === 1 ? '' : 's'}`} />,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Warehouse Dashboard
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Inventory health, material shortages, and installation dispatch readiness
        </p>
      </div>

      <LoadError queries={[stockQuery, pipelineQuery]} message="Some figures could not be loaded" />

      <KpiStrip cols={4}>
        <KpiCard label="Items In Stock" value={stats.inStock} loading={stockQuery.isLoading} failed={stockQuery.isLoadingError} trend="Available SKUs" trendVariant="success" icon={<Package size={16} strokeWidth={1.5} />} />
        <KpiCard label="Low Stock Items" value={stats.lowStock} loading={stockQuery.isLoading} failed={stockQuery.isLoadingError} trend={stats.lowStock > 0 ? 'Reorder soon' : 'Healthy'} trendVariant={stats.lowStock > 0 ? 'warning' : 'neutral'} icon={<AlertTriangle size={16} strokeWidth={1.5} />} />
        <KpiCard label="Out of Stock" value={stats.outOfStock} loading={stockQuery.isLoading} failed={stockQuery.isLoadingError} trend={stats.outOfStock > 0 ? 'Blocking dispatch' : 'None'} trendVariant={stats.outOfStock > 0 ? 'danger' : 'neutral'} icon={<XCircle size={16} strokeWidth={1.5} />} />
        <KpiCard label="Ready to Dispatch" value={stats.readyOrders} loading={pipelineQuery.isLoading} failed={pipelineQuery.isLoadingError} trend="Full BOM ready" trendVariant="info" icon={<Truck size={16} strokeWidth={1.5} />} onClick={() => navigate('/warehouse/pipeline')} />
      </KpiStrip>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card
          title="Dispatch Readiness"
          subtitle="Customers waiting by stock status"
          loading={pipelineQuery.isLoading}
          failed={pipelineQuery.isLoadingError}
          empty={!pipeline.length}
          emptyTitle="No customers waiting for parts"
        >
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={readiness} cx="50%" cy="46%" innerRadius={58} outerRadius={80} paddingAngle={4} dataKey="value">
                  {readiness.map((_, index) => (
                    <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <RechartsTooltip formatter={(value: any, name: any) => [value, name]} />
                <Legend verticalAlign="bottom" height={32} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card
          title="Most-Needed Shortages"
          subtitle="Parts blocking active BOMs"
          loading={pipelineQuery.isLoading}
          failed={pipelineQuery.isLoadingError}
          className="lg:col-span-2 min-w-0"
          noPadding
        >
          <DataTable
            dataSource={neededItems}
            columns={shortageColumns}
            rowKey="sku"
            pagination={false}
            emptyTitle="No part shortages"
            emptyDescription="All required BOM components are currently in stock."
          />
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
