import React, { useEffect, useState } from 'react';
import { Checkbox, Input, Result, Spin, message } from 'antd';
import { Camera, CheckCircle2, CheckSquare, Hammer, PlayCircle, ShieldCheck, Trash2, Zap } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { errorText, fileProblem, uploadCustomerFiles } from '../../lib/documents';
import { clearDraft, readDraft, saveDraft } from '../../lib/draft';
import { useUnsavedChanges } from '../../hooks/useUnsavedChanges';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { usePageHeader } from '../../components/ui/PageHeaderContext';

const CHECKS = [
  { key: 'structures', icon: Hammer, label: 'Mounting structures fixed securely' },
  { key: 'panels', icon: CheckSquare, label: 'Solar panels mounted & aligned correctly' },
  { key: 'wiring', icon: Zap, label: 'DC / AC wiring & earthing completed safely' },
  { key: 'inverter', icon: PlayCircle, label: 'Inverter configured & powered on' },
  { key: 'testing', icon: ShieldCheck, label: 'Array testing / commissioning report generated' },
  { key: 'demo', icon: CheckCircle2, label: 'Customer handover & app demonstration given' },
];

const WAITING: Record<string, string> = {
  DOCUMENTS: 'The documents are not approved yet.',
  SURVEY: 'Do the site survey first.',
  MATERIAL: 'The warehouse has not dispatched the parts yet.',
  PAYMENT: 'This system is already installed.',
  COMPLETED: 'This customer is already completed.',
};

const InstallationComplete: React.FC = () => {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // The ticks and notes stay on this device until the installation is sent, so leaving the page loses nothing
  const draftName = `install-${customerId}`;
  const [draft] = useState(() => readDraft<{ checked: string[]; notes: string }>(draftName)?.value);
  const [checked, setChecked] = useState<string[]>(draft?.checked || []);
  const [notes, setNotes] = useState(draft?.notes || '');
  const [photos, setPhotos] = useState<File[]>([]);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    if (!finished && (checked.length || notes)) saveDraft(draftName, { checked, notes });
  }, [draftName, checked, notes, finished]);
  // Photos cannot be kept that way
  useUnsavedChanges(photos.length > 0 && !finished);

  const { data: customer, error, isLoading, refetch } = useQuery({
    queryKey: ['customer', customerId],
    queryFn: async () => (await api.get(`/customers/${customerId}`)).data.data,
    retry: false,
  });

  usePageHeader(
    {
      breadcrumbs: ['Installation', 'Complete Installation', customer?.name || 'Checklist'],
      title: 'Complete Installation',
      entityId: customer?.customerCode,
    },
    [customer?.name, customer?.customerCode]
  );

  const finish = useMutation({
    mutationFn: async () => {
      if (photos.length) {
        await uploadCustomerFiles(customerId!, 'SITE_PHOTO', photos);
        setPhotos([]);
      }
      return (await api.post(`/installation/${customerId}/complete`, { notes, checks: checked })).data.data;
    },
    onSuccess: (result) => {
      setFinished(true);
      clearDraft(draftName);
      message.success(
        result.status === 'COMPLETED'
          ? 'Installed and fully paid. The customer is completed.'
          : 'Installation completed. Accounts will collect the remaining payment.'
      );
      ['installation-my-customers', 'installation-route', 'customer'].forEach((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      );
      navigate('/installation/customers');
    },
    onError: (err) => message.error(errorText(err, 'This was not saved. Please try again.')),
  });

  const back = (
    <Button key="back" variant="secondary" onClick={() => navigate('/installation/customers')}>
      My Customers
    </Button>
  );
  if (error) {
    const missing = (error as any).response?.status === 404;
    return (
      <Result
        status={missing ? '404' : 'error'}
        title={missing ? 'Customer not found' : 'The customer could not be loaded'}
        subTitle={missing ? 'It does not exist, or it is not assigned to you.' : undefined}
        extra={missing ? back : <Button variant="primary" onClick={() => refetch()}>Try Again</Button>}
      />
    );
  }
  if (isLoading || !customer) return <div className="p-20 text-center"><Spin size="large" /></div>;
  if (WAITING[customer.stage] && !finish.isPending && !finish.isSuccess) {
    return (
      <Result
        status="info"
        title={WAITING[customer.stage]}
        subTitle={`${customer.name} (${customer.customerCode})`}
        extra={back}
      />
    );
  }

  const addPhotos = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...photos, ...Array.from(e.target.files || [])];
    e.target.value = '';
    const problem = fileProblem(files);
    if (problem) message.error(problem);
    else setPhotos(files);
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Complete Installation
        </h1>
        <p className="text-[13.5px] text-[#6E6E73] mt-0.5 mb-0 tabular-nums">
          {customer.name} · {customer.customerCode}
        </p>
      </div>

      <Card>
        <div className="bg-[#EAF3FF] text-[#0062C4] px-3.5 py-2.5 rounded-[8px] text-[12.5px] mb-5">
          Verify every commissioning item below to mark this installation complete.
        </div>

        <div className="flex flex-col gap-2 mb-6">
          {CHECKS.map(({ key, icon: Icon, label }) => {
            const isChecked = checked.includes(key);
            return (
              <Checkbox
                key={key}
                checked={isChecked}
                className="flex items-center text-[13.5px] px-3.5 py-2.5 rounded-[8px] border border-[rgba(0,0,0,0.07)] dark:border-white/10 w-full m-0 hover:bg-[#F9FAFB] dark:hover:bg-white/5 transition-colors"
                onChange={(e) =>
                  setChecked(e.target.checked ? [...checked, key] : checked.filter((k) => k !== key))
                }
              >
                <span className="inline-flex items-center gap-2.5 ml-1.5 text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <Icon size={16} strokeWidth={1.5} className={isChecked ? 'text-[#157F3D]' : 'text-[#86868B]'} />
                  <span>{label}</span>
                </span>
              </Checkbox>
            );
          })}
        </div>

        <div className="mb-5">
          <div className="text-[12px] font-semibold text-[#6E6E73] mb-2">Final Site Photos</div>
          <label className="inline-flex items-center gap-2 border border-dashed border-[#0071E3]/50 bg-[#EAF3FF]/40 text-[#0062C4] rounded-[8px] px-4 py-2 text-[13px] font-medium cursor-pointer hover:bg-[#EAF3FF] transition-colors">
            <Camera size={16} strokeWidth={1.5} /> Add Photos
            <input type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp" onChange={addPhotos} />
          </label>
          {photos.map((photo, i) => (
            <div key={`${photo.name}-${i}`} className="flex items-center justify-between gap-2 text-[13px] bg-[#F9FAFB] px-3 py-1.5 rounded-[8px] mt-2">
              <span className="truncate">{photo.name}</span>
              <Button variant="ghost" size="icon" aria-label={`Remove ${photo.name}`} icon={<Trash2 size={14} className="text-[#B91C1C]" />} onClick={() => setPhotos(photos.filter((_, n) => n !== i))} />
            </div>
          ))}
        </div>

        <div className="mb-6">
          <label className="block text-[12px] font-semibold text-[#6E6E73] mb-1.5">Closing Notes</label>
          <Input.TextArea
            rows={3}
            maxLength={2000}
            placeholder="Any final remarks about the installation..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <Button
          variant="primary"
          fullWidth
          disabled={checked.length < CHECKS.length}
          loading={finish.isPending}
          onClick={() => finish.mutate()}
        >
          Mark Installation Complete
        </Button>
      </Card>
    </div>
  );
};

export default InstallationComplete;
