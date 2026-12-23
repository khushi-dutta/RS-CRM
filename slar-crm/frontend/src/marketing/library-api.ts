import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { z } from 'zod';
import { request, type Access } from './api';
import type { Workspace } from './events';

const uid = z.string().uuid();
const at = z.string().datetime();
export const statusSets = {
  rawLeadStatuses: ['NEW','CALLED','FOLLOW_UP','INTERESTED','NOT_INTERESTED','CALL_NOT_RECEIVED','WRONG_NUMBER','CONVERTED','DUPLICATE'],
  leadStatuses: ['NEW','FOLLOW_UP','VISIT_SCHEDULED','PROPOSAL_SENT','NEGOTIATION','WON','LOST'],
  customerStatuses: ['ACTIVE','INSTALLATION_DONE','COMPLETED'],
} as const;
export const sources = ['RAW_LEAD','LEAD','CUSTOMER'] as const;
export const statusField = { RAW_LEAD: 'rawLeadStatuses', LEAD: 'leadStatuses', CUSTOMER: 'customerStatuses' } as const;
export const outcomes = ['ELIGIBLE','MISSING','UNKNOWN','WITHDRAWN','UNSUBSCRIBED','SUPPRESSED'] as const;
export const filters = z.object({ sources: z.array(z.enum(sources)), locations: z.array(z.string()),
  rawLeadStatuses: z.array(z.string()), leadStatuses: z.array(z.string()), customerStatuses: z.array(z.string()) });
export type AudienceFilters = z.infer<typeof filters>;
export const audience = filters.extend({ id: uid, scopeId: z.string(), name: z.string(), description: z.string().nullable(),
  createdBy: uid, createdAt: at, updatedAt: at });
export type Audience = z.infer<typeof audience>;
const count = z.number().int().nonnegative();
export const audiencePreview = z.object({ page: count, total: count,
  counts: z.object({ matched: count, bySource: z.object({ RAW_LEAD: count, LEAD: count, CUSTOMER: count }), missingEmail: count,
    invalidEmail: count, validRecords: count, duplicateRecords: count, uniqueEmails: count, eligible: count, excluded: count,
    exclusions: z.object({ MISSING: count, UNKNOWN: count, WITHDRAWN: count, UNSUBSCRIBED: count, SUPPRESSED: count }) }),
  items: z.array(z.object({ email: z.string(), displayName: z.string().nullable(), sources: z.array(z.enum(sources)), outcome: z.enum(outcomes) })) });

export const consentStates = ['UNKNOWN','GRANTED','WITHDRAWN','UNSUBSCRIBED','SUPPRESSED'] as const;
export const consentSources = ['SIGNED_FORM','WEBSITE_FORM','EMAIL_REQUEST','PHONE_CALL','IN_PERSON','OTHER'] as const;
export const consent = z.object({ id: uid, scopeId: z.string(), email: z.string(), channel: z.string(), status: z.enum(consentStates),
  source: z.string(), grantedAt: at.nullable(), withdrawnAt: at.nullable(), suppressionReason: z.string().nullable(),
  createdAt: at, updatedAt: at, verification: z.enum(['MANUAL_ASSERTION','UNSPECIFIED','RECIPIENT_ACTION','PROVIDER_EVENT']) });
export type Consent = z.infer<typeof consent>;
export const consentDetail = consent.extend({ history: z.array(z.object({ operation: z.string(), status: z.enum(consentStates),
  source: z.string(), evidence: z.string().nullable(), actorId: z.string().nullable(), at: z.string() })) });

export const channels = ['EMAIL','FACEBOOK','INSTAGRAM'] as const;
export const templateCategories = ['FESTIVAL_GREETING','FESTIVAL_DISCOUNT','PROMOTIONAL_OFFER','COMPANY_ANNIVERSARY',
  'HOLIDAY_GREETING','SEASONAL_SOLAR','SOLAR_AWARENESS','CONSULTATION_INVITATION','CUSTOM_CONTENT'] as const;
export const variables = ['customerName','companyName','festivalName','eventName','discount','offerCode','validUntil',
  'contactNumber','website','bookingLink'] as const;
const text = z.string().nullable();
export const content = z.object({ channel: z.enum(channels), language: z.enum(['en','hi']), category: z.enum(templateCategories),
  subject: text, body: z.string(), textBody: text, ctaText: text, ctaUrl: text, hashtags: z.array(z.string()) });
export type Content = z.infer<typeof content>;
export const template = content.extend({ id: uid, scopeId: z.string(), name: z.string(), variables: z.array(z.string()),
  version: z.number().int(), status: z.enum(['ACTIVE','ARCHIVED']), createdBy: uid, createdAt: at, updatedAt: at });
export type Template = z.infer<typeof template>;
export const templateDetail = template.extend({ versions: z.array(z.object({ id: uid, version: z.number(),
  status: z.enum(['ACTIVE','ARCHIVED']), createdAt: at })) });
export const templatePreview = z.object({ subject: text, html: text, text, caption: text, missing: z.array(z.string()),
  variables: z.array(z.string()), sampled: z.array(z.string()), warnings: z.array(z.enum(['EVENT_UNVERIFIED','OFFER_NOT_ACTIVE'])) });

export const pageOf = <T extends z.ZodTypeAny>(item: T) => z.object({ total: count, page: count, items: z.array(item).max(20) });
// Each key carries the user and owner. gcTime 0 drops data as soon as its view closes.
export function useScoped<T extends z.ZodTypeAny>({ owner, access }: Workspace, path: string, schema: T, params: object = {}, body?: object) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'library', owner, path, params, body ?? null],
    queryFn: async ({ signal }): Promise<z.output<T>> => {
      const result: unknown = await request(path, schema, signal, { ...params, scopeId: owner }, body ? 'post' : 'get', body);
      const rows = [result, ...((result as { items?: unknown[] }).items ?? [])] as { scopeId?: string }[];
      if (rows.some(row => row.scopeId !== undefined && row.scopeId !== owner)) throw new Error('Invalid scope');
      return result as z.output<T>;
    }, retry: false, gcTime: 0,
  });
}
export const write = <T extends z.ZodTypeAny>(owner: string, path: string, schema: T, body: object, method: 'post' | 'patch' = 'post') =>
  request(path, schema, undefined, { scopeId: owner }, method, body);
export function useRefresh(access: Access) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['marketing', access.me.userId] });
}
// The API answers "field: REASON" for an invalid field.
export function failureOf(error: unknown) {
  const response = isAxiosError(error) ? error.response : undefined;
  const code: unknown = response?.data?.error?.code;
  const message: unknown = response?.data?.error?.message;
  const [, field, reason] = (response?.status === 400 && typeof message === 'string' && /^(\w+): ([A-Z_]+)$/.exec(message)) || [];
  return { kind: code === 'DUPLICATE' ? 'duplicateError' : response?.status === 409 ? 'conflictError' :
    response?.status === 400 ? 'invalidError' : 'requestError', field, reason };
}
