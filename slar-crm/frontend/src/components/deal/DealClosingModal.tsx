/**
 * DealClosingModal.tsx
 * 3-step wizard for closing a deal from the salesperson's lead detail view.
 */

import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Modal, Select, Alert, Spin, message } from 'antd';
import { CheckCircle2, Copy, ArrowRight, Trophy, Download } from 'lucide-react';
import { api } from '../../lib/api';
import { fileTravelLogWhenDone } from '../../lib/travel';
import { useAuthStore } from '../../store/authStore';
import { useNavigate } from 'react-router-dom';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/Badge';
import { Stepper, StickyStepFooter } from '../ui/Stepper';

const { Option } = Select;

type Particle = { x: number; y: number; r: number; vx: number; vy: number; color: string; angle: number; spin: number };

function ConfettiCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particles = useRef<Particle[]>([]);
  const raf = useRef<number>();

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#0071E3', '#22C55E', '#F59E0B', '#6E6E73'];

    particles.current = Array.from({ length: 80 }, () => ({
      x: Math.random() * canvas.width,
      y: -20,
      r: Math.random() * 7 + 4,
      vx: (Math.random() - 0.5) * 3.5,
      vy: Math.random() * 3.5 + 2,
      color: colors[Math.floor(Math.random() * colors.length)],
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.2,
    }));

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles.current) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.04;
        p.angle += p.spin;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.angle);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r / 2);
        ctx.restore();
      }
      particles.current = particles.current.filter((p) => p.y < canvas.height + 20);
      if (particles.current.length > 0) raf.current = requestAnimationFrame(draw);
    };
    raf.current = requestAnimationFrame(draw);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-[9999]"
      style={{ width: '100vw', height: '100vh' }}
    />
  );
}

interface LineItem {
  description: string;
  hsn: string;
  qty: number;
  unit: string;
  rate: number;
  gstPct: number;
  amount: number;
  gstAmount: number;
  total: number;
  isDeduction?: boolean;
}

interface Props {
  open: boolean;
  leadId: string;
  leadName: string;
  onClose: () => void;
  onSuccess?: (customerId: string) => void;
}

function rupees(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function StepConfirmProposal({
  leadId,
  onSelect,
}: {
  leadId: string;
  onSelect: (p: any) => void;
}) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['proposals', leadId],
    queryFn: () => api.get(`/proposals/lead/${leadId}`).then((r) => r.data.data),
  });
  const proposals: any[] = (data || []).filter((p: any) => !['REJECTED', 'SUPERSEDED'].includes(p.status));
  const [selected, setSelected] = useState<string>('');

  useEffect(() => {
    const likely = proposals.find((p) => p.status === 'ACCEPTED') || (proposals.length === 1 ? proposals[0] : null);
    if (likely && !selected) setSelected(likely.id);
  }, [data]);

  const selectedProposal = proposals.find((p) => p.id === selected);

  return (
    <div className="space-y-4">
      <div className="px-3.5 py-2.5 rounded-[8px] bg-[#EAF3FF] text-[#0062C4] text-[12.5px]">
        Select the proposal version the customer accepted. Remaining open versions will be marked as rejected.
      </div>

      {isLoading ? (
        <div className="py-10 flex justify-center"><Spin /></div>
      ) : isError ? (
        <Alert type="error" showIcon message="The proposals could not be loaded. Please close this window and try again." />
      ) : (
        <>
          <Select
            className="w-full"
            placeholder="Select proposal version"
            value={selected || undefined}
            onChange={setSelected}
          >
            {proposals.map((p) => (
              <Option key={p.id} value={p.id}>
                v{p.versionNumber} — {p.systemSizeKw} kW — {p.panelBrand} — Net {rupees(p.netCost)} ({p.status})
              </Option>
            ))}
          </Select>

          {selectedProposal && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              {[
                ['System Size', `${selectedProposal.systemSizeKw} kW`],
                ['Panel', `${selectedProposal.panelBrand} ${selectedProposal.panelModel}`],
                ['Inverter', `${selectedProposal.inverterBrand} ${selectedProposal.inverterModel}`],
                ['Panel Count', `${selectedProposal.panelCount} panels`],
                ['Total Cost', rupees(selectedProposal.totalCost)],
                ['Subsidy', rupees(selectedProposal.subsidyAmount || 0)],
                ['Net Cost', <span className="font-semibold text-[#0071E3] tabular-nums">{rupees(selectedProposal.netCost)}</span>],
                ['Status', <StatusBadge status={selectedProposal.status} />],
              ].map(([l, v]: any, i) => (
                <div
                  key={i}
                  className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3 border border-[rgba(0,0,0,0.06)] dark:border-white/10"
                >
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73]">{l}</div>
                  <div className="text-[13.5px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] mt-0.5 tabular-nums">{v}</div>
                </div>
              ))}
            </div>
          )}

          <StickyStepFooter
            className="-mx-6 -mb-5 mt-4 px-6"
            onNext={() => selectedProposal && onSelect(selectedProposal)}
            nextLabel="Review Invoice"
            nextDisabled={!selectedProposal}
          />
        </>
      )}
    </div>
  );
}

function StepReviewInvoice({
  leadId,
  proposalId,
  closing,
  onBack,
  onConfirm,
}: {
  leadId: string;
  proposalId: string;
  closing: boolean;
  onBack: () => void;
  onConfirm: () => void;
}) {
  const { data: invoice, isLoading, error } = useQuery({
    queryKey: ['deal-preview', leadId, proposalId],
    queryFn: () => api.post('/invoices/close-deal/preview', { leadId, proposalId }).then((r) => r.data.data),
    gcTime: 0,
    retry: false,
  });

  if (isLoading) return <div className="text-center py-10"><Spin size="large" /></div>;
  if (error || !invoice) {
    return (
      <div className="space-y-4">
        <Alert
          type="error"
          showIcon
          message={(error as any)?.response?.data?.error?.message || 'The invoice could not be prepared'}
        />
        <StickyStepFooter className="-mx-6 -mb-5 px-6" onBack={onBack} />
      </div>
    );
  }

  const lineItems: LineItem[] = invoice.lineItems;
  const { subtotal, totalGST: totalGst, subsidyDeduction: subsidyDed, netPayable: net } = invoice;
  const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <div className="space-y-4">
      <div className="px-3.5 py-2.5 rounded-[8px] bg-[#F2F2F7] text-[#4B5563] text-[12.5px]">
        Prices are locked to the selected proposal. Create a new proposal version to modify rates.
      </div>

      <div className="rounded-[12px] overflow-hidden border border-[rgba(0,0,0,0.07)] dark:border-white/10 bg-white dark:bg-[#1C1C1E]">
        <div className="bg-[#1D1D1F] text-white px-5 py-3.5 flex justify-between items-center">
          <div>
            <div className="text-[15px] font-semibold tracking-tight">{invoice.companyName}</div>
            <div className="text-[11.5px] text-white/70">GST Tax Invoice Preview</div>
          </div>
          <div className="text-right tabular-nums">
            <div className="text-[11px] uppercase tracking-[0.04em] text-white/60">Invoice No.</div>
            <div className="text-[13px] font-medium">Assigned on close</div>
            <div className="text-[11.5px] text-white/70">{today}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10">
          <div className="p-3.5 border-r border-[rgba(0,0,0,0.07)] dark:border-white/10">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-1">Bill To</div>
            <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">{invoice.customerName}</div>
            <div className="text-[12px] text-[#6E6E73] mt-0.5">{invoice.customerAddress || 'No address on lead'}</div>
          </div>
          <div className="p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-1">From</div>
            <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">{invoice.companyName}</div>
            <div className="text-[12px] text-[#6E6E73] mt-0.5 tabular-nums">GSTIN: {invoice.companyGSTIN}</div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px] border-collapse tabular-nums">
            <thead>
              <tr className="bg-[#F9FAFB] dark:bg-white/5 border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 text-[11px] uppercase tracking-[0.04em] text-[#6E6E73]">
                <th className="py-2 px-3.5 text-left font-semibold">Description</th>
                <th className="py-2 px-3 text-right font-semibold">HSN</th>
                <th className="py-2 px-3 text-right font-semibold">GST</th>
                <th className="py-2 px-3 text-right font-semibold">Amount</th>
                <th className="py-2 px-3.5 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {lineItems.map((item, i) => (
                <tr key={i} className="border-b border-[rgba(0,0,0,0.07)] dark:border-white/10 last:border-b-0">
                  <td className="py-2 px-3.5 text-[#1D1D1F] dark:text-[#F5F5F7]">{item.description}</td>
                  <td className="py-2 px-3 text-right text-[#6E6E73]">{item.hsn}</td>
                  <td className="py-2 px-3 text-right text-[#6E6E73]">{item.isDeduction ? '—' : `${item.gstPct}%`}</td>
                  <td className="py-2 px-3 text-right text-[#6E6E73]">{item.isDeduction ? '—' : rupees(item.amount)}</td>
                  <td className={`py-2 px-3.5 text-right font-semibold ${item.isDeduction ? 'text-[#157F3D]' : 'text-[#1D1D1F] dark:text-white'}`}>
                    {item.isDeduction ? `(${rupees(Math.abs(item.total))})` : rupees(item.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 bg-[#F9FAFB] dark:bg-white/5 border-t border-[rgba(0,0,0,0.07)] dark:border-white/10 flex justify-end">
          <div className="w-56 space-y-1 text-[12.5px] tabular-nums">
            {[
              ['Subtotal', rupees(subtotal)],
              ['GST', rupees(totalGst)],
              ['Subsidy', `(${rupees(subsidyDed)})`],
            ].map(([l, v]) => (
              <div key={l} className="flex justify-between text-[#6E6E73]">
                <span>{l}</span>
                <span>{v}</span>
              </div>
            ))}
            <div className="border-t border-[rgba(0,0,0,0.07)] pt-1.5 mt-1 flex justify-between font-semibold text-[14px] text-[#0071E3]">
              <span>Net Payable</span>
              <span>{rupees(net)}</span>
            </div>
          </div>
        </div>
      </div>

      <StickyStepFooter
        className="-mx-6 -mb-5 px-6"
        onBack={onBack}
        backDisabled={closing}
        onNext={onConfirm}
        nextLabel="Confirm & Close Deal"
        nextLoading={closing}
      />
    </div>
  );
}

function StepSuccess({ result, onClose }: { result: any; onClose: () => void }) {
  const navigate = useNavigate();
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const code = result?.customer?.customerCode || '';

  const copy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadInvoice = async () => {
    setDownloading(true);
    try {
      const res = await api.get(`/invoices/${result.invoice.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${result.invoice.invoiceNumber}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      message.error('The invoice could not be downloaded. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="text-center py-2 space-y-5">
      <ConfettiCanvas />
      <div className="w-12 h-12 rounded-full bg-[#E8F8EE] text-[#157F3D] flex items-center justify-center mx-auto">
        <CheckCircle2 size={24} strokeWidth={1.75} />
      </div>

      <div>
        <h3 className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] m-0">
          Deal Closed Successfully
        </h3>
        <p className="text-[13.5px] text-[#6E6E73] mt-1 mb-0 tabular-nums">
          Customer record and invoice {result?.invoice?.invoiceNumber} have been generated.
        </p>
      </div>

      {result?.warnings?.length > 0 && (
        <Alert
          type="warning"
          showIcon
          className="text-left"
          message="Action Notice"
          description={result.warnings.map((w: string) => <div key={w}>{w}</div>)}
        />
      )}

      <div className="bg-[#F9FAFB] dark:bg-white/5 border border-[rgba(0,0,0,0.07)] dark:border-white/10 rounded-[12px] p-5 max-w-sm mx-auto">
        <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#6E6E73] mb-1">
          Customer ID
        </div>
        <div className="text-[26px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] tabular-nums mb-3">
          {code}
        </div>
        <Button
          variant="secondary"
          size="compact"
          icon={<Copy size={13} strokeWidth={1.5} />}
          onClick={copy}
        >
          {copied ? 'Copied' : 'Copy Customer ID'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 max-w-sm mx-auto tabular-nums">
        <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3 border border-[rgba(0,0,0,0.06)]">
          <div className="text-[11px] uppercase tracking-[0.04em] font-semibold text-[#6E6E73]">Net Payable</div>
          <div className="text-[16px] font-semibold text-[#1D1D1F] dark:text-white mt-0.5">{rupees(result?.netPayable || 0)}</div>
        </div>
        <div className="bg-[#F9FAFB] dark:bg-white/5 rounded-[8px] p-3 border border-[rgba(0,0,0,0.06)]">
          <div className="text-[11px] uppercase tracking-[0.04em] font-semibold text-[#6E6E73]">Line Items</div>
          <div className="text-[16px] font-semibold text-[#1D1D1F] dark:text-white mt-0.5">{result?.lineItems?.length || 0}</div>
        </div>
      </div>

      <div className="flex flex-col gap-2 max-w-sm mx-auto pt-2">
        <Button
          variant="primary"
          fullWidth
          iconRight={<ArrowRight size={15} strokeWidth={1.5} />}
          onClick={() => navigate(`/customer/${result?.customer?.id}`)}
        >
          Open Customer Record
        </Button>
        <Button
          variant="secondary"
          fullWidth
          loading={downloading}
          icon={<Download size={15} strokeWidth={1.5} />}
          onClick={downloadInvoice}
        >
          Download Invoice PDF
        </Button>
        <Button variant="ghost" fullWidth onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

export default function DealClosingModal({ open, leadId, leadName, onClose, onSuccess }: Props) {
  const [step, setStep] = useState(0);
  const [selectedProposal, setSelectedProposal] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  const closeDealMutation = useMutation({
    mutationFn: () => api.post('/invoices/close-deal', { leadId, proposalId: selectedProposal.id }),
    onSuccess: (res) => {
      setResult(res.data.data);
      setStep(2);
      onSuccess?.(res.data.data.customer.id);
      // Closing the deal ends or cancels the lead's open visits
      ['my-route', 'visit', 'sales-dashboard-stats'].forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));
      if (res.data.data.completedVisits > 0 && user?.role === 'SALESPERSON') {
        fileTravelLogWhenDone(user.id).then(
          (done) => done && message[done.filed ? 'success' : 'info'](done.text),
          () => message.warning('The daily travel log could not be submitted')
        );
      }
    },
  });

  const handleSelectProposal = (proposal: any) => {
    setSelectedProposal(proposal);
    setStep(1);
  };

  const handleClose = () => {
    setStep(0);
    setSelectedProposal(null);
    setResult(null);
    closeDealMutation.reset();
    onClose();
  };

  const STEPS = [
    { title: 'Select Proposal' },
    { title: 'Review Invoice' },
    { title: 'Completed' },
  ];

  return (
    <Modal
      open={open}
      onCancel={handleClose}
      closable={!closeDealMutation.isPending}
      maskClosable={false}
      keyboard={!closeDealMutation.isPending}
      footer={null}
      width={step === 1 ? 740 : 600}
      title={
        step < 2 ? (
          <div className="space-y-4 pb-1">
            <div className="flex items-center gap-2">
              <Trophy size={18} strokeWidth={1.75} className="text-[#0071E3]" />
              <span className="text-[16px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                Close Deal — {leadName}
              </span>
            </div>
            <Stepper steps={STEPS} current={step} />
          </div>
        ) : null
      }
      destroyOnHidden
    >
      {step === 0 && <StepConfirmProposal leadId={leadId} onSelect={handleSelectProposal} />}
      {step === 1 && selectedProposal && (
        <div className="space-y-4">
          <StepReviewInvoice
            leadId={leadId}
            proposalId={selectedProposal.id}
            closing={closeDealMutation.isPending}
            onBack={() => {
              closeDealMutation.reset();
              setStep(0);
            }}
            onConfirm={() => closeDealMutation.mutate()}
          />
          {closeDealMutation.isError && (
            <Alert
              message={(closeDealMutation.error as any)?.response?.data?.error?.message || 'Failed to close deal'}
              type="error"
              showIcon
            />
          )}
        </div>
      )}
      {step === 2 && result && <StepSuccess result={result} onClose={handleClose} />}
    </Modal>
  );
}
