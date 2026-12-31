import { prisma } from '../lib/clients';
import { JwtPayload, UserRole } from '@slar-crm/shared';
import { startOfIndiaDay } from './india-time';

/** An error whose status and code reach the client through the global error handler. */
export class HttpError extends Error {
  constructor(public statusCode: number, public code: string, message: string) {
    super(message);
  }
}

/** A time something is booked for. One that is over is refused, with a minute's grace for the way here. */
export function parseBookingTime(value: unknown, label: string): Date {
  const at = new Date(value as string);
  if (!value || isNaN(at.getTime())) throw new HttpError(400, 'VALIDATION_ERROR', `${label} is not valid`);
  if (at.getTime() < Date.now() - 60_000) throw new HttpError(400, 'TIME_IN_PAST', `${label} is already over. Choose a later time`);
  return at;
}

/** The same for a day without a time: today still counts. */
export function parseBookingDay(value: unknown, label: string): Date {
  const at = new Date(value as string);
  if (!value || isNaN(at.getTime())) throw new HttpError(400, 'VALIDATION_ERROR', `${label} is not valid`);
  if (at < startOfIndiaDay()) throw new HttpError(400, 'TIME_IN_PAST', `${label} is already over. Choose today or a later day`);
  return at;
}

/** Roles that work on leads, visits and proposals. */
export const SALES_ROLES = [
  UserRole.ADMIN,
  UserRole.PROJECT_HEAD,
  UserRole.CALLING_STAFF,
  UserRole.SALESPERSON,
  UserRole.DEALER_ADMIN,
  UserRole.DEALER_STAFF,
];

/** Dealers see only their own leads; salespeople see only leads assigned to them. */
export function leadScope(user: JwtPayload) {
  const where: any = {};
  if (user.dealerId) where.dealerId = user.dealerId;
  if (user.role === UserRole.SALESPERSON) where.assignedSalesperson = user.id;
  return where;
}

export async function findLeadForUser(user: JwtPayload, id: string) {
  const lead = await prisma.lead.findFirst({ where: { id, ...leadScope(user) } });
  if (!lead) throw new HttpError(404, 'NOT_FOUND', 'Lead not found');
  return lead;
}

export async function findProposalForUser(user: JwtPayload, id: string) {
  const proposal = await prisma.solarProposal.findFirst({ where: { id, lead: leadScope(user) } });
  if (!proposal) throw new HttpError(404, 'NOT_FOUND', 'Proposal not found');
  return proposal;
}

/** The sales office sees every visit of its company or dealer; everyone else only the visits they go on themselves. */
export function visitScope(user: JwtPayload) {
  const where: any = {};
  if (user.role === UserRole.SALESPERSON || !SALES_ROLES.includes(user.role)) where.assignedTo = user.id;
  if (user.dealerId) {
    where.OR = [{ lead: { dealerId: user.dealerId } }, { customer: { dealerId: user.dealerId } }];
  }
  return where;
}

export async function findVisitForUser(user: JwtPayload, id: string) {
  const visit = await prisma.visit.findFirst({ where: { id, ...visitScope(user) } });
  if (!visit) throw new HttpError(404, 'NOT_FOUND', 'Visit not found');
  return visit;
}

/** An active salesperson of the same dealer (or of the main company when dealerId is null). */
export async function findSalesperson(id: string, dealerId: string | null) {
  const salesperson = await prisma.user.findFirst({
    where: { id, role: 'SALESPERSON', isActive: true, dealerId },
  });
  if (!salesperson) {
    throw new HttpError(400, 'INVALID_SALESPERSON', 'Choose an active salesperson from the same dealer as this lead');
  }
  return salesperson;
}

/** A lead that already produced a customer is finished: nothing may sell to it or convert it again. */
export async function assertNotCustomer(leadId: string) {
  const customer = await prisma.customer.findFirst({ where: { leadId }, select: { customerCode: true } });
  if (customer) {
    throw new HttpError(409, 'ALREADY_CUSTOMER', `This lead is already customer ${customer.customerCode}`);
  }
}

const CANCELLED_PREFIX = 'CANCELLED_CUSTOMER_';

/** Cancelled customers keep their records, but nobody has work left with them and they owe nothing. */
export async function cancelledCustomerIds(): Promise<string[]> {
  const settings = await prisma.systemSetting.findMany({ where: { key: { startsWith: CANCELLED_PREFIX } }, select: { key: true } });
  return settings.map((s) => s.key.slice(CANCELLED_PREFIX.length));
}

export async function assertNotCancelled(customerId: string, db: Pick<typeof prisma, 'systemSetting'> = prisma) {
  const cancelled = await db.systemSetting.findUnique({ where: { key: CANCELLED_PREFIX + customerId } });
  if (cancelled) throw new HttpError(409, 'CUSTOMER_CANCELLED', 'This customer has been cancelled');
}

/** Dealers see only their own customers; field staff see only customers assigned to them. */
export function customerScope(user: JwtPayload) {
  const where: any = {};
  if (user.dealerId) where.dealerId = user.dealerId;
  if (user.role === UserRole.SALESPERSON) where.assignedSalesperson = user.id;
  if (user.role === UserRole.DOCUMENTATION) where.assignedDocumentation = user.id;
  if (user.role === UserRole.INSTALLATION) where.assignedInstallation = user.id;
  return where;
}

export async function findCustomerForUser(user: JwtPayload, id: string) {
  const customer = await prisma.customer.findFirst({ where: { id, ...customerScope(user) } });
  if (!customer) throw new HttpError(404, 'NOT_FOUND', 'Customer not found');
  return customer;
}

/**
 * A dealer's people see only their own dealer's escalations. Admins, project heads and the dealer's own office
 * see all of those; everyone else sees only the escalations they sent or received.
 */
export function escalationScope(user: JwtPayload) {
  const and: any[] = [];
  if (user.dealerId) {
    const dealerId = user.dealerId;
    // A customer's escalation belongs to the customer's dealer, a task's to the dealer of the person who is late
    and.push({ OR: [{ customer: { dealerId } }, { customerId: null, assignee: { dealerId } }] });
  }
  const seesAll =
    user.role === UserRole.ADMIN || user.role === UserRole.PROJECT_HEAD ||
    (!!user.dealerId && (user.role === UserRole.DEALER_ADMIN || user.role === UserRole.DEALER_STAFF));
  if (!seesAll) and.push({ OR: [{ fromUserId: user.id }, { toUserId: user.id }] });
  return { AND: and };
}

const FINANCE_VIEWERS: string[] = [
  UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.ACCOUNTANT, UserRole.DOCUMENTATION,
  UserRole.SALESPERSON, UserRole.DEALER_ADMIN, UserRole.DEALER_STAFF,
];
/** The roles that POST /visits accepts */
export const VISIT_SCHEDULERS: UserRole[] = [
  UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.CALLING_STAFF, UserRole.SALESPERSON, UserRole.DEALER_ADMIN,
];
const CUSTOMER_EDITORS: string[] = [
  UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.DEALER_ADMIN, UserRole.SALESPERSON, UserRole.DOCUMENTATION,
];
const PAYMENT_RECORDERS: string[] = [UserRole.ADMIN, UserRole.PROJECT_HEAD, UserRole.ACCOUNTANT, UserRole.DEALER_ADMIN];

/** What a role may do with a customer it can open. The customer page shows its buttons from this too. */
export function customerPermissions(role: UserRole) {
  const viewFinance = FINANCE_VIEWERS.includes(role);
  return {
    viewFinance,
    recordPayment: PAYMENT_RECORDERS.includes(role),
    documents: viewFinance || role === UserRole.INSTALLATION,
    reassign: role === UserRole.ADMIN || role === UserRole.PROJECT_HEAD,
    scheduleVisit: VISIT_SCHEDULERS.includes(role),
    edit: CUSTOMER_EDITORS.includes(role),
  };
}

export function requireCustomerPermission(user: JwtPayload, permission: keyof ReturnType<typeof customerPermissions>) {
  if (!customerPermissions(user.role)[permission]) {
    throw new HttpError(403, 'FORBIDDEN', 'Your role is not allowed to do this');
  }
}

const AADHAAR_VIEWERS: string[] = [
  UserRole.ADMIN,
  UserRole.PROJECT_HEAD,
  UserRole.DOCUMENTATION,
  UserRole.SALESPERSON,
  UserRole.DEALER_ADMIN,
];

/** Documents that state the price or Aadhaar KYC stay with the roles that need them. */
export function documentScope(user: JwtPayload) {
  const excluded: string[] = [];
  if (!customerPermissions(user.role).viewFinance) {
    excluded.push('INVOICE', 'AGREEMENT');
  }
  if (!AADHAAR_VIEWERS.includes(user.role)) {
    excluded.push('AADHAAR_FRONT', 'AADHAAR_BACK');
  }
  return excluded.length ? { type: { notIn: excluded as any[] } } : {};
}

export function parsePageParams(query: Record<string, any>, defaultLimit = 50, maxLimit = 200) {
  const pageRaw = Number(query?.page);
  const limitRaw = Number(query?.limit);
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1;
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1
    ? Math.min(maxLimit, Math.floor(limitRaw))
    : defaultLimit;
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}
