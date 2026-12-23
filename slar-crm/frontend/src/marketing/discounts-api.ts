import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { isAxiosError } from 'axios';
import { request, type Access } from './api';

const uid = z.string().uuid();
const money = z.string();
const optional = z.string().nullable();
export const offer = z.object({
  name: z.string(), description: optional, code: optional, discountType: z.enum(['FIXED','PERCENTAGE']),
  discountValue: money, currency: z.string(), maxDiscount: optional, minOrder: optional,
  minCapacityKw: optional, maxCapacityKw: optional, projectCategories: z.array(z.string()), locations: z.array(z.string()),
  startsAt: z.string(), expiresAt: z.string(), terms: optional, eventId: uid.nullable(), eventOccurrenceOn: optional,
});
const approvalSummary = z.object({ id: uid, status: z.string(), comments: optional, revision: z.number(),
  submittedBy: uid, reviewerId: uid.nullable(), submittedAt: z.string(), reviewedAt: optional });
export const discount = offer.extend({
  id: uid, scopeId: z.string(), status: z.string(), effectiveStatus: z.string(), revision: z.number(),
  createdBy: uid, createdAt: z.string(), updatedAt: z.string(), approval: approvalSummary.nullable(),
  event: z.object({ id: uid, name: z.string(), status: z.string() }).nullable(),
});
export const approval = approvalSummary.extend({
  scopeId: z.string(), submitterName: z.string(), reviewerName: optional,
  target: z.enum(['promotion','campaign','content']), canReview: z.boolean(),
  object: z.object({ id: uid, revision: z.number(), status: z.string(),
    channel: z.string().optional(), name: z.string().optional(), subject: optional.optional(), caption: optional.optional(), textBody: optional.optional(),
    discountType: z.string().optional(), discountValue: money.optional(), currency: z.string().optional(),
    description: optional.optional(), terms: optional.optional(), maxDiscount: optional.optional(), minOrder: optional.optional(),
    minCapacityKw: optional.optional(), maxCapacityKw: optional.optional(), locations: z.array(z.string()).optional(),
    projectCategories: z.array(z.string()).optional(), startsAt: z.string().optional(), expiresAt: z.string().optional(),
    eventId: optional.optional(), eventOccurrenceOn: optional.optional(), code: optional.optional(), htmlBody: optional.optional(), hashtags: z.array(z.string()).optional(),
    callToAction: optional.optional(), language: z.string().optional(), campaignId: uid.optional(), mediaId: optional.optional(),
    scheduledAt: optional.optional(), timezone: z.string().optional(), promotionId: optional.optional(), audienceId: optional.optional(),
  }),
});
export type Discount = z.infer<typeof discount>;
export type Approval = z.infer<typeof approval>;
export type Offer = z.infer<typeof offer>;
export const previewSchema = z.object({ original: money, discount: money, final: money, currency: z.string(),
  reasons: z.array(z.string()), validNow: z.boolean(), eligible: z.boolean() });
export type Preview = z.infer<typeof previewSchema>;
type Workspace = { owner: string; access: Access };

export function useDiscountList({ owner, access }: Workspace, filters: object) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'discounts', owner, filters],
    queryFn: async ({ signal }) => {
      const result = await request('discounts', z.object({ total: z.number(), page: z.number(), items: z.array(discount) }),
        signal, { ...filters, scopeId: owner });
      if (result.items.some(row => row.scopeId !== owner)) throw new Error('Invalid scope');
      return result;
    }, retry: false, gcTime: 0,
  });
}
export function useApprovals({ owner, access }: Workspace, filters: object) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'approvals', owner, filters],
    queryFn: async ({ signal }) => {
      const result = await request('approvals', z.object({ total: z.number(), page: z.number(), items: z.array(approval) }),
        signal, { ...filters, scopeId: owner });
      if (result.items.some(row => row.scopeId !== owner)) throw new Error('Invalid scope');
      return result;
    }, retry: false, gcTime: 0,
  });
}
export function useMetrics({ owner, access }: Workspace) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'discountMetrics', owner],
    queryFn: ({ signal }) => request('discounts/metrics', z.object({ active: z.number(), pending: z.number() }), signal, { scopeId: owner }),
    enabled: !!owner, retry: false, gcTime: 0,
  });
}
export const mutationResponse = z.object({ id: uid, revision: z.number() });
export function phase6Error(error: unknown) {
  const status = isAxiosError(error) ? error.response?.status : 0;
  return status === 409 ? 'conflict' : status === 400 ? 'offerInvalid' : 'error';
}
// The API names the first invalid offer field before a colon.
export function invalidField(error: unknown) {
  const message: unknown = isAxiosError(error) && error.response?.status === 400 ? error.response.data?.error?.message : '';
  const field = typeof message === 'string' ? message.split(':')[0] : '';
  return field in offer.shape ? field : '';
}
// Offer validity is entered as whole India days and stored as instants.
export const localDay = (instant: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date(instant));
export const localTime = (instant: string, language: string, timeZone = 'Asia/Kolkata') =>
  new Date(instant).toLocaleString(language, { timeZone, dateStyle: 'medium', timeStyle: 'short' });
export function version(row: Discount) {
  return { revision: row.revision, updatedAt: row.updatedAt };
}
export function moneyFormat(value: string, currency: string, language: string) {
  const [whole, fraction = ''] = value.split('.');
  const formatter = new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
    style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
  return formatter.formatToParts(BigInt(whole)).map(part => part.type === 'fraction' ?
    fraction.padEnd(2, '0') : part.value).join('');
}
