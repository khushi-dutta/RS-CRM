import { marketingFlags } from '../config/feature-flags';
import { auditMetadata } from '../services/audit';
import { safeError } from '../utils/errors';
import * as fields from '../validation/common';

test('defaults close all channels and force simulation', () => {
  expect(marketingFlags({})).toEqual({
    enabled: false, dryRun: true,
    requested: { email: false, social: false, ai: false },
    available: { email: false, social: false, ai: false },
  });
});

test.each(['false', ' TRUE', 'yes', '1', 'true ', ''])('master rejects %j', value => {
  const flags = marketingFlags({ MARKETING_ENABLED: value, MARKETING_EMAIL_ENABLED: 'true',
    MARKETING_SOCIAL_ENABLED: 'true', MARKETING_AI_ENABLED: 'true', MARKETING_DRY_RUN: 'false' });
  expect(flags.enabled).toBe(false);
  expect(flags.dryRun).toBe(true);
  expect(Object.values(flags.requested)).not.toContain(true);
});

test.each(['EMAIL', 'SOCIAL', 'AI'])('%s can be requested but is unavailable', name => {
  const flags = marketingFlags({ MARKETING_ENABLED: 'true', ['MARKETING_' + name + '_ENABLED']: 'true' });
  expect(flags.requested).toMatchObject({ [name.toLowerCase()]: true });
  expect(Object.values(flags.requested).filter(Boolean)).toHaveLength(1);
  expect(Object.values(flags.available)).not.toContain(true);
});

test('ambiguous values preserve dry run', () => {
  const enabled = { MARKETING_ENABLED: 'true', MARKETING_DRY_RUN: 'false' };
  expect(marketingFlags(enabled).dryRun).toBe(false);
  expect(marketingFlags({ ...enabled, MARKETING_AI_ENABLED: 'yes' }).dryRun).toBe(true);
  expect(marketingFlags({ ...enabled, MARKETING_DRY_RUN: 'False' }).dryRun).toBe(true);
});

test.each([
  ['uuid', '1'], ['scopeKey', 'dealer:all'], ['email', 'wrong'], ['channel', 'VOICE'],
  ['date', '2027-02-29'], ['timestamp', '2026-03-01T10:00:00'], ['timestamp', '2026-03-01T10:00:00+99:00'],
  ['timezone', 'Wrong/Zone'], ['decimal', '1e10'], ['decimal', '-1'], ['decimal', '2.123'],
  ['currency', 'inr'], ['search', 'x'.repeat(81)],
] as const)('reject invalid %s value %s', (key, value) => {
  expect(fields[key].safeParse(value).success).toBe(false);
});

test('audit projection drops sensitive fields and nested payloads', () => {
  expect(auditMetadata({ ownership: 'DEALER', token: 'secret', password: 'secret', headers: {},
    refreshToken: 'secret', providerKey: 'secret', aadhaar: 'private', consumerNumber: 'private',
    invoice: { balance: 42 }, databaseUrl: 'sensitive' })).toEqual({ ownership: 'DEALER' });
  expect(auditMetadata({ ownership: 'secret' })).toEqual({});
});

test('internal details are not public', () => {
  expect(safeError(new Error('private SQL')).message).not.toContain('private');
  expect(safeError({ code: 'P2034' }).statusCode).toBe(409);
});
