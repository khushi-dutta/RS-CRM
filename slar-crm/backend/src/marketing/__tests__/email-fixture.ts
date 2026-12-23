import { randomUUID } from 'crypto';
import request from 'supertest';
import { UserRole, JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { generateAccessToken } from '../../utils/jwt';
import { authorized, Context } from '../services/access';
import { decide as decideApproval, approvalDetail } from '../services/approvals';
import { createEmail, getEmail, prepareRecipients, submitEmail } from '../services/emails';

// Synthetic owners, people and settings shared by the email test files. Not a test file itself.
export function emailFixture() {
  const [dealerId, foreignId] = [randomUUID(), randomUUID()];
  const [scopeId, foreignScope] = ['dealer:' + dealerId, 'dealer:' + foreignId];
  const actor = (dealer: string, role = UserRole.DEALER_ADMIN): JwtPayload => ({ id: randomUUID(), role, dealerId: dealer, name: 'Test', zoneId: null });
  const [admin, reviewer, foreign, foreignReviewer, staff] = [actor(dealerId), actor(dealerId), actor(foreignId), actor(foreignId), actor(dealerId, UserRole.DEALER_STAFF)];
  const users = [admin, reviewer, foreign, foreignReviewer, staff];
  const saved = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.startsWith('MARKETING_')));
  const clear = () => { for (const key of Object.keys(process.env)) if (key.startsWith('MARKETING_')) delete process.env[key]; };
  const account = 'acct-' + dealerId.slice(0, 8);
  const base = { MARKETING_ENABLED: 'true', MARKETING_EMAIL_ENABLED: 'true', MARKETING_DRY_RUN: 'true', MARKETING_DEALER_IDS: [dealerId, foreignId].join(','),
    MARKETING_UNSUBSCRIBE_SECRET: randomUUID() + randomUUID() };
  const settings = (extra: Record<string, string> = {}) => { clear(); Object.assign(process.env, base, extra); };
  // Complete live settings with an unusable key. Tests always pass a mock provider or a mock transport.
  const live = (webhookKeys = account + ':unused', name = account) => settings({ MARKETING_DRY_RUN: 'false', MARKETING_SENDGRID_API_KEY: 'SG.synthetic', MARKETING_SENDGRID_ACCOUNT_ID: name,
    MARKETING_SENDER_EMAIL: 'sender@example.invalid', MARKETING_SENDER_NAME: 'Synthetic Solar', MARKETING_REPLY_TO: 'reply@example.invalid',
    MARKETING_PUBLIC_API_URL: 'https://api.example.invalid', MARKETING_PUBLIC_APP_URL: 'https://app.example.invalid', MARKETING_SENDGRID_WEBHOOK_KEYS: webhookKeys });
  const api = (method: 'get'|'post'|'patch', path: string, user = admin) => request(app)[method]('/api/marketing/' + path)
    .set('Authorization', 'Bearer ' + generateAccessToken(user)).query({ scopeId: 'dealer:' + user.dealerId });
  // No role has MARKETING_PUBLISH. Only a test can add it, to reach the live state handling with a mock provider.
  const publisher = (user = admin) => <T>(work: (ctx: Context) => Promise<T>) => authorized(user, 'MARKETING_MANAGE',
    ctx => work({ ...ctx, permissions: [...ctx.permissions, 'MARKETING_PUBLISH'] }));
  const mail = (name: string) => name + '-' + dealerId.slice(0, 8) + '@example.invalid';
  const lead = (city: string, email: string | null, name = 'Asha Rao', dealer: string = dealerId) => prisma.rawLead.create({ data: { name, phone: '0000000000', email, city,
    source: 'MANUAL', status: 'NEW', dealerId: dealer } });
  const consent = (email: string, status: 'GRANTED'|'WITHDRAWN'|'UNSUBSCRIBED'|'SUPPRESSED' = 'GRANTED', scope = scopeId) => prisma.marketingConsent.create({ data: { scopeId: scope,
    email, status, source: 'TEST', grantedAt: new Date(Date.now() - 86400000), withdrawnAt: ['WITHDRAWN','UNSUBSCRIBED'].includes(status) ? new Date(Date.now() - 80000000) : null } });
  const audience = (city: string, user = admin) => prisma.marketingAudience.create({ data: { scopeId: 'dealer:' + user.dealerId, name: city, sources: ['RAW_LEAD'],
    locations: [city], createdBy: user.id } });
  const v = (row: { revision: number; updatedAt: string | Date }) => ({ revision: row.revision, updatedAt: new Date(row.updatedAt).toISOString() });
  const content = { language: 'en', subject: 'Hello {{customerName}}', body: '<p>Dear {{customerName}}, from {{companyName}}</p>' };
  // Setup steps call the services, which keeps the requests under test below the real rate limit.
  const as = <T>(user: JwtPayload, work: (ctx: Context) => Promise<T>) => authorized(user, 'MARKETING_MANAGE', work);
  const draft = (fields: object, user = admin) => as(user, ctx => createEmail(ctx, { name: 'Campaign ' + randomUUID().slice(0, 8), content, ...fields }));
  const current = (id: string, user = admin) => as(user, ctx => getEmail(ctx, id));
  const prepare = (row: { id: string; revision: number; updatedAt: Date }, user = admin) => as(user, ctx => prepareRecipients(ctx, row.id, v(row)));
  const submit = (row: { id: string; revision: number; updatedAt: Date }, user = admin) => as(user, ctx => submitEmail(ctx, row.id, v(row)));
  const decide = async (approvalId: string, action: string, user = reviewer) => {
    await as(user, async ctx => decideApproval(ctx, approvalId, { revision: (await approvalDetail(ctx, approvalId)).revision, action, ...(action === 'reject' ? { comments: 'No' } : {}) }));
  };
  // A draft with prepared recipients, submitted and approved by a second administrator.
  const approved = async (fields: object, user = admin, by = reviewer) => {
    const row = await draft(fields, user);
    await prepare(row, user);
    const sent = await submit(row, user);
    await decide(sent.approvals.campaign!.id, 'approve', by);
    await decide(sent.approvals.content!.id, 'approve', by);
    return current(row.id, user);
  };
  // One city with one consenting person for each name.
  const group = async (city: string, names: string[], user = admin) => {
    for (const name of names) { await lead(city, mail(name), 'Asha Rao', user.dealerId!); await consent(mail(name), 'GRANTED', 'dealer:' + user.dealerId); }
    return (await audience(city, user)).id;
  };
  const start = async () => {
    settings();
    await prisma.dealer.createMany({ data: [dealerId, foreignId].map(id => ({ id, companyName: 'Dealer ' + id.slice(0, 8), contactName: 'Test', email: id + '@example.invalid', address: 'Test', phone: '0000000000' })) });
    await prisma.user.createMany({ data: users.map(({ id, dealerId: d, role }) => ({ id, dealerId: d, role, name: 'Test', email: id + '@example.invalid', password: 'no-login' })) });
    await prisma.marketingScope.createMany({ data: [{ id: scopeId, dealerId }, { id: foreignScope, dealerId: foreignId }] });
  };
  const stop = async () => {
    const where = { scopeId: { in: [scopeId, foreignScope] } };
    const events = await prisma.marketingProviderEvent.findMany({ where, select: { id: true } });
    await prisma.marketingProviderSuppression.deleteMany({ where: { sourceEventId: { in: events.map(e => e.id) } } });
    await prisma.marketingProviderEvent.deleteMany({ where });
    await prisma.marketingDelivery.deleteMany({ where });
    await prisma.marketingRecipient.deleteMany({ where });
    await prisma.marketingApproval.deleteMany({ where });
    await prisma.marketingContent.deleteMany({ where });
    await prisma.marketingCampaign.deleteMany({ where });
    await prisma.marketingAudience.deleteMany({ where });
    await prisma.marketingPromotion.deleteMany({ where });
    await prisma.marketingEvent.deleteMany({ where });
    await prisma.marketingTemplate.deleteMany({ where });
    await prisma.marketingConsent.deleteMany({ where });
    await prisma.marketingAuditLog.deleteMany({ where });
    await prisma.marketingScope.deleteMany({ where: { id: { in: [scopeId, foreignScope] } } });
    await prisma.rawLead.deleteMany({ where: { dealerId: { in: [dealerId, foreignId] } } });
    await prisma.user.deleteMany({ where: { id: { in: users.map(u => u.id) } } });
    await prisma.dealer.deleteMany({ where: { id: { in: [dealerId, foreignId] } } });
    clear(); Object.assign(process.env, saved);
    await prisma.$disconnect();
  };
  return { dealerId, foreignId, scopeId, foreignScope, admin, reviewer, foreign, foreignReviewer, staff, account, settings, live, api, publisher, mail, lead, consent, audience, submit,
    v, content, draft, current, prepare, decide, approved, group, start, stop };
}
