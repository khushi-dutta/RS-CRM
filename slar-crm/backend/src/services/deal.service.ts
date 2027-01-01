/**
 * Deal Closing Service
 * Orchestrates: customer creation, invoice generation, agreement PDF,
 * doc officer assignment, notifications, S3 upload, timeline events.
 */

import { prisma } from '../lib/clients';
import { generateInvoicePDF, InvoiceLineItem } from './invoice.service';
import { generateAgreementPDF } from './agreement.service';
import { uploadBufferToS3 } from '../utils/s3';
import { JwtPayload, splitInverterModel } from '@slar-crm/shared';
import { checklistFromProposal } from './fulfilment.service';
import { HttpError, assertNotCancelled, assertNotCustomer, findCustomerForUser, findLeadForUser, findProposalForUser, requireCustomerPermission } from '../utils/access';
import { nextCode, withUniqueRetry } from '../utils/codes';
import { splitAddress } from '../utils/lead';
import {
  DEFAULT_FINANCE_SETTINGS,
  FinanceSettings,
  getFinanceSettings,
  requireCompanyProfile,
} from './settings.service';
import { cancelBookedLeadVisits, notifyCancelledVisits } from './visit.service';
import { getPersistedPricing } from '../controllers/solar-config.controller';

// HSN codes per item type
const HSN = {
  panel: '85414011',
  inverter: '85044090',
  structure: '7308',
  cable: '85444290',
  install: '998521',
};

// ─── Build the invoice from the proposal ─────────────────────────────────────────

const SUBSIDY_LABELS: Record<string, string> = {
  BOTH: 'PM Surya Ghar + State Scheme',
  PM_SURYA_GHAR: 'PM Surya Ghar Yojana',
  CM_SCHEME: 'State Scheme',
};

/**
 * The customer pays what the proposal quoted. A proposal stores only its totals, so standard rates
 * decide how the quoted total is shared between the lines, and the lines always add up to it exactly.
 */
export function buildInvoice(
  proposal: any,
  financeSettings: FinanceSettings = DEFAULT_FINANCE_SETTINGS,
  pricing: { panelRatePerW?: number; inverterRatePerKw?: number; mountingRatePerKw?: number; cablesRatePerKw?: number; installRatePerKw?: number } = {},
) {
  const total = Math.round(proposal.totalCost);
  const netFromProposal = Math.round(proposal.netCost);
  if (!(total > 0) || netFromProposal < 0 || netFromProposal > total) {
    throw new HttpError(409, 'INVALID_PROPOSAL_PRICE', 'This proposal has no valid price. Revise it before closing the deal');
  }

  const netPayable = financeSettings.deductSubsidyOnInvoice ? netFromProposal : total;

  const kw = proposal.systemSizeKw;
  const panelRatePerW = pricing.panelRatePerW ?? 28;
  const inverterRatePerKw = pricing.inverterRatePerKw ?? 9000;
  const mountingRatePerKw = pricing.mountingRatePerKw ?? 7000;
  const cablesRatePerKw = pricing.cablesRatePerKw ?? 3500;
  const installRatePerKw = pricing.installRatePerKw ?? 4000;

  const inverter = splitInverterModel(proposal.inverterModel);
  const inverterKwEach = Math.round((proposal.inverterCapacity / inverter.count) * 100) / 100;

  const parts = [
    {
      description: `${proposal.panelBrand} ${proposal.panelModel} ${proposal.panelWattage}Wp Solar Panel`,
      hsn: HSN.panel, qty: proposal.panelCount, unit: 'Nos', gstPct: financeSettings.gstPanelPct,
      base: proposal.panelWattage * panelRatePerW * proposal.panelCount,
    },
    {
      description: `${proposal.inverterBrand} ${inverter.model} ${inverterKwEach}kW On-Grid Inverter`,
      hsn: HSN.inverter, qty: inverter.count, unit: 'Nos', gstPct: financeSettings.gstInverterPct, base: proposal.inverterCapacity * inverterRatePerKw,
    },
    { description: 'MS/GI Mounting Structure with Hardware', hsn: HSN.structure, qty: kw, unit: 'kW', gstPct: financeSettings.gstStructurePct, base: kw * mountingRatePerKw },
    { description: 'DC/AC Cables, MC4 Connectors, Cable Trays', hsn: HSN.cable, qty: kw, unit: 'kW', gstPct: financeSettings.gstCablePct, base: kw * cablesRatePerKw },
    { description: 'Installation, Commissioning & Net Meter Application', hsn: HSN.install, qty: 1, unit: 'Job', gstPct: financeSettings.gstInstallPct, base: kw * installRatePerKw },
  ].filter((part) => part.base > 0);

  const withGst = (part: { base: number; gstPct: number }) => part.base * (1 + part.gstPct / 100);
  const standardTotal = parts.reduce((sum, part) => sum + withGst(part), 0);
  if (!parts.length) throw new HttpError(409, 'INVALID_PROPOSAL', 'This proposal has no equipment. Revise it before closing the deal');

  let left = total;
  const lineItems: InvoiceLineItem[] = parts.map(({ base, ...part }, i) => {
    const isLast = i === parts.length - 1;
    const lineTotal = isLast ? left : Math.round((withGst({ base, gstPct: part.gstPct }) / standardTotal) * total);
    left -= lineTotal;
    const amount = Math.round(lineTotal / (1 + part.gstPct / 100));
    return {
      ...part,
      rate: Math.round((amount / part.qty) * 100) / 100,
      amount,
      gstAmount: lineTotal - amount,
      total: lineTotal,
    };
  });

  const subtotal = lineItems.reduce((sum, item) => sum + item.amount, 0);
  const totalGST = lineItems.reduce((sum, item) => sum + item.gstAmount, 0);
  const subsidyDeduction = financeSettings.deductSubsidyOnInvoice ? (total - netPayable) : 0;

  if (subsidyDeduction > 0) {
    lineItems.push({
      description: `Govt. Subsidy Deduction (${SUBSIDY_LABELS[proposal.subsidyScheme] || proposal.subsidyScheme || 'PM Surya Ghar Yojana'})`,
      hsn: '—', qty: 1, unit: 'Lump', rate: -subsidyDeduction, gstPct: 0,
      amount: -subsidyDeduction, gstAmount: 0, total: -subsidyDeduction, isDeduction: true,
    });
  }

  return { lineItems, subtotal, totalGST, subsidyDeduction, netPayable };
}

// ─── Doc officer assignment ───────────────────────────────────────────────────────

/** The least busy documentation officer of the dealer, or of the main company if the dealer has none. */
async function pickDocOfficer(dealerId: string | null) {
  const findLeastBusy = async (scope: string | null) => {
    const officers = await prisma.user.findMany({
      where: { role: 'DOCUMENTATION', isActive: true, dealerId: scope },
      // Only customers still waiting for their documents count, not every one they ever had
      select: { id: true, _count: { select: { docCustomers: { where: { status: 'ACTIVE', OR: [{ docChecklist: { is: null } }, { docChecklist: { is: { completedAt: null } } }] } } } } },
      orderBy: { id: 'asc' },
    });
    return officers.sort((x, y) => x._count.docCustomers - y._count.docCustomers)[0]?.id ?? null;
  };
  return (dealerId && (await findLeastBusy(dealerId))) || findLeastBusy(null);
}

/** Rounds each milestone to whole rupees; the last one takes what is left, so they always add up to the total. */
export function splitMilestones<T extends { pct: number }>(milestones: T[], total: number) {
  let left = Math.round(total);
  return milestones.map((m, i) => {
    const amount = i === milestones.length - 1 ? left : Math.round((total * m.pct) / 100);
    left -= amount;
    return { ...m, amount };
  });
}

// ─── Documents ────────────────────────────────────────────────────────────────

/** Creates, stores and records one PDF. The deal stands even if this fails, so it reports instead of throwing. */
async function storePdf(
  type: 'INVOICE' | 'AGREEMENT', key: string, customerId: string, userId: string, render: () => Promise<Buffer>,
): Promise<string | null> {
  try {
    const url = await uploadBufferToS3(await render(), key, 'application/pdf');
    await prisma.document.create({ data: { customerId, type, url, uploadedBy: userId } });
    return url;
  } catch (err: any) {
    console.error(`[deal] Could not store ${key}: ${err.message}`);
    return null;
  }
}

/** What the agreement PDF shows, for a new deal and for one made again later. */
function agreementData(
  company: Awaited<ReturnType<typeof requireCompanyProfile>>,
  customer: { name: string; address: string; phone: string; email: string | null; customerCode: string },
  proposal: any,
  netPayable: number,
  financeSettings: Awaited<ReturnType<typeof getFinanceSettings>>,
  date: Date,
) {
  return {
    agreementNumber: `AGR-${date.getFullYear()}-${customer.customerCode.split('-').pop()}`,
    date,
    companyName: company.name,
    companyAddress: company.address,
    companyGSTIN: company.gstin,
    companyRep: 'Authorised Signatory',
    customerName: customer.name,
    customerAddress: customer.address,
    customerPhone: customer.phone,
    customerEmail: customer.email || '',
    systemKw: proposal.systemSizeKw,
    panelBrand: proposal.panelBrand,
    panelModel: proposal.panelModel,
    panelWattage: proposal.panelWattage,
    panelCount: proposal.panelCount,
    inverterBrand: proposal.inverterBrand,
    inverterModel: proposal.inverterModel,
    inverterKw: proposal.inverterCapacity,
    roofType: proposal.roofType,
    structureType: proposal.structureType,
    estimatedInstallDays: financeSettings.installDays,
    totalCost: proposal.totalCost,
    subsidyAmount: proposal.subsidyAmount || 0,
    netCost: netPayable,
    milestones: splitMilestones(financeSettings.paymentMilestones, netPayable),
  };
}

/**
 * Makes the agreement PDF again from the accepted proposal, for one that was never stored or needs the
 * current company details. The new file replaces the old one in the customer's documents.
 */
export async function remakeAgreement(user: JwtPayload, customerId: string) {
  requireCustomerPermission(user, 'documents');
  const customer = await findCustomerForUser(user, customerId);
  await assertNotCancelled(customer.id);
  const [proposal, invoice, company, financeSettings] = await Promise.all([
    prisma.solarProposal.findFirst({ where: { customerId: customer.id, status: 'ACCEPTED' }, orderBy: { acceptedAt: 'desc' } }),
    prisma.invoice.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: 'asc' }, select: { totalAmount: true } }),
    requireCompanyProfile(),
    getFinanceSettings(),
  ]);
  if (!proposal) throw new HttpError(409, 'NO_PROPOSAL', 'This customer has no accepted proposal to make the agreement from');
  const netPayable = invoice?.totalAmount ?? Math.round(proposal.netCost);

  let pdf: Buffer;
  try {
    pdf = await generateAgreementPDF(agreementData(company, customer, proposal, netPayable, financeSettings, customer.createdAt));
  } catch (err: any) {
    console.error(`[deal] Agreement for ${customer.customerCode} could not be made: ${err?.message}`);
    throw new HttpError(500, 'PDF_FAILED', 'The agreement could not be made');
  }
  let url: string;
  try {
    url = await uploadBufferToS3(pdf, `agreements/AGR-${customer.customerCode}-${Date.now()}.pdf`, 'application/pdf');
  } catch (err: any) {
    console.error(`[deal] Agreement for ${customer.customerCode} could not be stored: ${err?.message}`);
    throw new HttpError(502, 'STORAGE_FAILED', 'The agreement was made but could not be saved to storage. Try again later');
  }

  return prisma.$transaction(async (tx) => {
    await tx.document.deleteMany({ where: { customerId: customer.id, type: 'AGREEMENT' } });
    const document = await tx.document.create({ data: { customerId: customer.id, leadId: customer.leadId, type: 'AGREEMENT', url, uploadedBy: user.id } });
    await tx.timelineEvent.create({
      data: { customerId: customer.id, eventType: 'AGREEMENT_REMADE', description: 'Agreement PDF made again', performedBy: user.id },
    });
    return document;
  });
}

// ─── Close deal ───────────────────────────────────────────────────────────────

async function loadDeal(user: JwtPayload, leadId: string, proposalId: string) {
  const lead = await findLeadForUser(user, leadId);
  const proposal = await findProposalForUser(user, proposalId);
  if (proposal.leadId !== lead.id) throw new HttpError(404, 'NOT_FOUND', 'Proposal does not belong to this lead');
  await assertNotCustomer(lead.id);
  if (lead.status === 'LOST') throw new HttpError(409, 'LEAD_LOST', 'This lead is marked as lost. Change its status before closing the deal');

  // DRAFT is allowed in case the salesperson agrees the price in person and skips the send step
  if (!['DRAFT', 'SENT', 'ACCEPTED'].includes(proposal.status)) {
    throw new HttpError(409, 'PROPOSAL_NOT_OPEN', `A proposal that is ${proposal.status.toLowerCase()} cannot be used to close a deal`);
  }

  const [company, financeSettings, pricing] = await Promise.all([
    requireCompanyProfile(),
    getFinanceSettings(),
    getPersistedPricing().catch(() => ({})),
  ]);

  return { lead, proposal, company, financeSettings, invoice: buildInvoice(proposal, financeSettings, pricing) };
}

export async function previewDeal(user: JwtPayload, leadId: string, proposalId: string) {
  const { lead, company, invoice } = await loadDeal(user, leadId, proposalId);
  return {
    ...invoice,
    customerName: lead.name,
    customerAddress: [splitAddress(lead.address).address, lead.city, lead.pincode].filter(Boolean).join(', '),
    companyName: company.name,
    companyGSTIN: company.gstin,
  };
}

/** The only way a lead becomes a customer. */
export async function closeDeal(user: JwtPayload, leadId: string, proposalId: string) {
  const { lead, proposal, company, financeSettings, invoice: { lineItems, subtotal, totalGST, subsidyDeduction, netPayable } } =
    await loadDeal(user, leadId, proposalId);
  const userId = user.id;
  const now = new Date();
  const dueDate = new Date(now.getTime() + financeSettings.invoiceDueDays * 24 * 60 * 60 * 1000);
  const year = now.getFullYear();
  const amountText = `₹${netPayable.toLocaleString('en-IN')}`;

  const docOfficerId = await pickDocOfficer(lead.dealerId);
  const leaders = await prisma.user.findMany({
    where: {
      role: { in: ['ADMIN', 'PROJECT_HEAD'] },
      isActive: true,
      OR: [{ dealerId: null }, ...(lead.dealerId ? [{ dealerId: lead.dealerId }] : [])],
    },
    select: { id: true },
  });

  const { customer: created, invoice, completedVisits, cancelledVisits } = await withUniqueRetry((attempt) =>
    prisma.$transaction(async (tx) => {
      // This update locks the lead, so when two people close it together the second one stops here.
      const claimed = await tx.lead.updateMany({ where: { id: lead.id, customerId: null }, data: { status: 'WON' } });
      if (claimed.count === 0) throw new HttpError(409, 'ALREADY_CUSTOMER', 'This deal is already closed');

      const customerPrefix = `CUST-${year}-`;
      const lastCustomer = await tx.customer.findFirst({
        where: { customerCode: { startsWith: customerPrefix } },
        orderBy: { createdAt: 'desc' },
        select: { customerCode: true },
      });
      const invoicePrefix = `INV-${year}-`;
      const lastInvoice = await tx.invoice.findFirst({
        where: { invoiceNumber: { startsWith: invoicePrefix } },
        orderBy: { createdAt: 'desc' },
        select: { invoiceNumber: true },
      });

      const customer = await tx.customer.create({
        data: {
          customerCode: nextCode(customerPrefix, lastCustomer?.customerCode, attempt),
          leadId: lead.id,
          name: lead.name,
          phone: lead.phone,
          email: lead.email,
          address: splitAddress(lead.address).address || '',
          city: lead.city || '',
          pincode: lead.pincode || '',
          lat: lead.lat,
          lng: lead.lng,
          zoneId: lead.zoneId,
          assignedSalesperson: lead.assignedSalesperson,
          assignedDocumentation: docOfficerId,
          dealerId: lead.dealerId,
          status: 'ACTIVE',
        },
      });
      await tx.lead.update({ where: { id: lead.id }, data: { customerId: customer.id, lostReason: null } });

      await tx.solarProposal.updateMany({
        where: { leadId: lead.id, id: { not: proposal.id }, status: { not: 'SUPERSEDED' } },
        data: { status: 'REJECTED' },
      });
      await tx.solarProposal.update({
        where: { id: proposal.id },
        data: { status: 'ACCEPTED', acceptedAt: proposal.acceptedAt ?? now, customerId: customer.id },
      });

      const invoice = await tx.invoice.create({
        data: {
          invoiceNumber: nextCode(invoicePrefix, lastInvoice?.invoiceNumber, attempt),
          customerId: customer.id,
          items: lineItems as any,
          subtotal,
          gst: totalGST,
          // Payments and the PDF read totalAmount as what the customer has to pay, after subsidy.
          totalAmount: netPayable,
          paidAmount: 0,
          dueAmount: netPayable,
          dueDate,
          status: 'DRAFT',
          generatedBy: userId,
        },
      });

      if (docOfficerId) {
        await tx.documentationChecklist.create({
          data: {
            customerId: customer.id,
            assignedTo: docOfficerId,
            ...checklistFromProposal(proposal),
          },
        });
      }

      const notify = (recipientId: string, title: string, message: string) => ({
        userId: recipientId, type: 'DEAL_CLOSED', title, message, entityType: 'Customer', entityId: customer.id,
      });
      await tx.notification.createMany({
        data: [
          ...(docOfficerId
            ? [notify(docOfficerId, 'New Customer Assigned', `${customer.name} (${customer.customerCode}) has been assigned to you for documentation.`)]
            : []),
          ...leaders.map((leader) =>
            notify(leader.id, '🎉 Deal Closed!', `${lead.name} converted to customer ${customer.customerCode}. System: ${proposal.systemSizeKw}kW, Value: ${amountText}`)),
        ],
      });

      const event = { leadId: lead.id, customerId: customer.id, performedBy: userId };
      await tx.timelineEvent.createMany({
        data: [
          { ...event, eventType: 'DEAL_CLOSED', description: `Deal closed! Customer ${customer.customerCode} created (${amountText})` },
          { ...event, eventType: 'INVOICE_GENERATED', description: `Invoice ${invoice.invoiceNumber} generated (${amountText})` },
        ],
      });

      // No sales outcome can be recorded after this, so a visit the salesperson is on ends here and later ones are off
      const { count: completedVisits } = await tx.visit.updateMany({
        where: { leadId: lead.id, status: 'CHECKED_IN' },
        data: { status: 'COMPLETED' },
      });
      const cancelledVisits = await cancelBookedLeadVisits(tx, lead.id, userId, 'the deal was closed', now);

      return { customer, invoice, completedVisits, cancelledVisits };
    }, { timeout: 15000 }),
  );

  const { aadhaarNumber: _aadhaar, ...customer } = created;
  await notifyCancelledVisits(cancelledVisits, userId, lead.name, 'the deal was closed');

  // PDFs come after the commit: they are slow, and a storage problem must not undo a closed deal.
  const { customerCode } = customer;
  const { invoiceNumber } = invoice;
  const invoicePdfUrl = await storePdf('INVOICE', `invoices/${invoiceNumber}.pdf`, customer.id, userId, () =>
    generateInvoicePDF({
      invoiceNumber,
      invoiceDate: now,
      companyName: company.name,
      companyAddress: company.address,
      companyGSTIN: company.gstin,
      companyPAN: company.pan,
      companyPhone: company.phone,
      companyEmail: company.email,
      upiId: company.upiId,
      bankName: company.bankName,
      accountNo: company.accountNo,
      ifsc: company.ifsc,
      customerName: customer.name,
      customerAddress: customer.address,
      customerPhone: customer.phone,
      customerEmail: customer.email || '',
      lineItems,
      subtotal,
      totalGST,
      subsidyDeduction,
      netPayable,
    }));
  const agreementPdfUrl = await storePdf('AGREEMENT', `agreements/AGR-${customerCode}.pdf`, customer.id, userId, () =>
    generateAgreementPDF(agreementData(company, customer, proposal, netPayable, financeSettings, now)));

  const warnings: string[] = [];
  if (!docOfficerId) warnings.push('No active documentation officer was found. Ask the project head to assign one.');
  if (!invoicePdfUrl) warnings.push('The invoice PDF could not be saved to storage. You can still download it here.');
  if (!agreementPdfUrl) warnings.push('The agreement PDF could not be saved to storage and has to be made again.');

  return { customer, invoice, invoicePdfUrl, agreementPdfUrl, netPayable, lineItems, warnings, completedVisits };
}
