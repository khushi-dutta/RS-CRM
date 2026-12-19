import React, { useEffect, useState } from 'react';
import { Alert, Input, Modal, Popconfirm, Progress, Select, Spin, Switch, message } from 'antd';
import { CheckCircle2, Download, FileText, RefreshCw, Trash2, Upload as UploadIcon } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { ACCEPTED_FILES, errorText, fileProblem, openDocument, saveFile, uploadCustomerFiles } from '../../lib/documents';
import { SlideOverDrawer } from '../../components/ui/SlideOverDrawer';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';

interface ChecklistDrawerProps {
  customer: { id: string; name: string; customerCode: string } | null;
  onClose: () => void;
}

const APPLICATION_STATUSES = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
];
const LOAN_STATUSES = [
  { value: 'PENDING', label: 'Pending' },
  { value: 'SUBMITTED', label: 'Submitted' },
  { value: 'SANCTIONED', label: 'Sanctioned' },
  { value: 'DISBURSED', label: 'Disbursed' },
];

const APPLICATIONS = [
  { title: 'PM Surya Ghar Scheme', number: 'pmSuryaAppNo', status: 'pmSuryaStatus', done: 'APPROVED', options: APPLICATION_STATUSES },
  { title: 'CM Scheme (State Level)', number: 'cmSchemeAppNo', status: 'cmSchemeStatus', done: 'APPROVED', options: APPLICATION_STATUSES, toggle: 'cmSchemeApplicable', none: 'Not applicable for this customer' },
  { title: 'Loan Application', number: 'loanAppNo', status: 'loanStatus', done: 'DISBURSED', options: LOAN_STATUSES, toggle: 'loanApplicable', none: 'No loan opted' },
  { title: 'Net Metering Process', number: 'netMeteringAppNo', status: 'netMeteringStatus', done: 'APPROVED', options: APPLICATION_STATUSES },
];

const PAPERS = [
  { label: 'Aadhaar (front)', type: 'AADHAAR_FRONT' },
  { label: 'Aadhaar (back)', type: 'AADHAAR_BACK' },
  { label: 'Electricity Bill', type: 'ELECTRICITY_BILL' },
  { label: 'Agreement', type: 'AGREEMENT' },
];

const FIELDS = APPLICATIONS.flatMap((a) => [a.number, a.status, ...(a.toggle ? [a.toggle] : [])]);

const ChecklistDrawer: React.FC<ChecklistDrawerProps> = ({ customer, onClose }) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<any>(null);
  const id = customer?.id;

  const checklist = useQuery({
    queryKey: ['documentation-checklist', id],
    queryFn: async () => (await api.get(`/documentation/checklist/${id}`)).data.data,
    enabled: !!id,
    refetchOnWindowFocus: false,
    staleTime: 0,
    gcTime: 0,
  });
  const documents = useQuery({
    queryKey: ['customer', id],
    queryFn: async () => (await api.get(`/customers/${id}`)).data.data,
    enabled: !!id,
  });

  useEffect(() => {
    setForm(checklist.data ? Object.fromEntries(FIELDS.map((f) => [f, checklist.data[f]])) : null);
  }, [checklist.data]);

  const dirty = !!form && !!checklist.data && FIELDS.some((f) => (form[f] ?? '') !== (checklist.data[f] ?? ''));
  useUnsavedChanges(dirty);

  const close = () => {
    if (!dirty) return onClose();
    Modal.confirm({
      title: 'Close without saving?',
      content: 'Your changes to this checklist are not saved yet.',
      okText: 'Close Without Saving',
      cancelText: 'Keep Editing',
      onOk: onClose,
    });
  };

  const save = useMutation({
    mutationFn: () => api.patch(`/documentation/checklist/${id}`, form),
    onSuccess: (res) => {
      message.success(res.data.data.completedAt ? 'All documents approved. Site survey can now proceed.' : 'Checklist saved');
      ['documentation-my-customers', 'customer', 'documentation-checklist'].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      );
      onClose();
    },
    onError: (err) => message.error(errorText(err, 'The checklist was not saved. Please try again.')),
  });

  const upload = useMutation({
    mutationFn: ({ type, files }: { type: string; files: File[] }) => uploadCustomerFiles(id!, type, files),
    onSuccess: () => {
      message.success('Document uploaded');
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
    },
    onError: (err) => message.error(errorText(err, 'The upload failed. Please try again.')),
  });

  const pickFiles = (type: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const problem = fileProblem(files);
    if (problem) message.error(problem);
    else if (files.length) upload.mutate({ type, files });
  };

  const downloadAll = useMutation({
    mutationFn: async () => {
      const res = await api.get(`/documents/customer/${id}/download-all`, { responseType: 'blob' });
      return { zip: res.data as Blob, missing: Number(res.headers['x-missing-files'] || 0) };
    },
    onSuccess: ({ zip, missing }) => {
      saveFile(zip, `${customer?.customerCode}-documents.zip`);
      // The ZIP lists the missing ones in MISSING_FILES.txt
      if (missing) message.warning(`${missing} file${missing === 1 ? ' is' : 's are'} missing from the ZIP. See MISSING_FILES.txt inside it.`, 8);
    },
    onError: (err: any) =>
      message.error(err?.response?.status === 502
        ? 'None of the files could be fetched from storage. Try again later.'
        : 'The documents could not be downloaded'),
  });

  const removeDocument = useMutation({
    mutationFn: (documentId: string) => api.delete(`/documents/${documentId}`),
    onSuccess: () => {
      message.success('Document deleted');
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
    },
    onError: (err) => message.error(errorText(err, 'The document was not deleted')),
  });

  const remakeAgreement = useMutation({
    mutationFn: () => api.post(`/documents/customer/${id}/agreement`),
    onSuccess: () => {
      message.success('The agreement was made again');
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
    },
    onError: (err) => message.error(errorText(err, 'The agreement could not be made')),
  });

  const active = form ? APPLICATIONS.filter((a) => !a.toggle || form[a.toggle]) : [];
  const percent = active.length ? Math.round((active.filter((a) => form[a.status] === a.done).length / active.length) * 100) : 0;
  const set = (changes: any) => setForm({ ...form, ...changes });
  const uploaded: any[] = documents.data?.documents || [];

  return (
    <SlideOverDrawer
      open={!!customer}
      onClose={close}
      width={600}
      title={`Documentation Checklist — ${customer?.name || ''}`}
      subtitle={customer ? <span className="font-mono tabular-nums">{customer.customerCode}</span> : null}
      footer={
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-[12.5px] font-medium text-[#6E6E73]">Completion</span>
            <Progress percent={percent} size="small" strokeColor="#0071E3" className="w-28 m-0" />
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
              Save Updates
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <Card
          title={
            <span className="inline-flex items-center gap-2">
              <FileText size={15} strokeWidth={1.5} className="text-[#0071E3]" /> Customer Documents
            </span>
          }
          extra={
            <Button
              variant="secondary"
              size="compact"
              icon={<Download size={13} strokeWidth={1.5} />}
              disabled={!uploaded.length}
              loading={downloadAll.isPending}
              onClick={() => downloadAll.mutate()}
            >
              Download ZIP
            </Button>
          }
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {PAPERS.map(({ label, type }) => {
              const found = uploaded.find((d) => d.type === type);
              return found ? (
                <Button
                  key={type}
                  variant="secondary"
                  size="compact"
                  icon={<CheckCircle2 size={14} className="text-[#157F3D]" />}
                  onClick={() => openDocument(found.id)}
                >
                  {label}
                </Button>
              ) : (
                <label
                  key={type}
                  className="h-8 px-3 rounded-[8px] flex items-center justify-center gap-2 text-[12.5px] font-medium border border-dashed border-[#F59E0B]/60 bg-[#FEF6E7]/50 text-[#B45309] cursor-pointer hover:bg-[#FEF6E7] transition-colors"
                >
                  <UploadIcon size={13} strokeWidth={1.5} />
                  <span>{label}: Upload</span>
                  <input
                    type="file"
                    className="sr-only"
                    accept={ACCEPTED_FILES}
                    onChange={pickFiles(type)}
                    disabled={documents.isLoading || upload.isPending}
                  />
                </label>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#0071E3] cursor-pointer mt-3.5 hover:underline">
            <UploadIcon size={13} strokeWidth={1.5} />
            <span>Upload application proof or another document</span>
            <input type="file" multiple className="sr-only" accept={ACCEPTED_FILES} onChange={pickFiles('OTHER')} disabled={upload.isPending} />
          </label>

          {uploaded.length > 0 && (
            <div className="mt-4 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 pt-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">All Files</span>
                <Button
                  variant="ghost"
                  size="compact"
                  icon={<RefreshCw size={13} strokeWidth={1.5} />}
                  loading={remakeAgreement.isPending}
                  onClick={() => remakeAgreement.mutate()}
                >
                  Make Agreement Again
                </Button>
              </div>
              <ul className="space-y-1 m-0 p-0 list-none">
                {uploaded.map((doc: any) => (
                  <li key={doc.id} className="flex items-center justify-between gap-2 text-[12.5px]">
                    <button type="button" className="text-left text-[#0071E3] hover:underline truncate" onClick={() => openDocument(doc.id)}>
                      {String(doc.type).replace(/_/g, ' ').toLowerCase()}
                      <span className="text-[#86868B] ml-2 tabular-nums">{String(doc.createdAt || '').slice(0, 10)}</span>
                    </button>
                    {doc.type !== 'INVOICE' && (
                      <Popconfirm title="Delete this document?" okText="Delete" onConfirm={() => removeDocument.mutate(doc.id)}>
                        <Button variant="ghost" size="icon" aria-label="Delete document" icon={<Trash2 size={13} className="text-[#B91C1C]" />} />
                      </Popconfirm>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        {checklist.isError && (
          <Alert
            type="error"
            showIcon
            message="The checklist could not be loaded"
            action={<Button variant="secondary" size="compact" onClick={() => checklist.refetch()}>Try Again</Button>}
          />
        )}
        {!form && !checklist.isError && <div className="py-10 text-center"><Spin /></div>}

        {form &&
          APPLICATIONS.map((a) => {
            const applies = !a.toggle || form[a.toggle];
            const isDone = applies && form[a.status] === a.done;
            return (
              <Card
                key={a.title}
                title={
                  <span className="inline-flex items-center gap-2">
                    <CheckCircle2 size={15} strokeWidth={1.75} className={isDone ? 'text-[#157F3D]' : 'text-[#86868B]'} />
                    <span>{a.title}</span>
                  </span>
                }
                extra={
                  a.toggle && (
                    <Switch
                      size="small"
                      checked={form[a.toggle]}
                      aria-label={`${a.title} applies`}
                      onChange={(on) =>
                        set({ [a.toggle!]: on, ...(a.toggle === 'loanApplicable' ? { loanStatus: on ? 'PENDING' : 'NA' } : {}) })
                      }
                    />
                  )
                }
              >
                {applies ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <span className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">Application No.</span>
                      <Input
                        value={form[a.number] || ''}
                        maxLength={100}
                        onChange={(e) => set({ [a.number]: e.target.value })}
                        placeholder="Enter reference number"
                      />
                    </div>
                    <div>
                      <span className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">Status</span>
                      <Select
                        className="w-full"
                        value={form[a.status]}
                        options={a.options}
                        onChange={(v) => set({ [a.status]: v })}
                        aria-label={`${a.title} status`}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-[13px] text-[#86868B]">{a.none}</div>
                )}
              </Card>
            );
          })}
      </div>
    </SlideOverDrawer>
  );
};

export default ChecklistDrawer;
