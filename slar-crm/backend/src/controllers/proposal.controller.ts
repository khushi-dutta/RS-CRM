import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { Prisma, ProposalStatus } from '@prisma/client';
import { HttpError, assertNotCustomer, findLeadForUser, findProposalForUser, leadScope } from '../utils/access';
import { ensurePublicLink } from '../services/proposal-link.service';
import { generateProposalPDF } from '../services/proposal-pdf.service';
import { getCompanyProfile } from '../services/settings.service';
import { splitAddress } from '../utils/lead';

const num = (...values: any[]) => {
  const value = values.find((v) => v !== undefined);
  return value === undefined ? undefined : value === null || value === '' ? null : Number(value);
};

/** Maps the designer's field names to columns. Fields that were not sent stay undefined. */
function readProposalFields(f: any) {
  return {
    systemSizeKw: num(f.systemSizeKw, f.systemKw),
    panelBrand: f.panelBrand,
    panelModel: f.panelModel,
    panelCount: num(f.panelCount),
    panelWattage: num(f.panelWattage),
    inverterBrand: f.inverterBrand,
    inverterModel: f.inverterModel,
    inverterCapacity: num(f.inverterCapacity, f.inverterKw),
    structureType: f.structureType,
    roofType: f.roofType,
    isDCR: f.isDCR === undefined ? undefined : Boolean(f.isDCR),
    totalCost: num(f.totalCost, f.systemCost),
    netCost: num(f.netCost),
    subsidyAmount: num(f.subsidyAmount, f.totalSubsidy),
    subsidyScheme: f.subsidyScheme,
    annualGeneration: num(f.annualGeneration, f.annualKwh),
    co2Savings: num(f.co2Savings, f.co2Tonnes),
    loanApplicable: f.loanApplicable ?? f.loanEnabled,
    loanAmount: num(f.loanAmount),
    loanTenure: num(f.loanTenure),
    emi: num(f.emi),
    model3dUrl: f.model3dUrl,
  };
}

/** The invoice is built from these figures, so a proposal that cannot be invoiced is refused here. */
function validateProposal(d: any) {
  const bad = (message: string) => new HttpError(400, 'VALIDATION_ERROR', message);
  for (const [key, label] of [['systemSizeKw', 'System size'], ['panelCount', 'Panel count'], ['panelWattage', 'Panel wattage'], ['totalCost', 'Total cost']]) {
    if (!(Number.isFinite(d[key]) && d[key] > 0)) throw bad(`${label} must be more than zero`);
  }
  if (!(Number.isFinite(d.netCost) && d.netCost >= 0 && d.netCost <= d.totalCost)) {
    throw bad('Net cost must be between zero and the total cost');
  }
  if (Math.abs(d.totalCost - (d.subsidyAmount || 0) - d.netCost) > 1) {
    throw bad('Net cost must equal the total cost minus the subsidy');
  }
}

const proposalDefaults = {
  panelBrand: '', panelModel: '', inverterBrand: '', inverterModel: '', inverterCapacity: 0,
  structureType: 'GI', roofType: 'RCC', isDCR: false, loanApplicable: false, subsidyAmount: null,
};

const withoutUndefined = (o: Record<string, any>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

async function nextVersion(tx: Prisma.TransactionClient, leadId: string) {
  const last = await tx.solarProposal.findFirst({
    where: { leadId },
    orderBy: { versionNumber: 'desc' },
    select: { versionNumber: true },
  });
  return (last?.versionNumber ?? 0) + 1;
}

export const createProposal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const { leadId } = req.body;
    if (!leadId) throw new HttpError(400, 'VALIDATION_ERROR', 'leadId required');

    await findLeadForUser(user, leadId);
    await assertNotCustomer(leadId);
    const fields: any = { ...proposalDefaults, ...withoutUndefined(readProposalFields(req.body)) };
    validateProposal(fields);

    const proposal = await prisma.$transaction(async (tx) => {
      const versionNumber = await nextVersion(tx, leadId);
      const created = await tx.solarProposal.create({
        data: { ...fields, leadId, createdBy: user.id, status: ProposalStatus.DRAFT, versionNumber },
      });
      await tx.timelineEvent.create({
        data: {
          leadId,
          eventType: 'PROPOSAL_CREATED',
          description: `Proposal v${versionNumber} created`,
          performedBy: user.id,
        },
      });
      return created;
    });

    res.status(201).json({ success: true, data: proposal });
  } catch (err) {
    next(err);
  }
};

export const getProposalsByLead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { leadId } = req.params;
    await findLeadForUser((req as any).user, leadId);
    const proposals = await prisma.solarProposal.findMany({
      where: { leadId },
      orderBy: { createdAt: 'desc' },
      include: { creator: { select: { id: true, name: true, role: true } } },
    });
    res.json({ success: true, data: proposals });
  } catch (err) {
    next(err);
  }
};

export const getProposal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const proposal = await prisma.solarProposal.findFirst({
      where: { id: req.params.id, lead: leadScope((req as any).user) },
      include: {
        creator: { select: { id: true, name: true } },
        lead: { select: { id: true, name: true, phone: true, address: true, city: true } },
      },
    });
    if (!proposal) return res.status(404).json({ success: false, error: { message: 'Proposal not found' } });
    res.json({ success: true, data: proposal });
  } catch (err) {
    next(err);
  }
};

export const downloadProposalPDF = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const proposal = await prisma.solarProposal.findFirst({
      where: { id: req.params.id, lead: leadScope((req as any).user) },
      include: { lead: { select: { leadCode: true, name: true, phone: true, address: true, city: true } } },
    });
    if (!proposal) throw new HttpError(404, 'NOT_FOUND', 'Proposal not found');

    const { address } = splitAddress(proposal.lead.address);
    const place = [address, proposal.lead.city].filter(Boolean).join(', ');
    const buffer = await generateProposalPDF(proposal, await getCompanyProfile(), place);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Proposal-${proposal.lead.leadCode}-v${proposal.versionNumber}.pdf"`,
      'Content-Length': buffer.length,
    }).send(buffer);
  } catch (err) {
    next(err);
  }
};

// A revision replaces its parent, so only the newest version can be sent, accepted or closed.
export const reviseProposal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const parent = await findProposalForUser(user, req.params.id);
    await assertNotCustomer(parent.leadId);
    if (parent.status === ProposalStatus.ACCEPTED) {
      throw new HttpError(409, 'LOCKED', 'Accepted proposals are locked');
    }

    const {
      id: _id, createdAt: _c, sentAt: _s, acceptedAt: _a, publicToken: _t, publicTokenExpiresAt: _e,
      viewCount: _v, lastViewedAt: _l, status: _st, versionNumber: _n, parentProposalId: _p, createdBy: _b, ...copied
    } = parent;
    const fields: any = { ...copied, ...withoutUndefined(readProposalFields(req.body)) };
    validateProposal(fields);

    const revision = await prisma.$transaction(async (tx) => {
      const versionNumber = await nextVersion(tx, parent.leadId);
      await tx.solarProposal.update({ where: { id: parent.id }, data: { status: ProposalStatus.SUPERSEDED, isActive: false } });
      const created = await tx.solarProposal.create({
        data: {
          ...fields, isActive: true, createdBy: user.id, status: ProposalStatus.DRAFT,
          versionNumber, parentProposalId: parent.id,
        },
      });
      await tx.timelineEvent.create({
        data: {
          leadId: parent.leadId,
          eventType: 'PROPOSAL_REVISED',
          description: `Proposal v${versionNumber} replaces v${parent.versionNumber}`,
          performedBy: user.id,
        },
      });
      return created;
    });

    res.status(201).json({ success: true, data: revision });
  } catch (err) {
    next(err);
  }
};

// Accepting records the customer's choice. The lead is won, and the customer created, only by closing the deal.
/** Accepts a proposal and rejects the lead's other ones. The salesperson and the customer's link both end here. */
export const markAccepted = (
  proposal: { id: string; leadId: string; status: ProposalStatus },
  performedBy: string,
  description: string
) =>
  prisma.$transaction(async (tx) => {
    // Only from the status that was checked: a second click, or a revision made meanwhile, finds it changed
    const { count } = await tx.solarProposal.updateMany({
      where: { id: proposal.id, status: proposal.status },
      data: { status: ProposalStatus.ACCEPTED, acceptedAt: new Date() },
    });
    if (!count) throw new HttpError(409, 'CHANGED', 'This proposal was just changed. Reload the page to see it as it is now');
    await tx.solarProposal.updateMany({
      where: { leadId: proposal.leadId, id: { not: proposal.id }, status: { not: ProposalStatus.SUPERSEDED } },
      data: { status: ProposalStatus.REJECTED },
    });
    await tx.lead.update({ where: { id: proposal.leadId }, data: { status: 'NEGOTIATION', lostReason: null } });
    await tx.timelineEvent.create({
      data: { leadId: proposal.leadId, eventType: 'PROPOSAL_ACCEPTED', description, performedBy },
    });
    return tx.solarProposal.findUniqueOrThrow({ where: { id: proposal.id } });
  });

export const acceptProposal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const proposal = await findProposalForUser(user, req.params.id);
    await assertNotCustomer(proposal.leadId);
    if (proposal.status === ProposalStatus.ACCEPTED) {
      throw new HttpError(409, 'ALREADY_ACCEPTED', 'This proposal is already accepted');
    }
    if (proposal.status === ProposalStatus.SUPERSEDED) {
      throw new HttpError(409, 'SUPERSEDED', 'A newer version of this proposal exists');
    }

    const accepted = await markAccepted(proposal, user.id, `Customer accepted proposal v${proposal.versionNumber}. Ready to close the deal`);

    res.json({ success: true, data: accepted });
  } catch (err) {
    next(err);
  }
};

// Marks the proposal as sent and returns the customer link. The salesperson shares that link themselves.
export const sendProposal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const proposal = await findProposalForUser(user, req.params.id);
    const lead = await findLeadForUser(user, proposal.leadId);
    await assertNotCustomer(lead.id);
    if (proposal.status !== ProposalStatus.DRAFT && proposal.status !== ProposalStatus.SENT) {
      throw new HttpError(409, 'NOT_SENDABLE', `A proposal that is ${proposal.status.toLowerCase()} cannot be sent`);
    }

    const link = await ensurePublicLink(proposal);
    await prisma.$transaction(async (tx) => {
      await tx.solarProposal.update({
        where: { id: proposal.id },
        data: { status: ProposalStatus.SENT, sentAt: new Date() },
      });
      if (lead.status !== 'NEGOTIATION') {
        await tx.lead.update({ where: { id: lead.id }, data: { status: 'PROPOSAL_SENT', lostReason: null } });
      }
      await tx.timelineEvent.create({
        data: {
          leadId: lead.id,
          eventType: 'PROPOSAL_SENT',
          description: `Proposal v${proposal.versionNumber} sent to customer`,
          performedBy: user.id,
        },
      });
    });

    res.json({ success: true, message: 'Proposal marked as sent.', data: link });
  } catch (err) {
    next(err);
  }
};

export const compareProposals = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { proposalIds } = req.body as { proposalIds: string[] };
    if (!Array.isArray(proposalIds) || proposalIds.length < 2 || proposalIds.length > 3) {
      return res.status(400).json({ success: false, error: { message: 'Provide 2-3 proposalIds' } });
    }

    const proposals = await prisma.solarProposal.findMany({
      where: { id: { in: proposalIds }, lead: leadScope((req as any).user) },
      include: { creator: { select: { name: true } } },
    });

    const ordered = proposalIds.map((pid) => proposals.find((p) => p.id === pid)).filter(Boolean) as typeof proposals;
    if (ordered.length < 2) {
      return res.status(404).json({ success: false, error: { message: 'One or more proposals not found' } });
    }

    const fields = [
      { key: 'systemSizeKw', label: 'System Size (kW)', bestFn: Math.max },
      { key: 'panelCount', label: 'Panel Count', bestFn: null },
      { key: 'panelWattage', label: 'Panel Wattage', bestFn: Math.max },
      { key: 'panelBrand', label: 'Panel Brand', bestFn: null },
      { key: 'inverterBrand', label: 'Inverter Brand', bestFn: null },
      { key: 'annualGeneration', label: 'Annual Generation (kWh)', bestFn: Math.max },
      { key: 'totalCost', label: 'Total System Cost', bestFn: Math.min },
      { key: 'subsidyAmount', label: 'Subsidy', bestFn: Math.max },
      { key: 'netCost', label: 'Net Cost', bestFn: Math.min },
      { key: 'emi', label: 'EMI', bestFn: Math.min },
    ] as { key: string; label: string; bestFn: ((...args: number[]) => number) | null }[];

    const rows = fields.map(({ key, label, bestFn }) => {
      const values = ordered.map((p) => (p as any)[key]);
      const numericValues = values.filter((v) => typeof v === 'number') as number[];
      const bestValue = bestFn && numericValues.length > 0 ? bestFn(...numericValues) : null;
      return {
        key,
        label,
        values: values.map((v) => ({
          raw: v,
          formatted: typeof v === 'number' ? Math.round(v).toLocaleString('en-IN') : (v ?? '-'),
          isBest: bestValue !== null && v === bestValue,
        })),
      };
    });

    res.json({
      success: true,
      data: {
        proposals: ordered.map((p) => ({
          id: p.id,
          status: p.status,
          createdAt: p.createdAt,
          label: `Option - ${p.systemSizeKw} kW`,
        })),
        rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

export const getProposalAnalytics = async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [total, thisMonth, sent, accepted, allDetails] = await Promise.all([
      prisma.solarProposal.count(),
      prisma.solarProposal.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.solarProposal.count({ where: { status: ProposalStatus.SENT } }),
      prisma.solarProposal.count({ where: { status: ProposalStatus.ACCEPTED } }),
      prisma.solarProposal.findMany({
        select: {
          systemSizeKw: true,
          netCost: true,
          panelBrand: true,
          status: true,
          sentAt: true,
        },
      }),
    ]);

    const avgSystemKw = allDetails.length
      ? +(allDetails.reduce((s, p) => s + p.systemSizeKw, 0) / allDetails.length).toFixed(2)
      : 0;

    const avgDealValue = allDetails.length
      ? Math.round(allDetails.reduce((s, p) => s + p.netCost, 0) / allDetails.length)
      : 0;

    const brandCount: Record<string, number> = {};
    for (const p of allDetails) brandCount[p.panelBrand] = (brandCount[p.panelBrand] || 0) + 1;
    const topBrand = Object.entries(brandCount).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'N/A';

    const buckets: Record<string, number> = { '1-2 kW': 0, '2-3 kW': 0, '3-5 kW': 0, '5-10 kW': 0, '>10 kW': 0 };
    for (const p of allDetails) {
      const kw = p.systemSizeKw;
      if (kw <= 2) buckets['1-2 kW']++;
      else if (kw <= 3) buckets['2-3 kW']++;
      else if (kw <= 5) buckets['3-5 kW']++;
      else if (kw <= 10) buckets['5-10 kW']++;
      else buckets['>10 kW']++;
    }

    res.json({
      success: true,
      data: {
        total,
        thisMonth,
        conversionRate: total > 0 ? +((accepted / total) * 100).toFixed(1) : 0,
        sentRate: total > 0 ? +((sent / total) * 100).toFixed(1) : 0,
        avgSystemKw,
        avgDealValue,
        topBrand,
        sizeBuckets: buckets,
        avgConversionDays: null,
        acceptedCount: accepted,
      },
    });
  } catch (err) {
    next(err);
  }
};
