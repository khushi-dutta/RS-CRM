import React, { useEffect, useState } from 'react';
import { Input, Modal, Result, Select, Spin, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { errorText } from '../../lib/documents';
import { Button } from '../../components/ui/Button';

export type Person = { id: string; name: string; phone: string | null };
export type BoardCustomer = {
  id: string;
  name: string;
  customerCode: string;
  phone: string;
  city: string;
  dealerId: string | null;
  dealer: string | null;
  stage: Stage;
  since: string;
  daysInStage: number;
  delayFlag: 'RED' | 'AMBER' | 'GREEN';
  assignee: Person | null;
  value: number;
  due: number;
};
export type Escalation = {
  id: string;
  kind: 'CUSTOMER' | 'TASK';
  customer: { id: string; name: string; customerCode: string; dealerId: string | null } | null;
  task: string | null;
  stage: Stage | null;
  assignee: Person | null;
  delayDays: number;
  severity: 'CRITICAL' | 'WARNING';
  lastEventAt: string | null;
};
export type TeamMember = {
  id: string;
  name: string;
  phone: string | null;
  role: 'SALESPERSON' | 'DOCUMENTATION' | 'INSTALLATION';
  activeCount: number;
  completedCount: number;
  avgDays: number | null;
  overdueCount: number;
  work: { id: string; name: string; code: string; step: string; since: string; late: boolean }[];
};
export type Revenue = { proposed: number; invoiced: number; collected: number };
export type Target = { id: string; name: string; dealerId: string | null; stage: Stage; assignee: Person | null };

export const STAGES = [
  { key: 'DOCUMENTS', label: 'Documentation' },
  { key: 'SURVEY', label: 'Site Survey' },
  { key: 'MATERIAL', label: 'Material' },
  { key: 'INSTALLATION', label: 'Installation' },
  { key: 'PAYMENT', label: 'Payment' },
  { key: 'COMPLETED', label: 'Completed' },
] as const;
export type Stage = (typeof STAGES)[number]['key'];

export const humanize = (code: string) => code.charAt(0) + code.slice(1).toLowerCase().replace(/_/g, ' ');
export const stageLabel = (stage: string) => STAGES.find((s) => s.key === stage)?.label ?? humanize(stage);
export const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
export const shortRupees = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 1 }).format(amount);
export const rupees = (amount: number) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);

const STAGE_ROLE: Partial<Record<Stage, { field: string; role: string; title: string }>> = {
  DOCUMENTS: { field: 'assignedDocumentation', role: 'DOCUMENTATION', title: 'Documentation officer' },
  SURVEY: { field: 'assignedInstallation', role: 'INSTALLATION', title: 'Installer' },
  INSTALLATION: { field: 'assignedInstallation', role: 'INSTALLATION', title: 'Installer' },
  PAYMENT: { field: 'assignedAccountant', role: 'ACCOUNTANT', title: 'Accountant' },
};
export const canReassign = (stage: Stage | null) => !!stage && !!STAGE_ROLE[stage];
export const assigneeName = (c: { stage: Stage | null; assignee: Person | null }) =>
  c.assignee?.name ?? (c.stage === 'MATERIAL' ? 'Warehouse' : c.stage === 'COMPLETED' ? '' : 'Not assigned');

const useProjectHead = <T,>(path: string) =>
  useQuery({
    queryKey: ['customers', 'project-head', path],
    queryFn: async () => (await api.get(`/project-head/${path}`)).data.data as T,
    refetchInterval: 30000,
  });
export const useBoard = () => useProjectHead<BoardCustomer[]>('kanban');
export const useEscalations = () => useProjectHead<Escalation[]>('escalations');
export const useTeam = () => useProjectHead<TeamMember[]>('team-performance');
export const useReports = () => useProjectHead<{ revenue: Revenue }>('reports');

export const LoadError: React.FC<{ error: unknown; onRetry: () => void }> = ({ error, onRetry }) => (
  <Result
    status="error"
    title="This could not be loaded"
    subTitle={errorText(error, 'Please check your connection and try again.')}
    extra={<Button variant="primary" onClick={onRetry}>Try Again</Button>}
  />
);

export const NoteModal: React.FC<{ target: Target | null; mode: 'note' | 'resolve'; onClose: () => void }> = ({
  target,
  mode,
  onClose,
}) => {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  useEffect(() => setNote(''), [target?.id, mode]);
  const isResolve = mode === 'resolve';

  const save = useMutation({
    mutationFn: () => api.post(`/project-head/customer/${target!.id}/${isResolve ? 'resolve' : 'notes'}`, { note }),
    onSuccess: () => {
      message.success(isResolve ? 'Escalation resolved' : 'Note added');
      onClose();
    },
    onError: (err) => message.error(errorText(err, 'This was not saved. Please try again.')),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
  });

  return (
    <Modal
      title={isResolve ? `Resolve Escalation — ${target?.name ?? ''}` : `Add Note — ${target?.name ?? ''}`}
      open={!!target}
      onCancel={onClose}
      footer={null}
      width={480}
    >
      <p className="text-[13px] text-[#6E6E73] mb-3">
        {isResolve
          ? 'Clears this escalation from the active queue until another stage crosses SLA thresholds.'
          : 'Appends an operations note visible on the customer timeline.'}
      </p>
      <Input.TextArea
        rows={4}
        maxLength={1000}
        showCount
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={isResolve ? 'Describe resolution action...' : 'Write your note...'}
        aria-label="Note"
      />
      <div className="flex justify-end gap-2 mt-6 pt-4 border-t border-[rgba(0,0,0,0.07)]">
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!note.trim()} loading={save.isPending} onClick={() => save.mutate()}>
          {isResolve ? 'Resolve' : 'Add Note'}
        </Button>
      </div>
    </Modal>
  );
};

export const ReassignModal: React.FC<{ target: Target | null; onClose: () => void }> = ({ target, onClose }) => {
  const queryClient = useQueryClient();
  const [personId, setPersonId] = useState<string>();
  useEffect(() => setPersonId(undefined), [target?.id]);
  const assignment = target ? STAGE_ROLE[target.stage] : undefined;

  const { data: people = [], isFetching, isError } = useQuery({
    queryKey: ['users', assignment?.role],
    queryFn: async () => (await api.get('/users', { params: { role: assignment!.role } })).data.data as any[],
    enabled: !!assignment,
  });

  const save = useMutation({
    mutationFn: () =>
      api.post('/project-head/reassign', { customerId: target!.id, roleType: assignment!.field, newUserId: personId }),
    onSuccess: () => {
      message.success(`${assignment!.title} assigned`);
      onClose();
    },
    onError: (err) => message.error(errorText(err, 'The assignment was not saved. Please try again.')),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
  });

  return (
    <Modal
      title={`${assignment?.title ?? 'Assign'} — ${target?.name ?? ''}`}
      open={!!assignment}
      onCancel={onClose}
      footer={null}
      width={440}
    >
      <div className="space-y-3 py-1">
        <div className="text-[13px] text-[#6E6E73]">
          Current assignee: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{target?.assignee?.name ?? 'Not assigned'}</strong>
        </div>
        <Select
          showSearch
          optionFilterProp="label"
          placeholder="Choose a team member"
          className="w-full"
          loading={isFetching}
          value={personId}
          onChange={setPersonId}
          notFoundContent={
            isFetching ? <Spin size="small" /> : isError ? 'The team could not be loaded' : 'No eligible operators found'
          }
          options={people
            .filter((p) => p.id !== target?.assignee?.id && (!p.dealerId || p.dealerId === target?.dealerId))
            .map((p) => ({ value: p.id, label: p.name }))}
        />
      </div>
      <div className="flex justify-end gap-2 mt-5 pt-4 border-t border-[rgba(0,0,0,0.07)]">
        <Button variant="secondary" onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button variant="primary" disabled={!personId} loading={save.isPending} onClick={() => save.mutate()}>
          Assign
        </Button>
      </div>
    </Modal>
  );
};
