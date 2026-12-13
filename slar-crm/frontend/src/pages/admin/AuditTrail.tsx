import React, { useMemo, useState } from 'react';
import { Select, DatePicker } from 'antd';
import { Download, User, Settings, Lock } from 'lucide-react';
import { DataTable } from '../../components/ui/DataTable';
import { Button } from '../../components/ui/Button';
import { StatusBadge } from '../../components/ui/Badge';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { usePageHeader } from '../../components/ui/PageHeaderContext';
import { saveCsv } from '../../lib/documents';

const { RangePicker } = DatePicker;

const mockAudit = [
  { id: 'LOG-419992', ts: '2026-03-22 11:30:10', actor: 'Admin Master', action: 'DEACTIVATE_USER', target: 'suresh.m@lohia.com', ip: '102.45.11.2', status: 'REJECTED' },
  { id: 'LOG-419991', ts: '2026-03-22 11:15:05', actor: 'System CRON', action: 'SLA_ESCALATE_CRITICAL', target: 'CUST-8007', ip: 'Localhost', status: 'CRITICAL' },
  { id: 'LOG-419990', ts: '2026-03-22 10:45:00', actor: 'Vikram Singh', action: 'MARK_COMPLETED', target: 'CUST-8006 (Installation)', ip: '192.168.1.10', status: 'COMPLETED' },
  { id: 'LOG-419989', ts: '2026-03-21 16:20:11', actor: 'Admin Master', action: 'MODIFY_CONFIG', target: 'Subsidy Parameters', ip: '102.45.11.2', status: 'WARNING' },
  { id: 'LOG-419988', ts: '2026-03-21 14:10:00', actor: 'Priya Patel', action: 'REASSIGN_DEALER', target: 'DLR-902', ip: '45.10.88.1', status: 'WARNING' },
  { id: 'LOG-419987', ts: '2026-03-20 09:00:15', actor: 'System CRON', action: 'GENERATE_BOM', target: 'CUST-8004', ip: 'Localhost', status: 'COMPLETED' },
];

const AuditTrail: React.FC = () => {
  const [searchText, setSearchText] = useState('');
  const [scopeTab, setScopeTab] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [selectedLog, setSelectedLog] = useState<any>(null);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return mockAudit.filter((row) => {
      const matchQ =
        !q ||
        row.id.toLowerCase().includes(q) ||
        row.actor.toLowerCase().includes(q) ||
        row.action.toLowerCase().includes(q) ||
        row.target.toLowerCase().includes(q);
      const matchTab =
        scopeTab === 'ALL' ||
        (scopeTab === 'CRITICAL' && (row.status === 'CRITICAL' || row.status === 'REJECTED')) ||
        (scopeTab === 'CRON' && row.actor.includes('CRON'));
      const matchCat =
        categoryFilter === 'ALL' ||
        (categoryFilter === 'USER_MANAGEMENT' && row.action.includes('USER')) ||
        (categoryFilter === 'CONFIG' && row.action.includes('CONFIG')) ||
        (categoryFilter === 'DB_AUTO' && row.actor.includes('CRON'));
      return matchQ && matchTab && matchCat;
    });
  }, [searchText, scopeTab, categoryFilter]);

  const handleExport = () => {
    saveCsv(
      'audit-trail.csv',
      ['Trace ID', 'Timestamp', 'Actor', 'Action', 'Target', 'Origin IP'],
      filtered.map((r) => [r.id, r.ts, r.actor, r.action, r.target, r.ip])
    );
  };

  usePageHeader(
    {
      breadcrumbs: ['Admin', 'Audit Trail'],
      title: 'Audit Trail',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          icon={<Download size={14} strokeWidth={1.75} />}
          onClick={handleExport}
        >
          Export Logs
        </Button>
      ),
    },
    [filtered]
  );

  const columns = [
    {
      title: 'Trace ID',
      dataIndex: 'id',
      key: 'id',
      render: (t: string) => <span className="font-mono text-[12px] text-[#6E6E73] tabular-nums">{t}</span>,
    },
    {
      title: 'Timestamp',
      dataIndex: 'ts',
      key: 'ts',
      width: 175,
      render: (t: string) => <span className="tabular-nums text-[#6E6E73]">{t}</span>,
    },
    {
      title: 'Actor',
      dataIndex: 'actor',
      key: 'actor',
      render: (t: string) => (
        <span className="inline-flex items-center gap-1.5 text-[#1D1D1F] dark:text-[#F5F5F7] font-medium">
          {t.includes('CRON') ? (
            <Settings size={14} strokeWidth={1.5} className="text-[#86868B]" />
          ) : (
            <User size={14} strokeWidth={1.5} className="text-[#86868B]" />
          )}
          {t}
        </span>
      ),
    },
    {
      title: 'Action',
      dataIndex: 'action',
      key: 'action',
      render: (t: string, r: any) => <StatusBadge status={r.status} label={t} />,
    },
    {
      title: 'Target',
      dataIndex: 'target',
      key: 'target',
      render: (t: string) => <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{t}</span>,
    },
    {
      title: 'Origin IP',
      dataIndex: 'ip',
      key: 'ip',
      render: (t: string) => <span className="text-[12px] text-[#6E6E73] font-mono tabular-nums">{t}</span>,
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Immutable Operations Ledger
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Tamper-evident record of system mutations, escalations, and automated jobs
        </p>
      </div>

      <DataTable
        columns={columns}
        dataSource={filtered}
        rowKey="id"
        onRowClick={(record) => setSelectedLog(record)}
        toolbar={{
          searchValue: searchText,
          onSearchChange: setSearchText,
          searchPlaceholder: 'Search IDs, actors, or actions...',
          activeTab: scopeTab,
          onTabChange: setScopeTab,
          tabs: [
            { key: 'ALL', label: 'All Events', count: mockAudit.length },
            {
              key: 'CRITICAL',
              label: 'Flagged',
              count: mockAudit.filter((r) => r.status === 'CRITICAL' || r.status === 'REJECTED').length,
            },
            { key: 'CRON', label: 'Automated', count: mockAudit.filter((r) => r.actor.includes('CRON')).length },
          ],
          filters: (
            <div className="flex flex-wrap items-center gap-2">
              <RangePicker />
              <Select
                value={categoryFilter}
                onChange={setCategoryFilter}
                style={{ minWidth: 170 }}
                options={[
                  { value: 'ALL', label: 'All Categories' },
                  { value: 'USER_MANAGEMENT', label: 'Identity & Access' },
                  { value: 'CONFIG', label: 'Configuration' },
                  { value: 'DB_AUTO', label: 'CRON Jobs' },
                ]}
              />
            </div>
          ),
        }}
      />

      <div className="text-center text-[12px] text-[#86868B] flex items-center justify-center gap-1.5">
        <Lock size={12} strokeWidth={1.5} />
        <span>Audit logs are append-only at the database layer and cannot be modified or deleted.</span>
      </div>

      <SlideOverDrawer
        open={!!selectedLog}
        onClose={() => setSelectedLog(null)}
        title={selectedLog?.action || ''}
        subtitle={
          selectedLog ? (
            <>
              <span className="font-mono tabular-nums">{selectedLog.id}</span>
              <StatusBadge status={selectedLog.status} />
            </>
          ) : null
        }
      >
        {selectedLog && (
          <div className="space-y-3 p-4 rounded-[10px] bg-[#F9FAFB] border border-[rgba(0,0,0,0.07)] text-[13.5px]">
            <div className="flex justify-between"><span className="text-[#6E6E73]">Timestamp</span><span className="tabular-nums font-medium">{selectedLog.ts}</span></div>
            <div className="flex justify-between"><span className="text-[#6E6E73]">Initiator</span><span className="font-medium">{selectedLog.actor}</span></div>
            <div className="flex justify-between"><span className="text-[#6E6E73]">Target</span><span className="font-medium">{selectedLog.target}</span></div>
            <div className="flex justify-between"><span className="text-[#6E6E73]">Origin IP</span><span className="font-mono tabular-nums">{selectedLog.ip}</span></div>
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
};

export default AuditTrail;
