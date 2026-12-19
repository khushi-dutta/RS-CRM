import React, { useState, useMemo } from 'react';
import { Alert, Input, Table, Select, DatePicker, message, Modal, Collapse } from 'antd';
import { CheckCircle2, XCircle, Trash2, User as UserIcon } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import backendApi from '../../lib/axios';
import { errorText } from '../../lib/documents';
import { useAuthStore } from '../../store/authStore';
import dayjs from 'dayjs';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { SegmentedTabs } from '../../components/ui/DataTable';
import { EmptyState } from '../../components/ui/EmptyState';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const { Option } = Select;
const { Panel } = Collapse;

const PetrolClaims: React.FC = () => {
  const queryClient = useQueryClient();
  const [selectedMonth, setSelectedMonth] = useState<dayjs.Dayjs | null>(dayjs());
  const [statusFilter, setStatusFilter] = useState<string>('PENDING');
  const [userFilter, setUserFilter] = useState<string>('ALL');

  const isAdmin = useAuthStore((s) => s.user?.role === 'ADMIN');
  // The claim, or one stretch of it, that is being rejected
  const [rejecting, setRejecting] = useState<{ id: string; index?: number; what: string } | null>(null);
  const [reason, setReason] = useState('');
  const failed = (fallback: string) => (err: unknown) => message.error(errorText(err, fallback));

  const { data: claimsData, isLoading, isError, error } = useQuery({
    queryKey: ['travel-logs', selectedMonth?.format('M'), selectedMonth?.format('YYYY'), statusFilter],
    queryFn: async () => {
      const params: any = {};
      if (selectedMonth) {
        params.month = selectedMonth.month() + 1;
        params.year = selectedMonth.year();
      }
      if (statusFilter !== 'ALL') {
        params.status = statusFilter;
      }
      const res = await backendApi.get('/travel-logs', { params });
      return res.data.data;
    },
  });

  const { data: globalPetrolRateData } = useQuery({
    queryKey: ['system-setting', 'PETROL_RATE_PER_KM'],
    queryFn: async () => {
      try {
        const res = await backendApi.get('/system-settings/PETROL_RATE_PER_KM');
        return parseFloat(res.data.data?.value || '5');
      } catch {
        return null;
      }
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, ...body }: { id: string; status: string; reason?: string }) =>
      backendApi.patch(`/travel-logs/${id}`, body),
    onSuccess: (_, { status }) => {
      message.success(status === 'REJECTED' ? 'Claim rejected' : 'Claim approved');
      setRejecting(null);
      queryClient.invalidateQueries({ queryKey: ['travel-logs'] });
    },
    onError: failed('The claim was not changed. Please try again.'),
  });

  const updateSegmentMutation = useMutation({
    mutationFn: async ({ id, index, ...body }: { id: string; index: number; status: string; reason?: string }) =>
      backendApi.patch(`/travel-logs/${id}/segment/${index}`, body),
    onSuccess: (_, { status }) => {
      message.success(status === 'REJECTED' ? 'Stretch rejected' : 'Stretch approved');
      setRejecting(null);
      queryClient.invalidateQueries({ queryKey: ['travel-logs'] });
    },
    onError: failed('The stretch was not changed. Please try again.'),
  });

  const bulkApproveMutation = useMutation({
    mutationFn: async (logIds: string[]) =>
      backendApi.post('/travel-logs/bulk-approve', { logIds, status: 'APPROVED' }),
    onSuccess: () => {
      message.success('Claims approved');
      queryClient.invalidateQueries({ queryKey: ['travel-logs'] });
    },
    onError: failed('The claims were not approved. Please try again.'),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => backendApi.delete(`/travel-logs/${id}`),
    onSuccess: () => {
      message.success('Travel log deleted');
      queryClient.invalidateQueries({ queryKey: ['travel-logs'] });
    },
    onError: failed('The travel log was not deleted. Please try again.'),
  });

  const uniqueUsers = useMemo(() => {
    if (!claimsData) return [];
    const usersMap = new Map();
    claimsData.forEach((claim: any) => {
      if (claim.user && !usersMap.has(claim.user.id)) {
        usersMap.set(claim.user.id, claim.user);
      }
    });
    return Array.from(usersMap.values());
  }, [claimsData]);

  const groupedClaims = useMemo(() => {
    if (!claimsData) return {};

    let filteredData = claimsData;
    if (userFilter !== 'ALL') {
      filteredData = claimsData.filter((c: any) => c.userId === userFilter);
    }

    const groups: Record<string, { user: any; totalPendingAmount: number; claims: any[] }> = {};

    filteredData.forEach((claim: any) => {
      if (!claim.user) return;
      const uid = claim.user.id;
      if (!groups[uid]) {
        groups[uid] = { user: claim.user, totalPendingAmount: 0, claims: [] };
      }
      groups[uid].claims.push(claim);

      // The claim's own amount, at the rate of the day it was filed: that is what approving it pays
      if (claim.status === 'PENDING') groups[uid].totalPendingAmount += claim.petrolAmount || 0;
    });

    return groups;
  }, [claimsData, userFilter]);

  const handleGlobalBulkApprove = () => {
    if (!claimsData || claimsData.length === 0) return;

    let pendingClaims = claimsData.filter((c: any) => c.status === 'PENDING');
    if (userFilter !== 'ALL') {
      pendingClaims = pendingClaims.filter((c: any) => c.userId === userFilter);
    }

    if (pendingClaims.length === 0) {
      message.info('No pending claims to approve for current filters.');
      return;
    }

    const affectedUserNames = Array.from(new Set(pendingClaims.map((c: any) => c.user?.name))).filter(Boolean);
    const pendingIds = pendingClaims.map((c: any) => c.id);

    Modal.confirm({
      title: 'Approve All Pending Claims?',
      content: (
        <div>
          <p>Approve <strong>{pendingIds.length}</strong> pending travel claims?</p>
          <ul className="list-disc pl-5 mt-1 text-[13px] text-[#6E6E73]">
            {affectedUserNames.map((name: any, idx) => (
              <li key={idx}>{name}</li>
            ))}
          </ul>
        </div>
      ),
      okText: 'Approve All',
      onOk: () => bulkApproveMutation.mutate(pendingIds),
    });
  };

  usePageHeader(
    {
      breadcrumbs: ['Finance', 'Petrol Claims'],
      title: 'Petrol Claims',
      primaryAction: (
        <Button
          variant="primary"
          size="compact"
          disabled={(statusFilter !== 'PENDING' && statusFilter !== 'ALL') || isLoading}
          onClick={handleGlobalBulkApprove}
        >
          Approve Displayed Pending
        </Button>
      ),
    },
    [statusFilter, isLoading, claimsData, userFilter]
  );

  const handleUserBulkApprove = (e: React.MouseEvent, userName: string, pendingAmount: number, pendingIds: string[]) => {
    e.stopPropagation();
    if (pendingIds.length === 0) return;

    Modal.confirm({
      title: `Approve Claims for ${userName}?`,
      content: (
        <div>
          <p>Approve <strong>{pendingIds.length}</strong> pending claims for <strong>{userName}</strong>?</p>
          <p className="mt-2 tabular-nums">
            Total payout: <strong className="text-[#157F3D]">₹{pendingAmount.toFixed(2)}</strong>
          </p>
        </div>
      ),
      okText: 'Approve',
      onOk: () => bulkApproveMutation.mutate(pendingIds),
    });
  };

  const openReject = (target: { id: string; index?: number; what: string }) => {
    setReason('');
    setRejecting(target);
  };
  const sendRejection = () => {
    if (!rejecting) return;
    const body = { id: rejecting.id, status: 'REJECTED', reason: reason.trim() };
    if (rejecting.index === undefined) updateStatusMutation.mutate(body);
    else updateSegmentMutation.mutate({ ...body, index: rejecting.index });
  };

  const columns = [
    {
      title: 'Date',
      dataIndex: 'date',
      key: 'date',
      render: (date: string) => <span className="tabular-nums">{dayjs(date).format('DD MMM YYYY')}</span>,
    },
    {
      title: 'Distance',
      dataIndex: 'totalDistanceKm',
      key: 'distance',
      render: (km: number) => <span className="tabular-nums font-medium">{km.toFixed(2)} km</span>,
    },
    {
      title: 'Amount',
      dataIndex: 'petrolAmount',
      key: 'amount',
      render: (amount: number) => <span className="font-semibold tabular-nums">₹{(amount || 0).toFixed(2)}</span>,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      key: 'status',
      render: (status: string, record: any) => (
        <div>
          <StatusBadge status={status} />
          {status === 'REJECTED' && record.routeDetails?.[0]?.rejectReason && (
            <div className="text-[11.5px] text-[#6E6E73] mt-1 max-w-[220px] whitespace-normal">{record.routeDetails[0].rejectReason}</div>
          )}
        </div>
      ),
    },
    {
      title: 'Actions',
      key: 'actions',
      align: 'right' as const,
      render: (_: any, record: any) => (
        <div className="flex items-center justify-end gap-1">
          {record.status === 'PENDING' && (
            <>
              <Button
                variant="secondary"
                size="compact"
                icon={<CheckCircle2 size={13} className="text-[#157F3D]" />}
                onClick={() => updateStatusMutation.mutate({ id: record.id, status: 'APPROVED' })}
              >
                Approve
              </Button>
              <Button
                variant="destructive"
                size="compact"
                icon={<XCircle size={13} />}
                onClick={() => openReject({ id: record.id, what: `the claim of ${dayjs(record.date).format('D MMM')}` })}
              >
                Reject
              </Button>
            </>
          )}
          {isAdmin && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete log"
              onClick={() =>
                Modal.confirm({
                  title: 'Delete this travel log?',
                  content: 'This cannot be undone.',
                  okText: 'Delete',
                  okType: 'danger',
                  onOk: () => deleteMutation.mutate(record.id),
                })
              }
              icon={<Trash2 size={14} className="text-[#B91C1C]" />}
            />
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Petrol & Travel Claims
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0">
          Verify field visit route segments and approve reimbursement claims{globalPetrolRateData ? ` (₹${globalPetrolRateData}/km now)` : ''}
        </p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { key: 'PENDING', label: 'Pending' },
              { key: 'APPROVED', label: 'Approved' },
              { key: 'REJECTED', label: 'Rejected' },
              { key: 'ALL', label: 'All' },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <DatePicker
              picker="month"
              value={selectedMonth}
              onChange={setSelectedMonth}
              allowClear={false}
              className="w-40"
            />
            <Select showSearch value={userFilter} onChange={setUserFilter} className="w-56" optionFilterProp="children">
              <Option value="ALL">All Team Members</Option>
              {uniqueUsers.map((u: any) => (
                <Option key={u.id} value={u.id}>
                  {u.name}
                </Option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {isError ? (
        <Alert type="error" showIcon message={errorText(error, 'The petrol claims could not be loaded')} />
      ) : isLoading ? (
        <div className="space-y-3">
          <div className="h-20 rounded-[12px] skeleton-shimmer" />
          <div className="h-20 rounded-[12px] skeleton-shimmer" />
        </div>
      ) : Object.keys(groupedClaims).length === 0 ? (
        <Card>
          <EmptyState title="No travel logs found" description="No petrol claims match the selected month and status." />
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {Object.entries(groupedClaims).map(([userId, group]) => {
            const pendingIds = group.claims.filter((c) => c.status === 'PENDING').map((c) => c.id);

            const header = (
              <div className="flex flex-wrap justify-between items-center gap-3 w-full pr-2">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#EAF3FF] flex items-center justify-center text-[#0071E3]">
                    <UserIcon size={15} strokeWidth={1.5} />
                  </div>
                  <div>
                    <div className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] leading-tight">
                      {group.user.name}
                    </div>
                    <div className="text-[11px] uppercase tracking-[0.04em] text-[#6E6E73]">
                      {group.user?.role?.replace(/_/g, ' ') || 'EMPLOYEE'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right tabular-nums">
                    <div className="text-[11px] uppercase tracking-[0.04em] text-[#6E6E73]">Pending</div>
                    <div className={`text-[14px] font-semibold ${group.totalPendingAmount > 0 ? 'text-[#B45309]' : 'text-[#86868B]'}`}>
                      ₹{group.totalPendingAmount.toFixed(2)}
                    </div>
                  </div>
                  {group.totalPendingAmount > 0 && (
                    <Button
                      variant="primary"
                      size="compact"
                      onClick={(e) => handleUserBulkApprove(e, group.user.name, group.totalPendingAmount, pendingIds)}
                    >
                      Approve All
                    </Button>
                  )}
                </div>
              </div>
            );

            return (
              <Collapse
                key={userId}
                className="bg-white dark:bg-[#1C1C1E] shadow-card border-0 rounded-[12px] overflow-hidden"
              >
                <Panel header={header} key="1" className="border-b-0">
                  <Table
                    columns={columns}
                    dataSource={group.claims}
                    rowKey="id"
                    pagination={false}
                    size="small"
                    scroll={{ x: 'max-content' }}
                    expandable={{
                      expandedRowRender: (record: any) => (
                        <div className="bg-[#F9FAFB] dark:bg-white/5 p-4 rounded-[10px] border border-[rgba(0,0,0,0.07)] ml-4 space-y-2">
                          <div className="text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">
                            Route Segments
                          </div>
                          {record.routeDetails?.map((stop: any, idx: number) => {
                            if (idx === 0) return null;
                            const prevStop = record.routeDetails[idx - 1];
                            return (
                              <div
                                key={idx}
                                className={`flex flex-wrap items-center justify-between gap-3 p-3 bg-white dark:bg-[#1C1C1E] rounded-[8px] border border-[rgba(0,0,0,0.07)] ${
                                  stop.status === 'REJECTED' ? 'opacity-50' : ''
                                }`}
                              >
                                <div className={`text-[13px] ${stop.status === 'REJECTED' ? 'line-through' : ''}`}>
                                  <div className="text-[#6E6E73]">
                                    From: <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{prevStop.name || `Lat: ${prevStop.lat.toFixed(4)}`}</span>
                                  </div>
                                  <div className="text-[#6E6E73] flex flex-wrap items-center gap-2">
                                    <span>
                                      To: <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{stop.name || `Lat: ${stop.lat.toFixed(4)}`}</span>
                                    </span>
                                    {stop.verificationStatus && (
                                      <Badge
                                        variant={
                                          stop.verificationStatus === 'VERIFIED'
                                            ? 'success'
                                            : stop.verificationStatus === 'OFFICE'
                                            ? 'info'
                                            : stop.verificationStatus === 'SCHEDULED_ONLY'
                                            ? 'warning'
                                            : 'danger'
                                        }
                                      >
                                        {stop.verificationStatus === 'VERIFIED'
                                          ? `Visit Verified${stop.matchedVisitName ? `: ${stop.matchedVisitName}` : ''}`
                                          : stop.verificationStatus === 'OFFICE'
                                          ? 'Office Location'
                                          : stop.verificationStatus === 'SCHEDULED_ONLY'
                                          ? `Scheduled Only${stop.matchedVisitName ? ` (${stop.matchedVisitName})` : ''}`
                                          : 'Unverified Stop'}
                                      </Badge>
                                    )}
                                    {typeof stop.distanceFromVisitMeters === 'number' && (
                                      <span className="text-[11px] text-[#86868B] tabular-nums">
                                        ({stop.distanceFromVisitMeters} m from visit)
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2.5">
                                  {stop.status === 'APPROVED' && <StatusBadge status="APPROVED" />}
                                  {stop.status === 'REJECTED' && <StatusBadge status="REJECTED" />}
                                  {stop.status === 'REJECTED' && stop.rejectReason && <span className="text-[11.5px] text-[#6E6E73]">{stop.rejectReason}</span>}
                                  {(!stop.status || stop.status === 'PENDING') && record.status === 'PENDING' && (
                                    <div className="flex gap-1">
                                      <Button
                                        variant="secondary"
                                        size="icon"
                                        aria-label="Approve this stretch"
                                        onClick={() => updateSegmentMutation.mutate({ id: record.id, index: idx, status: 'APPROVED' })}
                                        icon={<CheckCircle2 size={14} className="text-[#157F3D]" />}
                                      />
                                      <Button
                                        variant="destructive"
                                        size="icon"
                                        aria-label="Reject this stretch"
                                        onClick={() => openReject({ id: record.id, index: idx, what: `the stretch to ${stop.name || 'this stop'}` })}
                                        icon={<XCircle size={14} />}
                                      />
                                    </div>
                                  )}
                                  <span className="px-2.5 py-0.5 rounded-full bg-[#EAF3FF] text-[#0062C4] text-[12px] font-medium tabular-nums">
                                    {stop.distanceFromPrev?.toFixed(2)} km
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                          {record.notes && (
                            <div className="pt-1 text-[12.5px] text-[#6E6E73]">
                              <strong className="text-[#1D1D1F]">Notes:</strong> {record.notes}
                            </div>
                          )}
                        </div>
                      ),
                    }}
                  />
                </Panel>
              </Collapse>
            );
          })}
        </div>
      )}

      <Modal
        title={`Reject ${rejecting?.what || ''}`}
        open={!!rejecting}
        onCancel={() => setRejecting(null)}
        onOk={sendRejection}
        okText="Reject"
        okButtonProps={{ danger: true, disabled: !reason.trim() }}
        confirmLoading={updateStatusMutation.isPending || updateSegmentMutation.isPending}
      >
        <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5" htmlFor="reject-reason">
          Reason (the person who claimed is told)
        </label>
        <Input.TextArea id="reject-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Modal>
    </div>
  );
};

export default PetrolClaims;
