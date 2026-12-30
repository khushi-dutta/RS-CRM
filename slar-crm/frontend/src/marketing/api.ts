import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '../lib/api';
import { useAuthStore, type AuthUser } from '../store/authStore';

const uuid = z.guid();
const scope = z.object({ id: z.string() }).strict();
const channels = z.object({ email: z.boolean(), social: z.boolean(), ai: z.boolean() }).strict();
const flags = z.object({
  enabled: z.boolean(), authorized: z.boolean(), dryRun: z.boolean(), requested: channels,
  available: z.object({ email: z.literal(false), social: z.literal(false), ai: z.literal(false) }).strict(),
  operations: z.array(z.enum(['me', 'scopes', 'provisionScope', 'auditLogs'])),
}).strict();
const profile = z.object({
  userId: uuid, scopeId: z.string(),
  permissions: z.array(z.enum(['MARKETING_VIEW', 'MARKETING_MANAGE', 'MARKETING_VIEW_AUDIT'])),
}).strict();
export const actions = ['SCOPE_PROVISIONED', 'EVENT_CREATED', 'EVENT_UPDATED', 'EVENT_ARCHIVED', 'EVENT_RESTORED',
  'EVENT_VERIFICATION_CHANGED', 'EVENT_RECURRENCE_CHANGED','DISCOUNT_CREATED','DISCOUNT_EDITED','DISCOUNT_SUBMITTED',
  'DISCOUNT_APPROVED','DISCOUNT_REJECTED','DISCOUNT_ARCHIVED','DISCOUNT_EVENT_CHANGED','DISCOUNT_REVISION_CHANGED',
  'APPROVAL_SUBMITTED','APPROVAL_APPROVED','APPROVAL_REJECTED',
  'AUDIENCE_CREATED','AUDIENCE_UPDATED','CONSENT_RECORDED','CONSENT_WITHDRAWN','SUPPRESSION_CHANGED',
  'TEMPLATE_CREATED','TEMPLATE_REVISED','TEMPLATE_DUPLICATED','TEMPLATE_ARCHIVED',
  'EMAIL_CAMPAIGN_CREATED','EMAIL_CAMPAIGN_EDITED','EMAIL_CAMPAIGN_CANCELLED','EMAIL_RECIPIENTS_PREPARED','EMAIL_TEST_PREPARED',
  'EMAIL_DRY_RUN_EXECUTED','EMAIL_DELIVERY_FAILED','EMAIL_EVENT_PROCESSED',
  'SOCIAL_CONNECTION_STARTED','SOCIAL_ACCOUNT_CONNECTED','SOCIAL_MOCK_ACCOUNT_CONNECTED','SOCIAL_ACCOUNT_DISCONNECTED','SOCIAL_ACCOUNT_REVOKED','SOCIAL_MEDIA_ADDED',
  'SOCIAL_POST_CREATED','SOCIAL_POST_EDITED','SOCIAL_POST_SUBMITTED','SOCIAL_POST_CANCELLED','SOCIAL_DRY_RUN_STARTED','SOCIAL_DRY_RUN_PASSED','SOCIAL_DRY_RUN_FAILED',
  'SOCIAL_PUBLISH_STARTED','SOCIAL_PUBLISHED','SOCIAL_PUBLISH_FAILED','SOCIAL_PUBLISH_UNCERTAIN',
  'SCHEDULE_CREATED','SCHEDULE_RESCHEDULED','SCHEDULE_PAUSED','SCHEDULE_RESUMED','SCHEDULE_CANCELLED','SCHEDULE_STARTED','SCHEDULE_COMPLETED','SCHEDULE_FAILED','SCHEDULE_UNCERTAIN','SCHEDULE_RECONCILED',
  'SCHEDULE_REMINDER_CREATED','SCHEDULE_REMINDER_SENT','SCHEDULE_REMINDER_SKIPPED','SCHEDULE_REMINDER_CANCELLED','SCHEDULE_AUTOMATION_STOPPED','SCHEDULE_AUTOMATION_RESUMED'] as const;
const audit = z.object({
  id: uuid, actorId: uuid.nullable(), action: z.enum(actions),
  entityType: z.enum(['MarketingScope','MarketingEvent','MarketingPromotion','MarketingApproval',
    'MarketingAudience','MarketingConsent','MarketingTemplate','MarketingCampaign','MarketingDelivery',
    'MarketingSocialAccount','MarketingMedia','MarketingSchedule','MarketingReminder','MarketingAutomationControl']), entityId: z.string(), createdAt: z.string().datetime(),
  changes: z.object({ ownership: z.enum(['COMPANY', 'DEALER']).optional() }).strict(),
}).strict();
export type Audit = z.infer<typeof audit>;
export type Filters = { page: number; limit: number; from?: string; to?: string; action?: typeof actions[number] };

export async function request<T extends z.ZodTypeAny>(path: string, schema: T, signal?: AbortSignal,
  params?: object, method: 'get' | 'post' | 'patch' = 'get', body?: object): Promise<z.output<T>> {
  const response = await api.request({ url: '/marketing/' + path, method, params, signal,
    timeout: 10000, data: method === 'get' ? undefined : body ?? {} });
  const envelope = z.object({ success: z.literal(true), data: z.unknown() }).strict().parse(response.data);
  return schema.parse(envelope.data);
}

async function resolve(user: AuthUser, signal: AbortSignal) {
  const caps = await request('capabilities', flags, signal);
  if (!caps.enabled) return { state: 'disabled' } as const;
  if (!caps.authorized || !caps.operations.includes('me') || !caps.operations.includes('scopes'))
    return { state: 'denied' } as const;
  const me = await request('me', profile, signal);
  const company = user.role === 'ADMIN' && user.dealerId === null;
  const dealer = user.role === 'DEALER_ADMIN' && uuid.safeParse(user.dealerId).success;
  const expected = company ? 'company' : 'dealer:' + user.dealerId;
  if ((!company && !dealer) || me.userId !== user.id || me.scopeId !== expected ||
      !me.permissions.includes('MARKETING_VIEW')) return { state: 'denied' } as const;
  const scopes = await request('scopes', z.array(scope), signal);
  // Phase 3 grants exactly one owner per identity. Never accept extra owners
  // without a corresponding server-side grant.
  if (scopes.some(s => s.id !== expected) || new Set(scopes.map(s => s.id)).size !== scopes.length)
    throw new Error('Invalid scope');
  return {
    state: 'ready' as const, caps, me, scopes, company,
    base: company ? '/admin/marketing' : '/dealer/marketing',
    canAudit: caps.operations.includes('auditLogs') && me.permissions.includes('MARKETING_VIEW_AUDIT'),
    canCreate: caps.operations.includes('provisionScope') && me.permissions.includes('MARKETING_MANAGE'),
  };
}

export type Access = Extract<Awaited<ReturnType<typeof resolve>>, { state: 'ready' }>;
export function useAccess() {
  const user = useAuthStore(s => s.user);
  const key = ['marketing', user?.id, user?.role, user?.dealerId] as const;
  const eligible = user?.role === 'ADMIN' || user?.role === 'DEALER_ADMIN';
  const query = useQuery({
    queryKey: [...key, 'access'], enabled: eligible, retry: false, gcTime: 0,
    queryFn: ({ signal }) => resolve(user!, signal),
    refetchInterval: 60000, refetchOnWindowFocus: true,
  });
  return { query, eligible, access: eligible && query.isSuccess && query.data.state === 'ready' ? query.data : null };
}

export async function provision(expected: string) {
  const result = await request('scopes', scope, undefined, undefined, 'post');
  if (result.id !== expected) throw new Error('Unexpected owner');
}

export async function historyPage(scopeId: string, filters: Filters, signal: AbortSignal) {
  const result = await request('audit-logs', z.object({
    page: z.literal(filters.page), limit: z.literal(filters.limit), items: z.array(audit).max(filters.limit),
  }).strict(), signal, { scopeId, includeEvents: true, includeDiscounts: true, includeLibrary: true, includeEmail: true, includeSocial: true, includeSchedules: true, ...filters });
  if (result.items.some(row => ['MarketingScope','MarketingAutomationControl'].includes(row.entityType) ? row.entityId !== scopeId : !uuid.safeParse(row.entityId).success)) throw new Error('Unexpected owner');
  return result.items;
}
