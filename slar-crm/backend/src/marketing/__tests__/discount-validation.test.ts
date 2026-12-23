import request from 'supertest';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { UserRole, JwtPayload } from '@slar-crm/shared';
import { prisma } from '../../lib/clients';
import { app } from '../../index';
import { generateAccessToken } from '../../utils/jwt';
import { calculate, customerFields, offerFields, validateOffer } from '../services/discount-calculator';

const base = { name: 'Validation offer', discountType: 'FIXED', discountValue: '10000',
  startsAt: new Date(Date.now() - 86400000).toISOString(), expiresAt: new Date(Date.now() + 86400000).toISOString() };
const malformed: [string, object][] = [
  ...['', ' ', '10,000', '1,00,000', 'abc', '5%', '₹500', '1e3', '0x10', '-5', '+5', '05', '5.', '.5', '1.234', 'NaN', 'Infinity', '0', 5, null]
    .map((value): [string, object] => ['discountValue', { discountValue: value }]),
  ['discountValue', { discountType: 'PERCENTAGE', discountValue: '100.01' }],
  ['discountValue', { discountType: 'PERCENTAGE', discountValue: '' }],
  ...['', '10,000', 'abc', '-1', '0'].map((value): [string, object] => ['maxDiscount', { maxDiscount: value }]),
  ['minOrder', { minOrder: 'abc' }],
  ['minCapacityKw', { minCapacityKw: 'abc', maxCapacityKw: '5' }],
  ['maxCapacityKw', { minCapacityKw: '5', maxCapacityKw: 'abc' }],
  ['minCapacityKw', { minCapacityKw: '6', maxCapacityKw: '5' }],
  ['expiresAt', { expiresAt: base.startsAt }],
];

test.each(malformed)('names %s for %j', (field, change) => {
  let error: unknown;
  try { validateOffer(offerFields, { ...base, ...change }); } catch (e) { error = e; }
  expect(error).toMatchObject({ statusCode: 400, code: 'INVALID_REQUEST' });
  expect((error as Error).message.startsWith(field + ': ')).toBe(true);
});
test('a missing discount value is required, not zero', () => {
  const { discountValue: _omitted, ...offer } = base;
  expect(() => validateOffer(offerFields, offer)).toThrow(/^discountValue: /);
});
test('unknown fields keep the general message', () => {
  expect(() => validateOffer(offerFields, { ...base, actorId: 'x' })).toThrow('Invalid marketing request');
});
test('unexpected errors are not reported as invalid input', () => {
  const broken = z.string().refine(() => { throw new Error('unexpected'); });
  expect(() => validateOffer(broken, 'x')).toThrow('unexpected');
});
test.each([
  [{}, '290000.00'],
  [{ maxDiscount: null }, '290000.00'],
  [{ discountType: 'PERCENTAGE', discountValue: '5' }, '285000.00'],
  [{ discountType: 'PERCENTAGE', discountValue: '5', maxDiscount: '10000' }, '290000.00'],
  [{ discountType: 'PERCENTAGE', discountValue: '100' }, '0.00'],
  [{ minCapacityKw: '5', maxCapacityKw: '5' }, '290000.00'],
] as const)('valid offer %j is still priced', (change, final) => {
  const offer = validateOffer(offerFields, { ...base, ...change });
  expect(calculate(offer, customerFields.parse({ price: '300000' }), new Date(), false).final).toBe(final);
});

const db = process.env.TEST_DATABASE_URL ? describe : describe.skip;
db('Discount validation over HTTP', () => {
  const dealerId = randomUUID();
  const scopeId = 'dealer:' + dealerId;
  const creator: JwtPayload = { id: randomUUID(), role: UserRole.DEALER_ADMIN, dealerId, name: 'Test', zoneId: null };
  const previous = { MARKETING_ENABLED: process.env.MARKETING_ENABLED, MARKETING_DEALER_IDS: process.env.MARKETING_DEALER_IDS };
  const api = (method: 'get' | 'post' | 'patch', path: string) => request(app)[method]('/api/marketing/' + path)
    .set('Authorization', 'Bearer ' + generateAccessToken(creator)).query({ scopeId });
  const stored = async () => ({
    offers: await prisma.marketingPromotion.findMany({ where: { scopeId }, orderBy: { id: 'asc' } }),
    audit: await prisma.marketingAuditLog.count({ where: { scopeId } }),
  });
  beforeAll(async () => {
    process.env.MARKETING_ENABLED = 'true';
    process.env.MARKETING_DEALER_IDS = dealerId;
    await prisma.dealer.create({ data: { id: dealerId, companyName: dealerId, contactName: 'Test',
      email: dealerId + '@example.invalid', address: 'Test', phone: '0000000000' } });
    await prisma.user.create({ data: { id: creator.id, dealerId, role: 'DEALER_ADMIN', name: 'Test',
      email: creator.id + '@example.invalid', password: 'no-login' } });
    await prisma.marketingScope.create({ data: { id: scopeId, dealerId } });
  }, 30000);
  afterAll(async () => {
    await prisma.marketingPromotion.deleteMany({ where: { scopeId } });
    await prisma.marketingAuditLog.deleteMany({ where: { scopeId } });
    await prisma.marketingScope.deleteMany({ where: { id: scopeId } });
    await prisma.user.deleteMany({ where: { id: creator.id } });
    await prisma.dealer.deleteMany({ where: { id: dealerId } });
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await prisma.$disconnect();
  }, 30000);
  test('invalid amounts return 400 and change nothing', async () => {
    const row = (await api('post', 'discounts').send(base).expect(201)).body.data;
    const before = await stored();
    const version = { revision: row.revision, updatedAt: row.updatedAt };
    for (const [field, change] of [['discountValue', { discountValue: '' }], ['discountValue', { discountValue: '10,000' }],
      ['maxDiscount', { maxDiscount: 'abc' }]] as const) {
      const offer = { ...base, ...change };
      const responses = [
        await api('post', 'discounts').send(offer),
        await api('post', 'discounts/preview').send({ offer, customer: { price: '300000' } }),
        await api('patch', 'discounts/' + row.id).send({ ...version, offer }),
      ];
      for (const response of responses) {
        expect(response.status).toBe(400);
        expect(response.body).toMatchObject({ success: false, error: { code: 'INVALID_REQUEST' } });
        expect(response.body.error.message.startsWith(field + ': ')).toBe(true);
      }
    }
    expect(await stored()).toEqual(before);
  });
  test('a valid preview still succeeds', async () => {
    const offer = { ...base, discountType: 'PERCENTAGE', discountValue: '5', maxDiscount: '10000' };
    const { body } = await api('post', 'discounts/preview').send({ offer, customer: { price: '300000' } }).expect(200);
    expect(body.data).toMatchObject({ discount: '10000.00', final: '290000.00' });
  });
});
