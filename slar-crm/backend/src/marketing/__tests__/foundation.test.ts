import { randomUUID } from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';

// jest.setup.js validates TEST_DATABASE_URL and assigns DATABASE_URL before imports.
const database = process.env.TEST_DATABASE_URL ? describe : describe.skip;
const client = new PrismaClient();
const rollback = new Error('rollback synthetic fixture');

async function fixture(tx: Prisma.TransactionClient) {
  const id = randomUUID();
  const email = id + '@example.invalid';
  const user = await tx.user.create({ data: { name: 'Test', email, password: 'disabled', role: 'ADMIN' } });
  const dealer = await tx.dealer.create({ data: {
    companyName: id, contactName: 'Test', email, phone: '0000000000', address: 'Test',
  } });
  const scopeId = 'dealer:' + dealer.id;
  await tx.marketingScope.create({ data: { id: scopeId, dealerId: dealer.id } });
  await tx.marketingScope.upsert({ where: { id: 'company' }, create: { id: 'company' }, update: {} });
  const owner = { scopeId, createdBy: user.id };
  const startsAt = new Date('2027-01-01T00:00:00Z');
  const expiresAt = new Date('2027-02-01T00:00:00Z');
  const offer = { ...owner, name: id, startsAt, expiresAt, discountType: 'PERCENTAGE' as const, discountValue: '10.25' };
  const campaign = await tx.marketingCampaign.create({ data: { ...owner, name: id } });
  const campaignId = campaign.id;
  const content = await tx.marketingContent.create({ data: { ...owner, campaignId, channel: 'EMAIL', subject: id } });
  const consent = { scopeId, email, source: 'test' };
  const target = { scopeId, campaignId, email };
  const recipient = await tx.marketingRecipient.create({ data: target });
  const delivery = { scopeId, campaignId, channel: 'EMAIL' as const, contentId: content.id,
    recipientId: recipient.id, executionKey: id };
  const approval = { scopeId, submittedBy: user.id, revision: 1, contentId: content.id };
  const account = { scopeId, connectedBy: user.id, platform: 'FACEBOOK' as const, providerAccountId: id, displayName: id };
  return { tx, owner, campaign, content, offer, target, recipient, consent, delivery, approval, account };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
function check(name: string, assertion: (data: Fixture) => Promise<void>) {
  test(name, async () => {
    await expect(client.$transaction(async tx => {
      await assertion(await fixture(tx));
      // Never commit a fixture, even when testing successful writes.
      throw rollback;
    }, { timeout: 15000 })).rejects.toBe(rollback);
  }, 20000);
}

database('Marketing PostgreSQL foundation', () => {
  afterAll(() => client.$disconnect());

  check('year-specific event and exact decimal promotion', async ({ tx, offer }) => {
    const event = await tx.marketingEvent.create({ data: {
      scopeId: offer.scopeId, createdBy: offer.createdBy, name: offer.name, category: 'FESTIVAL',
      eventDate: offer.startsAt, year: 2027, status: 'VERIFIED', dateSource: 'test',
    } });
    expect(event.fixedAnnual).toBe(false);
    const row = await tx.marketingPromotion.create({ data: { ...offer, eventId: event.id } });
    expect(row.discountValue.toFixed(2)).toBe('10.25');
  });

  for (const discountValue of ['-1', '100.01']) {
    check('invalid discount ' + discountValue, async ({ tx, offer }) => {
      await expect(tx.marketingPromotion.create({ data: { ...offer, discountValue } }))
        .rejects.toThrow(/MarketingPromotion_valid/);
    });
  }

  check('invalid validity range', async ({ tx, offer }) => {
    await expect(tx.marketingPromotion.create({ data: { ...offer, expiresAt: offer.startsAt } }))
      .rejects.toThrow(/MarketingPromotion_valid/);
  });

  check('code uniqueness is scoped', async ({ tx, offer }) => {
    const data = { ...offer, code: 'TEST' + randomUUID().toUpperCase() };
    await tx.marketingPromotion.create({ data });
    await tx.marketingPromotion.create({ data: { ...data, scopeId: 'company' } });
    await expect(tx.marketingPromotion.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  });

  check('default draft with separate channel versions', async ({ tx, campaign, content, owner }) => {
    expect(campaign.status).toBe('DRAFT');
    expect(campaign.timezone).toBe('Asia/Kolkata');
    expect(content.campaignId).toBe(campaign.id);
    const data = { ...owner, campaignId: campaign.id, channel: 'EMAIL' as const };
    await tx.marketingContent.create({ data: { ...data, revision: 2 } });
    await tx.marketingContent.create({ data: { ...data, channel: 'INSTAGRAM' } });
    await expect(tx.marketingContent.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  });

  check('invalid timezone rejected', async ({ tx, owner }) => {
    await expect(tx.marketingCampaign.create({ data: { ...owner, name: 'Test', timezone: 'Bad/Zone' } }))
      .rejects.toThrow(/Invalid business timezone/);
  });

  check('cross-scope campaign reference rejected', async ({ tx, owner, campaign }) => {
    await expect(tx.marketingContent.create({ data: {
      ...owner, scopeId: 'company', campaignId: campaign.id, channel: 'FACEBOOK',
    } })).rejects.toMatchObject({ code: 'P2003' });
  });

  check('source must belong to recipient scope', async ({ tx, recipient }) => {
    const raw = await tx.rawLead.create({ data: { name: 'Test', phone: randomUUID(), source: 'MANUAL' } });
    await expect(tx.marketingRecipient.update({ where: { id: recipient.id }, data: { rawLeadId: raw.id } }))
      .rejects.toThrow(/Recipient source outside scope/);
  });

  check('deduplicate normalized addresses', async ({ tx, target, recipient }) => {
    expect(recipient.eligibility).toBe('PENDING');
    await expect(tx.marketingRecipient.create({ data: target })).rejects.toMatchObject({ code: 'P2002' });
  });

  check('mixed case cannot bypass uniqueness', async ({ tx, target }) => {
    await expect(tx.marketingRecipient.create({ data: { ...target, email: target.email.toUpperCase() } }))
      .rejects.toThrow(/MarketingRecipient_valid/);
  });

  check('no implicit grant, company uniqueness and dealer separation', async ({ tx, consent }) => {
    const data = { ...consent, scopeId: 'company' };
    expect((await tx.marketingConsent.create({ data })).status).toBe('UNKNOWN');
    await tx.marketingConsent.create({ data: consent });
    await expect(tx.marketingConsent.create({ data })).rejects.toMatchObject({ code: 'P2002' });
  });

  check('social provider uniqueness', async ({ tx, account }) => {
    await tx.marketingSocialAccount.create({ data: account });
    await expect(tx.marketingSocialAccount.create({ data: account })).rejects.toMatchObject({ code: 'P2002' });
  });

  check('distinct modes and execution key protection', async ({ tx, delivery, target }) => {
    expect((await tx.marketingDelivery.create({ data: delivery })).mode).toBe('DRY_RUN');
    await tx.marketingDelivery.create({ data: { ...delivery, mode: 'LIVE' } });
    const other = await tx.marketingRecipient.create({ data: { ...target, email: 'other@example.invalid' } });
    await expect(tx.marketingDelivery.create({ data: { ...delivery, recipientId: other.id } }))
      .rejects.toMatchObject({ code: 'P2002' });
  });

  check('dry run cannot claim delivery', async ({ tx, delivery }) => {
    await expect(tx.marketingDelivery.create({ data: { ...delivery, status: 'DELIVERED' } }))
      .rejects.toThrow(/MarketingDelivery_valid/);
  });

  check('approval must reference the actual revision', async ({ tx, approval }) => {
    await expect(tx.marketingApproval.create({ data: { ...approval, revision: 2 } }))
      .rejects.toMatchObject({ code: 'P2003' });
  });

  check('submission freezes the payload', async ({ tx, approval }) => {
    expect((await tx.marketingApproval.create({ data: approval })).status).toBe('PENDING');
    await expect(tx.marketingContent.update({ where: { id: approval.contentId }, data: { subject: 'changed' } }))
      .rejects.toThrow(/Submitted marketing revision/);
  });

  check('audit survives cancellation and campaign deletion is restricted', async ({ tx, campaign }) => {
    const where = { id: campaign.id };
    const log = await tx.marketingAuditLog.create({ data: {
      scopeId: campaign.scopeId, entityType: 'Campaign', entityId: campaign.id, action: 'CREATED',
    } });
    await tx.marketingCampaign.update({ where, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    expect(await tx.marketingAuditLog.findUnique({ where: { id: log.id } })).toEqual(log);
    await expect(tx.marketingCampaign.delete({ where })).rejects.toMatchObject({ code: 'P2003' });
  });

  check('legacy campaign keeps original defaults and associations', async ({ tx, owner, campaign }) => {
    const data = { name: campaign.name, type: 'EMAIL' as const, createdBy: owner.createdBy };
    const template = await tx.campaignTemplate.create({ data: { ...data, body: 'Test', variables: [] } });
    const old = await tx.campaign.create({ data: { ...data, templateId: template.id } });
    await tx.marketingCampaign.update({ where: { id: campaign.id }, data: { name: 'New name' } });
    expect(old.status).toBe('DRAFT');
    expect(await tx.campaign.findUnique({ where: { id: old.id } })).toEqual(old);
  });
});
