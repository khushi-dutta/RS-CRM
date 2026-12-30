import { z } from 'zod';
import { edit, eventInput, filters } from '../services/calendar';
import { queueQuery } from '../services/approvals';
import { listQuery } from '../services/discounts';
import { auditQuery, boundedArray, timestamp, uuid, validateFields } from '../validation/common';

test('rejects an oversized nested collection before assessing any element', () => {
  const assess = jest.fn(() => true);
  const schema = z.object({ recipients: boundedArray(z.string().refine(assess), 3) }).strict();
  expect(() => validateFields(schema, { recipients: ['one', 'two', 'three', 'four'] })).toThrow(
    expect.objectContaining({ code: 'INVALID_REQUEST', message: 'recipients: INVALID' }),
  );
  expect(assess).not.toHaveBeenCalled();
  expect(validateFields(schema, { recipients: ['one'] })).toEqual({ recipients: ['one'] });
  expect(assess).toHaveBeenCalledTimes(1);
});

test('rejects invalid values and unknown fields with the Marketing error contract', () => {
  const schema = z.object({ items: boundedArray(z.string(), 2, 1) }).strict();
  for (const input of [{ items: [] }, { items: [1] }, { items: ['valid'], scope: 'different' }]) {
    expect(() => validateFields(schema, input)).toThrow(expect.objectContaining({ code: 'INVALID_REQUEST' }));
  }
});

test('converts query defaults to numbers and keeps paging limits', () => {
  const scope = { scopeId: 'company' };
  expect(filters.parse(scope)).toMatchObject({ page: 1, limit: 30 });
  expect(auditQuery.parse(scope)).toMatchObject({ page: 1, limit: 20 });
  expect(queueQuery.parse(scope).page).toBe(1);
  expect(listQuery.parse(scope).page).toBe(1);
  expect(auditQuery.safeParse({ ...scope, limit: '101' }).success).toBe(false);
});

test('preserves event creation defaults and omission on a partial edit', () => {
  const updatedAt = '2026-01-03T10:00:00+0530';
  expect(timestamp.parse(updatedAt)).toBe(updatedAt);
  expect(timestamp.safeParse('2026-01-03T10:00:00+2500').success).toBe(false);
  expect(uuid.parse('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee')).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  expect(eventInput.parse({ name: 'Synthetic event', category: 'COMPANY', eventDate: '2026-01-03' }))
    .toMatchObject({ description: null, timezone: 'Asia/Kolkata', fixedAnnual: false });
  expect(edit.parse({ updatedAt, description: null })).toEqual({ updatedAt, description: null });
  expect(edit.safeParse({ updatedAt }).success).toBe(false);
});
