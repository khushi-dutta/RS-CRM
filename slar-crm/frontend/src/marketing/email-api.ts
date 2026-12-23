import { isAxiosError } from 'axios';
import { z } from 'zod';
import { outcomes, audiencePreview, variables } from './library-api';

const uid = z.string().uuid();
const at = z.string().datetime();
const count = z.number().int().nonnegative();
const text = z.string().nullable();
const link = z.object({ id: uid, name: z.string() });
export const stages = ['DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','CANCELLED'] as const;
const decision = z.object({ id: uid, status: z.string(), comments: text, submittedAt: at, reviewedAt: at.nullable() }).nullable();
export const written = z.object({ language: z.enum(['en','hi']), subject: z.string(), body: z.string(), textBody: text });
export type Written = z.infer<typeof written>;
export const mail = z.object({ id: uid, scopeId: z.string(), name: z.string(), description: text, stage: z.enum(stages), revision: z.number().int(),
  updatedAt: at, createdAt: at, createdBy: uid, cancellationReason: text, audience: link.nullable(),
  event: link.extend({ status: z.string() }).nullable(), eventOccurrenceOn: text, promotion: link.extend({ code: text }).nullable(),
  content: written.extend({ id: uid, revision: z.number().int() }), approvals: z.object({ campaign: decision, content: decision }),
  recipients: count, dryRunRecipients: count });
export type Mail = z.infer<typeof mail>;
// Simulated and real figures are separate objects and are never added together.
export const deliveries = z.object({ dryRun: z.object({ passed: count, failed: count, excluded: count, waiting: count }),
  live: z.object({ waiting: count, accepted: count, delivered: count, failed: count, uncertain: count, cancelled: count }) });
export type Deliveries = z.infer<typeof deliveries>;
export const mailDetail = mail.extend({ eligibleNow: count, excludedNow: count, deliveries });
export type MailDetail = z.infer<typeof mailDetail>;
export const prepared = z.object({ recipients: count, counts: audiencePreview.shape.counts });
export const dryRun = z.object({ simulated: z.literal(true), provider: z.literal('MOCK'), processed: count, deliveries });
export const testResult = z.object({ simulated: z.literal(true), provider: z.literal('MOCK'), passed: z.boolean(), to: z.string(), subject: z.string(),
  missing: z.array(z.string()), senderConfigured: z.boolean() });
export const mailPreview = z.object({ subject: z.string(), html: z.string(), text: z.string(), missing: z.array(z.string()),
  warnings: z.array(z.enum(['EVENT_UNVERIFIED','OFFER_NOT_ACTIVE'])), sample: z.boolean(), to: text });
const attempt = z.object({ state: z.string(), code: text, at }).nullable();
export const recipient = z.object({ id: uid, email: z.string(), displayName: text, outcome: z.enum(outcomes), dryRun: attempt, live: attempt });
export const mailMetrics = z.object({ campaigns: count, recipients: count, eligible: count, excluded: count, suppressed: count, unsubscribed: count, deliveries });
export const mailStatus = z.object({ emailRequested: z.boolean(), dryRun: z.boolean(), liveAvailable: z.literal(false),
  configured: z.object({ providerKey: z.boolean(), providerAccount: z.boolean(), senderAddress: z.boolean(), senderName: z.boolean(), replyTo: z.boolean(),
    unsubscribe: z.boolean(), webhook: z.boolean() }),
  senderVerification: z.literal('NOT_CHECKED'), queue: z.literal('UNAVAILABLE'), scheduling: z.literal('UNAVAILABLE') });

export const mailVariables = variables;
export const errorCode = (error: unknown): string => {
  const code: unknown = isAxiosError(error) ? error.response?.data?.error?.code : undefined;
  return typeof code === 'string' ? code : '';
};
