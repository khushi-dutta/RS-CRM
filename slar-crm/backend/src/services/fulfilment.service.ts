/**
 * What happens to a customer after the deal is closed, in this order:
 * documents approved -> site survey with parts list -> parts dispatched -> installed -> fully paid.
 * Each step checks the one before it, so this file is the only place that decides the order.
 */
import { AppStatus, BOMCategory, LoanStatus, PaymentMode, Prisma, TxType } from '@prisma/client';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { prisma } from '../lib/clients';
import { HttpError, assertNotCancelled, cancelledCustomerIds, customerScope, findCustomerForUser, requireCustomerPermission } from '../utils/access';

type Tx = Prisma.TransactionClient;
type CustomerRef = { id: string; name: string; customerCode: string; dealerId: string | null };

// ─── Reading input ────────────────────────────────────────────────────────────

const invalid = (message: string) => new HttpError(400, 'VALIDATION_ERROR', message);

function text(value: any, label: string, max: number): string | null {
  const clean = value == null ? '' : String(value).trim();
  if (clean.length > max) throw invalid(`${label} can have up to ${max} characters`);
  return clean || null;
}

function requiredText(value: any, label: string, max: number): string {
  const clean = text(value, label, max);
  if (!clean) throw invalid(`${label} is required`);
  return clean;
}

function numberFrom(value: any, label: string, min = 0, whole = false): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || (whole && !Number.isInteger(n))) {
    throw invalid(`${label} is not valid`);
  }
  return n;
}

function oneOf<T extends string>(values: Record<string, T>, value: any, label: string): T {
  if (!Object.values(values).includes(value)) throw invalid(`Choose a valid ${label}`);
  return value;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Active people with these roles in the main company and, for a dealer's customer, in that dealer. */
async function staffIds(tx: Tx, roles: string[], dealerId: string | null) {
  const people = await tx.user.findMany({
    where: {
      role: { in: roles as any[] },
      isActive: true,
      OR: [{ dealerId: null }, ...(dealerId ? [{ dealerId }] : [])],
    },
    select: { id: true },
  });
  return people.map((p) => p.id);
}

async function notify(tx: Tx, customer: CustomerRef, userIds: string[], type: string, title: string, message: string) {
  if (!userIds.length) return;
  await tx.notification.createMany({
    data: userIds.map((userId) => ({ userId, type, title, message, entityType: 'CUSTOMER', entityId: customer.id })),
  });
}

const nameOf = (customer: CustomerRef) => `${customer.name} (${customer.customerCode})`;

/** Locks the customer until the transaction ends, so two people cannot do the same step at once. */
async function lockActiveCustomer(tx: Tx, id: string) {
  await assertNotCancelled(id, tx);
  const { count } = await tx.customer.updateMany({ where: { id, status: 'ACTIVE' }, data: { updatedAt: new Date() } });
  if (!count) throw new HttpError(409, 'ALREADY_INSTALLED', 'This customer is already installed');
}

// ─── Stage ────────────────────────────────────────────────────────────────────

export type Stage = 'DOCUMENTS' | 'SURVEY' | 'MATERIAL' | 'INSTALLATION' | 'PAYMENT' | 'COMPLETED';

/** The step a customer is waiting for. */
export function stageOf(customer: {
  status: string;
  docChecklist: { completedAt: Date | null } | null;
  siteSurveys: { bomGenerated: boolean }[];
  bomItems: { status: string }[];
}): Stage {
  if (customer.status === 'COMPLETED') return 'COMPLETED';
  if (customer.status === 'INSTALLATION_DONE') return 'PAYMENT';
  if (!customer.siteSurveys.some((s) => s.bomGenerated)) return customer.docChecklist?.completedAt ? 'SURVEY' : 'DOCUMENTS';
  return customer.bomItems.length && customer.bomItems.every((i) => i.status === 'DISPATCHED') ? 'INSTALLATION' : 'MATERIAL';
}

/** The timeline events that start each stage. */
const STAGE_STARTED_BY: Record<Stage, string[]> = {
  DOCUMENTS: ['DEAL_CLOSED'],
  SURVEY: ['DOCUMENTATION_COMPLETED'],
  MATERIAL: ['SITE_SURVEY_COMPLETED'],
  INSTALLATION: ['MATERIAL_DISPATCHED'],
  PAYMENT: ['INSTALLATION_COMPLETED', 'CUSTOMER_REOPENED'],
  COMPLETED: ['CUSTOMER_COMPLETED'],
};
export const STAGE_EVENTS = Object.values(STAGE_STARTED_BY).flat();

/** When a customer reached their stage. Records without timeline events use the last step that has a date. */
export function stageSince(stage: Stage, customer: {
  createdAt: Date;
  docChecklist: { completedAt: Date | null } | null;
  siteSurveys: { completedAt: Date | null }[];
  dispatches: { dispatchedAt: Date | null }[];
  timelineEvents: { eventType: string; createdAt: Date }[];
}): Date {
  const latest = (dates: (Date | null | undefined)[]) =>
    dates.reduce<Date | null>((last, date) => (date && (!last || date > last) ? date : last), null);
  return (
    latest(customer.timelineEvents.filter((e) => STAGE_STARTED_BY[stage].includes(e.eventType)).map((e) => e.createdAt)) ??
    latest([
      customer.createdAt,
      customer.docChecklist?.completedAt,
      ...customer.siteSurveys.map((s) => s.completedAt),
      ...customer.dispatches.map((d) => d.dispatchedAt),
    ])!
  );
}

// ─── Documents ────────────────────────────────────────────────────────────────

/** Which applications a customer needs follows from the proposal they accepted. */
export const checklistFromProposal = (proposal: { subsidyScheme?: string | null; loanApplicable?: boolean | null } | null) => ({
  cmSchemeApplicable: /^(BOTH|CM_SCHEME)$|Delhi/.test(proposal?.subsidyScheme || ''),
  loanApplicable: !!proposal?.loanApplicable,
  loanStatus: proposal?.loanApplicable ? LoanStatus.PENDING : LoanStatus.NA,
});

/** A deal that was closed while there was no documentation officer has no checklist yet. */
export async function ensureChecklist(tx: Tx, customerId: string, assignedTo: string) {
  const proposal = await tx.solarProposal.findFirst({
    where: { customerId, status: 'ACCEPTED' },
    orderBy: { createdAt: 'desc' },
    select: { subsidyScheme: true, loanApplicable: true },
  });
  return tx.documentationChecklist.upsert({
    where: { customerId },
    create: { customerId, assignedTo, ...checklistFromProposal(proposal) },
    update: {},
  });
}

type Applications = {
  pmSuryaStatus: string;
  netMeteringStatus: string;
  cmSchemeApplicable: boolean;
  cmSchemeStatus: string;
  loanApplicable: boolean;
  loanStatus: string;
};

const applicationsOf = (c: Applications) => [
  { label: 'PM Surya Ghar', status: c.pmSuryaStatus, done: c.pmSuryaStatus === 'APPROVED' },
  ...(c.cmSchemeApplicable ? [{ label: 'CM scheme', status: c.cmSchemeStatus, done: c.cmSchemeStatus === 'APPROVED' }] : []),
  ...(c.loanApplicable ? [{ label: 'Loan', status: c.loanStatus, done: c.loanStatus === 'DISBURSED' }] : []),
  { label: 'Net metering', status: c.netMeteringStatus, done: c.netMeteringStatus === 'APPROVED' },
];

export function checklistPercent(checklist: Applications | null) {
  if (!checklist) return 0;
  const applications = applicationsOf(checklist);
  return Math.round((applications.filter((a) => a.done).length / applications.length) * 100);
}

/** Only these fields can be changed, whatever else is sent. */
const CHECKLIST_FIELDS: Record<string, (value: any) => any> = {
  pmSuryaAppNo: (v) => text(v, 'The PM Surya Ghar application number', 100),
  pmSuryaStatus: (v) => oneOf(AppStatus, v, 'status'),
  cmSchemeApplicable: Boolean,
  cmSchemeAppNo: (v) => text(v, 'The CM scheme application number', 100),
  cmSchemeStatus: (v) => oneOf(AppStatus, v, 'status'),
  loanApplicable: Boolean,
  loanAppNo: (v) => text(v, 'The loan reference number', 100),
  loanStatus: (v) => oneOf(LoanStatus, v, 'loan status'),
  netMeteringAppNo: (v) => text(v, 'The net metering application number', 100),
  netMeteringStatus: (v) => oneOf(AppStatus, v, 'status'),
};

export async function updateChecklist(user: JwtPayload, customerId: string, body: any) {
  const customer = await findCustomerForUser(user, customerId);
  const data: any = {};
  for (const [field, read] of Object.entries(CHECKLIST_FIELDS)) {
    if (body[field] !== undefined) data[field] = read(body[field]);
  }

  return prisma.$transaction(async (tx) => {
    await assertNotCancelled(customerId, tx);
    const before = await ensureChecklist(tx, customerId, customer.assignedDocumentation || user.id);
    let after = await tx.documentationChecklist.update({ where: { customerId }, data });
    const isComplete = checklistPercent(after) === 100;
    const justCompleted = isComplete && !before.completedAt;
    if (isComplete !== !!before.completedAt) {
      after = await tx.documentationChecklist.update({
        where: { customerId },
        data: { completedAt: isComplete ? new Date() : null },
      });
    }

    const previous = new Map(applicationsOf(before).map((a) => [a.label, a.status]));
    const changes = applicationsOf(after).filter((a) => previous.get(a.label) !== a.status);
    await tx.timelineEvent.create({
      data: {
        customerId,
        eventType: justCompleted ? 'DOCUMENTATION_COMPLETED' : 'DOCUMENTATION_UPDATED',
        description: changes.map((a) => `${a.label}: ${a.status.toLowerCase()}`).join(', ') || 'Documentation checklist updated',
        performedBy: user.id,
      },
    });

    if (justCompleted && customer.status === 'ACTIVE') {
      if (customer.assignedInstallation) {
        await notify(tx, customer, [customer.assignedInstallation], 'DOCUMENTATION_COMPLETE', 'Ready for Site Survey',
          `The documents of ${nameOf(customer)} are approved. The site survey can be done.`);
      } else {
        await notify(tx, customer, await staffIds(tx, ['ADMIN', 'PROJECT_HEAD'], customer.dealerId), 'DOCUMENTATION_COMPLETE',
          'Assign an Installer', `The documents of ${nameOf(customer)} are approved. Assign an installer for the site survey.`);
      }
    }
    return after;
  });
}

// ─── Stock ────────────────────────────────────────────────────────────────────

/** The stock a person works with: a dealer has its own, the main company sees everything. */
export const stockScope = (user: JwtPayload) => (user.dealerId ? { dealerId: user.dealerId } : {});

/** A customer gets parts from the main company or from their own dealer, never from another dealer. */
const isUsableFor = (stock: { dealerId: string | null }, customerDealerId: string | null) =>
  stock.dealerId === null || stock.dealerId === customerDealerId;

/** Changes a quantity and records the change. Returns false when there is not enough stock. */
async function moveStock(
  tx: Tx,
  stockItemId: string,
  delta: number,
  entry: { type: TxType; performedBy: string; reference?: string | null; notes?: string | null; customerId?: string },
) {
  // The check is part of the update, so two dispatches at once cannot take the same stock
  const { count } = await tx.stockItem.updateMany({
    where: { id: stockItemId, ...(delta < 0 ? { quantity: { gte: -delta } } : {}) },
    data: { quantity: { increment: delta } },
  });
  if (!count) return false;

  await tx.stockTransaction.create({
    data: { ...entry, stockItemId, quantity: entry.type === 'ADJUSTMENT' ? delta : Math.abs(delta) },
  });

  const item = (await tx.stockItem.findUnique({ where: { id: stockItemId } }))!;
  const fellToLow = item.quantity <= item.lowStockThreshold && item.quantity - delta > item.lowStockThreshold;
  if (fellToLow) {
    const userIds = await staffIds(tx, ['ADMIN', 'WAREHOUSE'], item.dealerId);
    await tx.notification.createMany({
      data: userIds.map((userId) => ({
        userId,
        type: 'LOW_STOCK',
        title: `Low Stock: ${item.sku}`,
        message: `${item.name} is running low. ${item.quantity} ${item.unit} left.`,
        entityType: 'STOCK_ITEM',
        entityId: item.id,
      })),
    });
  }
  return true;
}

export async function createStockItem(user: JwtPayload, body: any) {
  const opening = numberFrom(body.quantity ?? 0, 'Quantity');
  const data = {
    name: requiredText(body.name, 'Name', 200),
    sku: requiredText(body.sku, 'SKU', 60),
    unit: requiredText(body.unit, 'Unit', 20),
    category: oneOf(BOMCategory, body.category, 'category'),
    lowStockThreshold: numberFrom(body.lowStockThreshold ?? 10, 'Low stock level'),
    dealerId: user.dealerId ?? null,
  };
  if (await prisma.stockItem.findFirst({ where: { sku: { equals: data.sku, mode: 'insensitive' } } })) {
    throw new HttpError(409, 'SKU_EXISTS', `SKU ${data.sku} is already in use`);
  }
  return prisma.$transaction(async (tx) => {
    const item = await tx.stockItem.create({ data: { ...data, quantity: 0 } });
    if (opening) await moveStock(tx, item.id, opening, { type: 'IN', performedBy: user.id, reference: 'Opening stock' });
    return tx.stockItem.findUnique({ where: { id: item.id } });
  });
}

/** Corrects an item's details. The count changes only through stock transactions, so that its history stays complete. */
export async function updateStockItem(user: JwtPayload, id: string, body: any) {
  const item = await prisma.stockItem.findFirst({ where: { id, ...stockScope(user) } });
  if (!item) throw new HttpError(404, 'NOT_FOUND', 'Stock item not found');
  return prisma.stockItem.update({
    where: { id },
    data: {
      ...(body.name !== undefined && { name: requiredText(body.name, 'Name', 200) }),
      ...(body.unit !== undefined && { unit: requiredText(body.unit, 'Unit', 20) }),
      ...(body.category !== undefined && { category: oneOf(BOMCategory, body.category, 'category') }),
      ...(body.lowStockThreshold !== undefined && { lowStockThreshold: numberFrom(body.lowStockThreshold, 'Low stock level') }),
    },
  });
}

export async function recordStockChange(user: JwtPayload, stockItemId: string, body: any) {
  const type = oneOf(TxType, body.type, 'transaction type');
  // An adjustment corrects the count in either direction, so it may be negative
  const quantity = numberFrom(body.quantity, 'Quantity', type === 'ADJUSTMENT' ? -Infinity : 0);
  if (!quantity) throw invalid('Quantity cannot be zero');

  const item = await prisma.stockItem.findFirst({ where: { id: stockItemId, ...stockScope(user) } });
  if (!item) throw new HttpError(404, 'NOT_FOUND', 'Stock item not found');

  return prisma.$transaction(async (tx) => {
    const moved = await moveStock(tx, item.id, type === 'OUT' ? -quantity : quantity, {
      type,
      performedBy: user.id,
      reference: text(body.reference, 'Reference', 100),
      notes: text(body.notes, 'Notes', 500),
    });
    if (!moved) throw new HttpError(409, 'INSUFFICIENT_STOCK', `Only ${item.quantity} ${item.unit} of ${item.name} in stock`);
    return tx.stockItem.findUnique({ where: { id: item.id } });
  });
}

// ─── Site survey ──────────────────────────────────────────────────────────────

/** What the survey form needs: the customer, what was sold, an earlier survey and the parts in stock. */
export async function getSurveyForm(user: JwtPayload, customerId: string) {
  await findCustomerForUser(user, customerId);
  const found = (await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true, name: true, customerCode: true, phone: true, address: true, city: true, dealerId: true, status: true,
      docChecklist: { select: { completedAt: true } },
      siteSurveys: { orderBy: { bomGenerated: 'desc' }, take: 1 },
      bomItems: { orderBy: { itemName: 'asc' } },
      proposals: {
        where: { status: 'ACCEPTED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          systemSizeKw: true, panelBrand: true, panelModel: true, panelWattage: true, panelCount: true,
          inverterBrand: true, inverterModel: true,
        },
      },
    },
  }))!;
  const { siteSurveys, bomItems, proposals, docChecklist: _docChecklist, dealerId, ...customer } = found;
  const parts = await prisma.stockItem.findMany({
    where: { OR: [{ dealerId: null }, ...(dealerId ? [{ dealerId }] : [])] },
    orderBy: { name: 'asc' },
    select: { sku: true, name: true, category: true, unit: true, quantity: true },
  });
  return { customer, stage: stageOf(found), survey: siteSurveys[0] ?? null, items: bomItems, proposal: proposals[0] ?? null, parts };
}

function readSurvey(body: any) {
  const roof = body.roofDimensions || {};
  return {
    roofType: requiredText(body.roofType, 'Roof type', 50),
    roofDimensions: {
      length: numberFrom(roof.length, 'Roof length', 1),
      width: numberFrom(roof.width, 'Roof width', 1),
      shadowArea: numberFrom(roof.shadowArea ?? 0, 'Shadow area'),
      condition: text(roof.condition, 'Roof condition', 50),
    },
    shadowAnalysis: text(body.shadowAnalysis, 'Shadow notes', 500),
    panelCount: numberFrom(body.panelCount, 'Panel count', 1, true),
    inverterCount: numberFrom(body.inverterCount ?? 1, 'Inverter count', 1, true),
    inverterModel: requiredText(body.inverterModel, 'Inverter model', 200),
    structureDetails: text(body.structureDetails, 'Structure details', 500),
    cableLength: body.cableLength == null ? null : numberFrom(body.cableLength, 'Cable length'),
    earthingRequired: body.earthingRequired !== false,
    specialNotes: text(body.specialNotes, 'Special instructions', 2000),
  };
}

function readParts(list: any) {
  if (!Array.isArray(list) || !list.length || list.length > 200) {
    throw new HttpError(400, 'NO_PARTS', 'Add at least one part to the bill of materials');
  }
  const seen = new Set<string>();
  return list.map((part, i) => {
    const sku = requiredText(part?.sku, `The SKU of part ${i + 1}`, 60);
    if (seen.has(sku.toLowerCase())) {
      throw new HttpError(400, 'DUPLICATE_SKU', `SKU ${sku} is listed twice. Put the whole quantity on one line`);
    }
    seen.add(sku.toLowerCase());
    return {
      sku,
      itemName: requiredText(part.itemName, `The name of part ${i + 1}`, 200),
      category: oneOf(BOMCategory, part.category, 'category'),
      quantity: numberFrom(part.quantity, `The quantity of part ${i + 1}`, 0.01),
      unit: requiredText(part.unit, `The unit of part ${i + 1}`, 20),
    };
  });
}

/** Saves the survey and its parts list. It can be sent again as a correction until the parts leave the warehouse. */
export async function saveSurvey(user: JwtPayload, body: any) {
  const customer = await findCustomerForUser(user, String(body.customerId || ''));
  const customerId = customer.id;
  const data = { ...readSurvey(body), conductedBy: user.id, bomGenerated: true, completedAt: new Date() };
  const parts = readParts(body.items);

  return prisma.$transaction(async (tx) => {
    await lockActiveCustomer(tx, customerId);
    // The sales visit form can leave an unfinished survey behind, which is continued here
    const existing = await tx.siteSurvey.findFirst({ where: { customerId }, orderBy: { bomGenerated: 'desc' } });
    const isCorrection = !!existing?.bomGenerated;
    if (!isCorrection) {
      const checklist = await tx.documentationChecklist.findUnique({ where: { customerId } });
      if (!checklist?.completedAt) {
        throw new HttpError(409, 'DOCUMENTATION_PENDING', 'The documents of this customer are not approved yet, so the site survey has to wait');
      }
    }
    if (await tx.bOMItem.count({ where: { customerId, status: 'DISPATCHED' } })) {
      throw new HttpError(409, 'ALREADY_DISPATCHED', 'The parts have already left the warehouse, so the survey can no longer be changed');
    }

    const booked: Prisma.VisitWhereInput = { customerId, visitType: 'SITE_SURVEY', status: { in: ['SCHEDULED', 'CHECKED_IN'] } };
    let visitId = existing?.visitId ?? (await tx.visit.findFirst({ where: booked, orderBy: { scheduledAt: 'asc' } }))?.id;
    if (!visitId) {
      // The survey was done without booking a visit first
      const now = new Date();
      const visit = await tx.visit.create({
        data: {
          customerId, visitType: 'SITE_SURVEY', status: 'COMPLETED', scheduledAt: now, scheduledEndAt: now,
          address: customer.address, lat: customer.lat, lng: customer.lng, assignedTo: user.id, scheduledBy: user.id,
        },
      });
      visitId = visit.id;
    }
    await tx.visit.updateMany({ where: booked, data: { status: 'COMPLETED' } });

    const survey = existing
      ? await tx.siteSurvey.update({ where: { id: existing.id }, data })
      : await tx.siteSurvey.create({ data: { ...data, customerId, visitId } });

    // Parts are looked up by SKU at dispatch, so a part in stock gets the warehouse's own spelling
    const stock = await tx.stockItem.findMany({ select: { sku: true, dealerId: true } });
    const known = new Map(stock.filter((s) => isUsableFor(s, customer.dealerId)).map((s) => [s.sku.toLowerCase(), s.sku]));
    await tx.bOMItem.deleteMany({ where: { customerId } });
    await tx.bOMItem.createMany({
      data: parts.map((part) => ({ ...part, sku: known.get(part.sku.toLowerCase()) ?? part.sku, siteSurveyId: survey.id, customerId })),
    });

    await tx.timelineEvent.create({
      data: {
        customerId,
        eventType: isCorrection ? 'SITE_SURVEY_UPDATED' : 'SITE_SURVEY_COMPLETED',
        description: `Site survey ${isCorrection ? 'corrected' : 'completed'}: ${data.panelCount} panels, ${parts.length} parts listed`,
        performedBy: user.id,
      },
    });
    await notify(tx, customer, await staffIds(tx, ['WAREHOUSE'], customer.dealerId), 'NEW_BOM',
      isCorrection ? 'Parts List Changed' : 'New Parts List',
      `${nameOf(customer)} needs ${parts.length} parts. Check the dispatch pipeline.`);
    return survey;
  }, { timeout: 15000 });
}

// ─── Dispatch ─────────────────────────────────────────────────────────────────

/** Surveyed customers whose parts are still in the warehouse, with what is missing for each. */
export async function getPipeline(user: JwtPayload) {
  const customers = await prisma.customer.findMany({
    where: { ...customerScope(user), id: { notIn: await cancelledCustomerIds() }, status: 'ACTIVE', bomItems: { some: { status: { not: 'DISPATCHED' } } } },
    select: {
      id: true, name: true, customerCode: true, city: true, dealerId: true,
      installationUser: { select: { name: true } },
      bomItems: { where: { status: { not: 'DISPATCHED' } }, orderBy: { itemName: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  });
  const skus = [...new Set(customers.flatMap((c) => c.bomItems.map((i) => i.sku)))];
  const stock = await prisma.stockItem.findMany({ where: { sku: { in: skus, mode: 'insensitive' }, ...stockScope(user) } });
  const stockBySku = new Map(stock.map((s) => [s.sku.toLowerCase(), s]));

  return customers.map(({ bomItems, dealerId, ...customer }) => {
    const items = bomItems.map((item) => {
      const found = stockBySku.get(item.sku.toLowerCase());
      const usable = found && isUsableFor(found, dealerId) ? found : null;
      const availableQty = usable?.quantity ?? 0;
      return { ...item, availableQty, inStockList: !!usable, status: availableQty >= item.quantity ? 'GREEN' : 'RED' };
    });
    const missing = items.filter((i) => i.status === 'RED');
    return {
      customer,
      items,
      pipelineStatus: !missing.length ? 'READY_TO_DISPATCH' : missing.length === items.length ? 'BLOCKED' : 'PARTIAL',
      blockedBy: missing.map((i) => ({
        itemName: i.itemName, sku: i.sku, unit: i.unit, required: i.quantity, available: i.availableQty, inStockList: i.inStockList,
      })),
    };
  });
}

/** Sends all parts of a customer at once, or none if anything is short. */
export async function dispatchParts(user: JwtPayload, customerId: string) {
  const customer = await findCustomerForUser(user, customerId);

  return prisma.$transaction(async (tx) => {
    await lockActiveCustomer(tx, customerId);
    // Always in the same order, so two dispatches that share parts wait for each other instead of deadlocking
    const items = await tx.bOMItem.findMany({ where: { customerId, status: { not: 'DISPATCHED' } }, orderBy: { sku: 'asc' } });
    if (!items.length) throw new HttpError(409, 'NOTHING_TO_DISPATCH', 'There are no parts waiting for this customer');

    for (const item of items) {
      // The part may have been added to the stock after the survey, with different capitals in its SKU
      const stock = await tx.stockItem.findFirst({ where: { sku: { equals: item.sku, mode: 'insensitive' }, ...stockScope(user) } });
      const moved = !!stock && isUsableFor(stock, customer.dealerId) && (await moveStock(tx, stock.id, -item.quantity, {
        type: 'OUT', performedBy: user.id, customerId, reference: `DISPATCH-${customer.customerCode}`,
      }));
      if (!moved) {
        throw new HttpError(409, 'INSUFFICIENT_STOCK', `Not enough stock of ${item.itemName} (${item.sku}). Nothing was dispatched`);
      }
      if (item.sku !== stock.sku) {
        // From here on the part carries the warehouse's own spelling
        item.sku = stock.sku;
        await tx.bOMItem.update({ where: { id: item.id }, data: { sku: stock.sku } });
      }
    }
    await tx.bOMItem.updateMany({ where: { customerId }, data: { status: 'DISPATCHED' } });

    const dispatch = await tx.dispatch.create({
      data: {
        customerId,
        dispatchedBy: user.id,
        status: 'DISPATCHED',
        items: items.map(({ itemName, sku, quantity, unit }) => ({ itemName, sku, quantity, unit })),
        dispatchedAt: new Date(),
      },
    });
    await tx.timelineEvent.create({
      data: { customerId, eventType: 'MATERIAL_DISPATCHED', description: `${items.length} parts dispatched to the site`, performedBy: user.id },
    });
    if (customer.assignedInstallation) {
      await notify(tx, customer, [customer.assignedInstallation], 'DISPATCH_ARRIVING', 'Parts Dispatched',
        `The parts for ${nameOf(customer)} are on the way. The system can be installed.`);
    } else {
      await notify(tx, customer, await staffIds(tx, ['ADMIN', 'PROJECT_HEAD'], customer.dealerId), 'DISPATCH_ARRIVING',
        'Assign an Installer', `The parts for ${nameOf(customer)} are on the way. Assign an installer.`);
    }
    return dispatch;
  }, { timeout: 15000 });
}

// ─── Installation and completion ──────────────────────────────────────────────

/** Starts the notes of a dispatch whose shortage was only described, so no part went back to the warehouse's list. */
const OPEN_SHORTAGE = '[SHORTAGE OPEN]';

/** What the installer confirms at the site. InstallationComplete.tsx shows these with the same keys. */
const INSTALLATION_CHECKS: Record<string, string> = {
  structures: 'mounting structures',
  panels: 'panels',
  wiring: 'wiring and earthing',
  inverter: 'inverter',
  testing: 'testing',
  demo: 'customer handover',
};

export async function completeInstallation(user: JwtPayload, customerId: string, body: any) {
  const customer = await findCustomerForUser(user, customerId);
  const notes = text(body?.notes, 'The closing notes', 2000);
  const ticked: string[] = Array.isArray(body?.checks) ? body.checks : [];
  const openChecks = Object.keys(INSTALLATION_CHECKS).filter((key) => !ticked.includes(key));

  return prisma.$transaction(async (tx) => {
    await lockActiveCustomer(tx, customerId);
    const items = await tx.bOMItem.findMany({ where: { customerId }, select: { status: true } });
    if (!items.length) throw new HttpError(409, 'SURVEY_PENDING', 'Do the site survey first');
    if (items.some((i) => i.status !== 'DISPATCHED')) {
      throw new HttpError(409, 'MATERIAL_PENDING', 'Some parts have not reached the site yet. The warehouse has to send them first');
    }
    // Only the latest dispatch can be confirmed, and older shortages were settled by sending parts again
    const latest = await tx.dispatch.findFirst({ where: { customerId }, orderBy: { dispatchedAt: 'desc' } });
    if (latest && latest.status !== 'DELIVERED' && latest.notes?.startsWith(OPEN_SHORTAGE)) {
      throw new HttpError(409, 'SHORTAGE_OPEN', 'A delivery problem is still open. Confirm the delivery once the missing or damaged parts have arrived');
    }
    if (openChecks.length) {
      throw new HttpError(400, 'CHECKS_OPEN', `Not checked yet: ${openChecks.map((key) => INSTALLATION_CHECKS[key]).join(', ')}`);
    }

    await tx.customer.update({ where: { id: customerId }, data: { status: 'INSTALLATION_DONE' } });
    await tx.timelineEvent.create({
      data: {
        customerId,
        eventType: 'INSTALLATION_COMPLETED',
        description: `Installation completed. Checked: ${Object.values(INSTALLATION_CHECKS).join(', ')}${notes ? `. ${notes}` : ''}`,
        metadata: { checks: Object.keys(INSTALLATION_CHECKS) },
        performedBy: user.id,
      },
    });

    const status = await syncCompletion(tx, customerId, user.id);
    if (status !== 'COMPLETED') {
      const accountants = customer.assignedAccountant
        ? [customer.assignedAccountant]
        : await staffIds(tx, ['ACCOUNTANT'], customer.dealerId);
      await notify(tx, customer, accountants, 'FINAL_PAYMENT_DUE', 'Installation Done, Payment Due',
        `${nameOf(customer)} is installed. Collect the remaining payment to complete this customer.`);
    }
    return { id: customerId, status };
  });
}

/**
 * A customer is completed once the system is installed and every invoice is paid, whichever comes last.
 * Call this after changing either. A corrected payment that leaves a balance takes the customer back one step.
 */
export async function syncCompletion(tx: Tx, customerId: string, userId: string) {
  // Updating first locks the customer, so a payment and an installation saved at the same moment see each other
  const customer = await tx.customer.update({ where: { id: customerId }, data: { updatedAt: new Date() } });
  if (customer.status === 'ACTIVE') return customer.status;

  const invoices = await tx.invoice.findMany({ where: { customerId }, select: { dueAmount: true } });
  const isPaid = invoices.length > 0 && invoices.every((i) => i.dueAmount < 0.01);
  const status = isPaid ? 'COMPLETED' : 'INSTALLATION_DONE';
  if (status === customer.status) return status;

  await tx.customer.update({ where: { id: customerId }, data: { status } });
  await tx.timelineEvent.create({
    data: {
      customerId,
      eventType: isPaid ? 'CUSTOMER_COMPLETED' : 'CUSTOMER_REOPENED',
      description: isPaid ? 'Installed and fully paid. Customer completed' : 'A payment was corrected, so a balance is due again',
      performedBy: userId,
    },
  });
  if (isPaid) {
    const leaders = await staffIds(tx, ['ADMIN', 'PROJECT_HEAD'], customer.dealerId);
    await notify(tx, customer, [...new Set([...leaders, customer.assignedSalesperson])], 'CUSTOMER_COMPLETED', 'Customer Completed',
      `${nameOf(customer)} is installed and fully paid.`);
  }
  return status;
}

export async function getInstallerDispatches(user: JwtPayload) {
  const scope = user.role === UserRole.INSTALLATION
    ? { ...customerScope(user), assignedInstallation: user.id }
    : customerScope(user);

  return prisma.dispatch.findMany({
    where: { customer: scope },
    include: {
      customer: { select: { id: true, name: true, customerCode: true, phone: true, city: true, dealerId: true } },
      dispatcher: { select: { id: true, name: true } },
    },
    orderBy: { dispatchedAt: 'desc' },
  });
}

export async function confirmDispatchDelivery(
  user: JwtPayload,
  dispatchId: string,
  body: { delivered?: boolean; missingItems?: string[]; notes?: string }
) {
  const dispatch = await prisma.dispatch.findFirst({
    where: { id: dispatchId, customer: customerScope(user) },
    include: {
      customer: {
        select: { id: true, name: true, customerCode: true, dealerId: true, assignedInstallation: true },
      },
    },
  });
  if (!dispatch) throw new HttpError(404, 'NOT_FOUND', 'Dispatch record not found');
  if (user.role === UserRole.INSTALLATION && dispatch.customer.assignedInstallation !== user.id) {
    throw new HttpError(403, 'FORBIDDEN', 'Only the assigned installer can confirm this dispatch');
  }
  if (dispatch.status === 'DELIVERED') {
    throw new HttpError(409, 'ALREADY_DELIVERED', 'This dispatch is already marked as delivered');
  }

  const missingItems = Array.isArray(body?.missingItems)
    ? body.missingItems.map((s) => String(s).trim()).filter(Boolean)
    : [];
  const hasShortage = body?.delivered === false || missingItems.length > 0;
  const noteText = text(body?.notes, 'Delivery notes', 1000);

  if (hasShortage && !missingItems.length && !noteText) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'List the missing parts or explain the delivery discrepancy');
  }

  // The parts reported missing, as the warehouse knows them
  const sent = (Array.isArray(dispatch.items) ? dispatch.items : []) as { itemName: string; sku: string; quantity: number; unit: string }[];
  const missingSkus = [...new Set(sent
    .filter((it) => missingItems.some((m) => m === it.sku || m === it.itemName || m.startsWith(`${it.itemName} (`)))
    .map((it) => it.sku))];

  return prisma.$transaction(async (tx) => {
    // Once the system is installed, nothing is left to wait for or to send again
    if (hasShortage) await lockActiveCustomer(tx, dispatch.customer.id);
    // Missing parts go back on the warehouse's list to be sent again, and the installation waits for them
    if (missingSkus.length) {
      await tx.bOMItem.updateMany({
        where: { customerId: dispatch.customer.id, sku: { in: missingSkus }, status: 'DISPATCHED' },
        data: { status: 'PENDING' },
      });
    }

    const nextNotes = hasShortage
      ? `${missingSkus.length ? '[SHORTAGE REPORTED]' : OPEN_SHORTAGE} ${missingItems.length ? `Missing: ${missingItems.join(', ')}. ` : ''}${noteText || ''}`.trim()
      : noteText || dispatch.notes;

    const updated = await tx.dispatch.update({
      where: { id: dispatch.id },
      data: {
        status: hasShortage ? dispatch.status : 'DELIVERED',
        notes: nextNotes,
      },
    });

    const summary = hasShortage
      ? `Installer reported missing parts on dispatch: ${missingItems.join(', ') || noteText}${missingSkus.length ? '. They are back on the warehouse list to be sent again' : '. The installation waits until the delivery is confirmed'}`
      : `All dispatched parts confirmed delivered at site${noteText ? `. ${noteText}` : ''}`;

    await tx.timelineEvent.create({
      data: {
        customerId: dispatch.customer.id,
        eventType: hasShortage ? 'DISPATCH_SHORTAGE_REPORTED' : 'DISPATCH_DELIVERED',
        description: summary,
        metadata: { dispatchId: dispatch.id, missingItems, notes: noteText },
        performedBy: user.id,
      },
    });

    const notifyRoles = ['WAREHOUSE', 'PROJECT_HEAD'];
    await notify(
      tx,
      dispatch.customer,
      await staffIds(tx, notifyRoles, dispatch.customer.dealerId),
      hasShortage ? 'DISPATCH_SHORTAGE' : 'DISPATCH_DELIVERED',
      hasShortage ? 'Missing Parts Reported on Site' : 'Parts Delivered at Site',
      `${nameOf(dispatch.customer)}: ${summary}`
    );

    return updated;
  });
}

export async function cancelCustomer(
  user: JwtPayload,
  customerId: string,
  body: { reason?: string; refundAmount?: number; returnStock?: boolean }
) {
  if (!['ADMIN', 'PROJECT_HEAD', 'DEALER_ADMIN'].includes(user.role)) {
    throw new HttpError(403, 'FORBIDDEN', 'Only Admin, Project Head, or Dealer Admin may cancel a customer');
  }

  const customer = await findCustomerForUser(user, customerId);
  const existingSetting = await prisma.systemSetting.findUnique({ where: { key: `CANCELLED_CUSTOMER_${customerId}` } });
  if (existingSetting) {
    throw new HttpError(409, 'ALREADY_CANCELLED', 'This customer is already cancelled');
  }

  const reason = requiredText(body?.reason, 'Cancellation reason', 1000);
  const refundAmount = body?.refundAmount !== undefined && body?.refundAmount !== null
    ? numberFrom(body.refundAmount, 'Refund amount', 0)
    : 0;
  const returnStock = Boolean(body?.returnStock);

  return prisma.$transaction(async (tx) => {
    const paid = (await tx.payment.aggregate({ where: { customerId }, _sum: { amount: true } }))._sum.amount ?? 0;
    if (refundAmount > paid + 0.01) {
      throw invalid(paid > 0
        ? `The refund cannot be more than the ₹${paid.toLocaleString('en-IN')} this customer has paid`
        : 'This customer has not paid anything, so there is nothing to refund');
    }

    let returnedItemsCount = 0;

    if (returnStock) {
      const dispatchedBom = await tx.bOMItem.findMany({ where: { customerId, status: 'DISPATCHED' } });
      for (const item of dispatchedBom) {
        const stock = await tx.stockItem.findFirst({
          where: { sku: item.sku, ...(customer.dealerId ? { OR: [{ dealerId: customer.dealerId }, { dealerId: null }] } : {}) },
        });
        if (stock) {
          await moveStock(tx, stock.id, item.quantity, {
            type: 'IN',
            performedBy: user.id,
            customerId,
            reference: `CANCEL-RETURN-${customer.customerCode}`,
            notes: `Stock returned upon customer cancellation (${reason})`,
          });
          returnedItemsCount++;
        }
      }
      if (dispatchedBom.length > 0) {
        await tx.bOMItem.updateMany({ where: { customerId, status: 'DISPATCHED' }, data: { status: 'PENDING' } });
      }
    }

    // Cancel any open tasks mentioning this customer code or name
    await tx.task.updateMany({
      where: {
        status: { notIn: ['COMPLETED', 'CANCELLED'] },
        OR: [
          { title: { contains: customer.customerCode } },
          { description: { contains: customer.customerCode } },
        ],
      },
      data: { status: 'CANCELLED' },
    });

    await tx.visit.updateMany({ where: { customerId, status: 'SCHEDULED' }, data: { status: 'CANCELLED' } });

    // Zero out unpaid DRAFT invoices (preserving paid invoices for accounting/refund audit)
    await tx.invoice.updateMany({
      where: { customerId, status: 'DRAFT', paidAmount: 0 },
      data: { dueAmount: 0 },
    });

    const cancellationInfo = {
      customerId,
      cancelledAt: new Date().toISOString(),
      cancelledBy: user.id,
      reason,
      refundAmount,
      returnStock,
      returnedItemsCount,
    };

    await tx.systemSetting.upsert({
      where: { key: `CANCELLED_CUSTOMER_${customerId}` },
      update: { value: JSON.stringify(cancellationInfo), updatedBy: user.id },
      create: { key: `CANCELLED_CUSTOMER_${customerId}`, value: JSON.stringify(cancellationInfo), updatedBy: user.id },
    });

    await tx.timelineEvent.create({
      data: {
        customerId,
        eventType: 'CUSTOMER_CANCELLED',
        description: `Customer cancelled: ${reason}${refundAmount > 0 ? ` · Refund planned: ₹${Math.round(refundAmount).toLocaleString('en-IN')}` : ''}${returnStock ? ` · ${returnedItemsCount} SKU(s) returned to stock` : ''}`,
        metadata: cancellationInfo,
        performedBy: user.id,
      },
    });

    const recipients = await staffIds(tx, ['ADMIN', 'PROJECT_HEAD', 'ACCOUNTANT', 'WAREHOUSE'], customer.dealerId);
    await notify(
      tx,
      customer,
      [...new Set([...recipients, customer.assignedSalesperson])],
      'CUSTOMER_CANCELLED',
      'Customer Cancelled',
      `${nameOf(customer)} was cancelled (${reason}).`
    );

    if (refundAmount > 0) {
      await notify(tx, customer, await staffIds(tx, ['ADMIN', 'ACCOUNTANT'], customer.dealerId), 'REFUND_DUE', 'Refund to Pay',
        `Pay ${rupees(refundAmount)} back to ${nameOf(customer)}, then record it on the customer's page.`);
    }

    return cancellationInfo;
  });
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Records money paid back to a cancelled customer, up to the refund that was approved with the cancellation.
 * A refund is a payment with a negative amount, so every total of money received goes down with it.
 */
export async function recordRefund(user: JwtPayload, body: any) {
  requireCustomerPermission(user, 'recordPayment');
  const customer = await findCustomerForUser(user, String(body.customerId));
  const amount = cents(numberFrom(Number(body.amount), 'Refund amount', 0.01));
  const mode = oneOf(PaymentMode, body.mode, 'payment mode');
  const transactionRef = text(body.transactionRef, 'Transaction reference', 100);
  const notes = text(body.notes, 'Notes', 500);
  const paymentDate = body.paymentDate ? new Date(body.paymentDate) : new Date();
  if (isNaN(paymentDate.getTime())) throw invalid('The refund date is not valid');
  if (paymentDate > new Date()) throw new HttpError(400, 'FUTURE_DATE', 'The refund date cannot be in the future');

  return prisma.$transaction(async (tx) => {
    // This locks the customer, so two refunds at once cannot both use the same approved amount
    await tx.customer.update({ where: { id: customer.id }, data: { updatedAt: new Date() } });
    const setting = await tx.systemSetting.findUnique({ where: { key: `CANCELLED_CUSTOMER_${customer.id}` } });
    if (!setting) throw new HttpError(409, 'NOT_CANCELLED', 'Only a cancelled customer can get a refund');

    let approved = 0;
    try { approved = Number(JSON.parse(setting.value).refundAmount) || 0; } catch { /* an unreadable record approves nothing */ }
    const refunded = -((await tx.payment.aggregate({ where: { customerId: customer.id, amount: { lt: 0 } }, _sum: { amount: true } }))._sum.amount ?? 0);
    const left = cents(approved - refunded);
    if (amount > left) {
      throw new HttpError(409, 'EXCEEDS_REFUND', left > 0
        ? `Only ${rupees(left)} of the approved refund is still to be paid`
        : 'No approved refund is left to pay to this customer');
    }

    // The money comes off the invoices it was paid on
    const invoices = await tx.invoice.findMany({
      where: { customerId: customer.id, paidAmount: { gt: 0 } }, orderBy: { createdAt: 'desc' }, select: { id: true, paidAmount: true },
    });
    const parts: { invoiceId: string | null; amount: number }[] = [];
    let rest = amount;
    for (const invoice of invoices) {
      const part = cents(Math.min(rest, invoice.paidAmount));
      if (part <= 0) continue;
      await tx.invoice.update({ where: { id: invoice.id }, data: { paidAmount: { decrement: part } } });
      parts.push({ invoiceId: invoice.id, amount: part });
      rest = cents(rest - part);
    }
    if (rest > 0) parts.push({ invoiceId: null, amount: rest });

    for (const part of parts) {
      await tx.payment.create({
        data: {
          customerId: customer.id, invoiceId: part.invoiceId, amount: -part.amount, paymentDate, mode, milestone: 'OTHER',
          transactionRef, recordedBy: user.id, notes: notes || 'Refund',
        },
      });
    }
    await tx.timelineEvent.create({
      data: {
        customerId: customer.id,
        eventType: 'REFUND_PAID',
        description: `Refund of ${rupees(amount)} paid via ${mode}${transactionRef ? `, ref ${transactionRef}` : ''}`,
        performedBy: user.id,
      },
    });
    return { customerId: customer.id, refunded: cents(refunded + amount), left: cents(left - amount) };
  });
}

// ─── Installer's lists ────────────────────────────────────────────────────────

export async function getInstallerCustomers(user: JwtPayload) {
  const notCancelled = { id: { notIn: await cancelledCustomerIds() } };
  const customers = await prisma.customer.findMany({
    // An installer gets their own customers; others see everyone who has an installer
    where: {
      ...customerScope(user),
      ...notCancelled,
      ...(user.role === UserRole.INSTALLATION ? {} : { assignedInstallation: { not: null } }),
    },
    select: {
      id: true, name: true, customerCode: true, phone: true, address: true, city: true, lat: true, lng: true, status: true,
      installationUser: { select: { name: true } },
      docChecklist: { select: { completedAt: true } },
      siteSurveys: { select: { bomGenerated: true } },
      bomItems: { select: { status: true } },
      dispatches: {
        orderBy: { dispatchedAt: 'desc' },
        take: 1,
        select: { id: true, status: true, items: true, dispatchedAt: true, notes: true },
      },
      visits: {
        where: { visitType: 'SITE_SURVEY', status: { in: ['SCHEDULED', 'CHECKED_IN'] } },
        orderBy: { scheduledAt: 'asc' },
        take: 1,
        select: { scheduledAt: true },
      },
      timelineEvents: {
        where: { eventType: 'INSTALLATION_COMPLETED' },
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { createdAt: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  return customers.map(({ docChecklist, siteSurveys, bomItems, dispatches, visits, timelineEvents, installationUser, ...customer }) => ({
    ...customer,
    installer: installationUser?.name ?? null,
    stage: stageOf({ status: customer.status, docChecklist, siteSurveys, bomItems }),
    partCount: bomItems.length,
    latestDispatch: dispatches[0] ?? null,
    surveyAt: visits[0]?.scheduledAt ?? null,
    installedAt: timelineEvents[0]?.createdAt ?? null,
  }));
}

const DAY = 24 * 60 * 60 * 1000;
const INDIA_OFFSET = 330 * 60 * 1000;

/** Today's sites: surveys that are due or were done today, and systems that are ready to be installed. */
export async function getInstallerRoute(user: JwtPayload) {
  const dayStart = new Date(Math.floor((Date.now() + INDIA_OFFSET) / DAY) * DAY - INDIA_OFFSET);
  const dayEnd = new Date(dayStart.getTime() + DAY);

  const visits = await prisma.visit.findMany({
    where: {
      assignedTo: user.id,
      visitType: 'SITE_SURVEY',
      customerId: { not: null, notIn: await cancelledCustomerIds() },
      OR: [
        { status: { in: ['SCHEDULED', 'CHECKED_IN'] }, scheduledAt: { lt: dayEnd } },
        { status: 'COMPLETED', scheduledAt: { gte: dayStart, lt: dayEnd } },
      ],
    },
    include: { customer: { select: { name: true, phone: true } } },
    orderBy: { scheduledAt: 'asc' },
  });
  const installations = (await getInstallerCustomers(user)).filter(
    (c) => c.stage === 'INSTALLATION' || (c.installedAt && c.installedAt >= dayStart),
  );

  return [
    ...visits.map((v) => ({
      id: v.id, customerId: v.customerId, name: v.customer?.name, phone: v.customer?.phone, address: v.address,
      lat: v.lat, lng: v.lng, scheduledAt: v.scheduledAt, status: v.status, type: 'SITE_SURVEY',
    })),
    ...installations.map((c) => ({
      id: `install-${c.id}`, customerId: c.id, name: c.name, phone: c.phone, address: [c.address, c.city].filter(Boolean).join(', '),
      lat: c.lat, lng: c.lng, scheduledAt: null, status: c.stage === 'INSTALLATION' ? 'READY' : 'COMPLETED', type: 'INSTALLATION',
    })),
  ];
}
