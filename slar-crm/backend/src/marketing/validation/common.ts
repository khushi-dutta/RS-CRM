import { z } from 'zod';
import { MarketingChannel } from '@prisma/client';
import { failure } from '../utils/errors';

export const uuid = z.guid();
export const scopeKey = z.union([z.literal('company'), z.string().refine(v =>
  v.startsWith('dealer:') && uuid.safeParse(v.slice(7)).success)]);
export const email = z.string().trim().toLowerCase().max(254).email();
export const channel = z.nativeEnum(MarketingChannel);
export const text = (max: number) => z.string().trim().min(1).max(max).regex(/^[^\p{Cc}]+$/u);
export const search = text(80);
export const currency = z.string().regex(/^[A-Z]{3}$/);
export const decimal = z.string().regex(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/);
export const date = z.string().date();
const offsetDateTime = z.iso.datetime({ offset: true });
export const timestamp = z.string().refine(value =>
  offsetDateTime.safeParse(value.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')).success &&
  Number.isFinite(Date.parse(value)));
export function boundedArray<T extends z.ZodType>(item: T, max: number, min = 0) {
  // Check the container before validating individual elements.
  return z.custom<z.input<T>[]>(value => Array.isArray(value) && value.length >= min && value.length <= max)
    .pipe(z.array(item));
}
export const timezone = z.string().max(64).refine(v => {
  if (v !== 'UTC' && !v.includes('/')) return false;
  try { new Intl.DateTimeFormat('en', { timeZone: v }); return true; } catch { return false; }
});
export const empty = z.object({}).strict();
const positive = (max: number) => z.string().regex(/^[1-9]\d{0,4}$/).transform(Number).pipe(z.number().max(max));
export const eventActions = ['EVENT_CREATED', 'EVENT_UPDATED', 'EVENT_ARCHIVED', 'EVENT_RESTORED',
  'EVENT_VERIFICATION_CHANGED', 'EVENT_RECURRENCE_CHANGED'] as const;
export const discountActions = ['DISCOUNT_CREATED','DISCOUNT_EDITED','DISCOUNT_SUBMITTED','DISCOUNT_APPROVED',
  'DISCOUNT_REJECTED','DISCOUNT_ARCHIVED','DISCOUNT_EVENT_CHANGED','DISCOUNT_REVISION_CHANGED'] as const;
export const approvalActions = ['APPROVAL_SUBMITTED','APPROVAL_APPROVED','APPROVAL_REJECTED'] as const;
export const audienceActions = ['AUDIENCE_CREATED','AUDIENCE_UPDATED'] as const;
export const consentActions = ['CONSENT_RECORDED','CONSENT_WITHDRAWN','SUPPRESSION_CHANGED'] as const;
export const templateActions = ['TEMPLATE_CREATED','TEMPLATE_REVISED','TEMPLATE_DUPLICATED','TEMPLATE_ARCHIVED'] as const;
export const campaignActions = ['EMAIL_CAMPAIGN_CREATED','EMAIL_CAMPAIGN_EDITED','EMAIL_CAMPAIGN_CANCELLED','EMAIL_RECIPIENTS_PREPARED',
  'EMAIL_TEST_PREPARED','EMAIL_DRY_RUN_EXECUTED'] as const;
export const deliveryActions = ['EMAIL_DELIVERY_FAILED','EMAIL_EVENT_PROCESSED'] as const;
export const socialAccountActions = ['SOCIAL_CONNECTION_STARTED','SOCIAL_ACCOUNT_CONNECTED','SOCIAL_MOCK_ACCOUNT_CONNECTED','SOCIAL_ACCOUNT_DISCONNECTED',
  'SOCIAL_ACCOUNT_REVOKED'] as const;
export const mediaActions = ['SOCIAL_MEDIA_ADDED'] as const;
export const postActions = ['SOCIAL_POST_CREATED','SOCIAL_POST_EDITED','SOCIAL_POST_SUBMITTED','SOCIAL_POST_CANCELLED'] as const;
export const publicationActions = ['SOCIAL_DRY_RUN_STARTED','SOCIAL_DRY_RUN_PASSED','SOCIAL_DRY_RUN_FAILED','SOCIAL_PUBLISH_STARTED','SOCIAL_PUBLISHED',
  'SOCIAL_PUBLISH_FAILED','SOCIAL_PUBLISH_UNCERTAIN'] as const;
export const scheduleActions = ['SCHEDULE_CREATED','SCHEDULE_RESCHEDULED','SCHEDULE_PAUSED','SCHEDULE_RESUMED','SCHEDULE_CANCELLED','SCHEDULE_STARTED',
  'SCHEDULE_COMPLETED','SCHEDULE_FAILED','SCHEDULE_UNCERTAIN','SCHEDULE_RECONCILED'] as const;
export const reminderActions = ['SCHEDULE_REMINDER_CREATED','SCHEDULE_REMINDER_SENT','SCHEDULE_REMINDER_SKIPPED','SCHEDULE_REMINDER_CANCELLED'] as const;
export const controlActions = ['SCHEDULE_AUTOMATION_STOPPED','SCHEDULE_AUTOMATION_RESUMED'] as const;
export const auditAction = z.enum(['SCOPE_PROVISIONED', ...eventActions, ...discountActions, ...approvalActions,
  ...audienceActions, ...consentActions, ...templateActions, ...campaignActions, ...deliveryActions,
  ...socialAccountActions, ...mediaActions, ...postActions, ...publicationActions, ...scheduleActions, ...reminderActions, ...controlActions]);
export const pageNumber = z.union([z.string(), z.number()]).default('1').pipe(z.coerce.number<string | number>().int().min(1).max(10000));
export const auditQuery = z.object({
  scopeId: scopeKey, page: positive(10000).prefault('1'), limit: positive(100).prefault('20'),
  action: auditAction.optional(), includeEvents: z.literal('true').optional(), includeDiscounts: z.literal('true').optional(),
  includeLibrary: z.literal('true').optional(), includeEmail: z.literal('true').optional(),
  includeSocial: z.literal('true').optional(), includeSchedules: z.literal('true').optional(),
  from: timestamp.optional(), to: timestamp.optional(),
}).strict().refine(q => !q.from || !q.to || Date.parse(q.from) <= Date.parse(q.to));

export function validate<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw failure('INVALID_REQUEST');
  return result.data;
}

// Names the first invalid field and a reason code. Submitted values are never echoed.
export function validateFields<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const field = issue.path.find((key): key is string => typeof key === 'string' && !['audience','template'].includes(key));
  throw failure('INVALID_REQUEST', field === undefined ? undefined :
    field + ': ' + (/^[A-Z_]+$/.test(issue.message) ? issue.message : 'INVALID'));
}
