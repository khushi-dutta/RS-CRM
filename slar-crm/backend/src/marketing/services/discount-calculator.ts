import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { boundedArray, currency, date, decimal, text, timestamp, uuid } from '../validation/common';
import { failure } from '../utils/errors';

const money = decimal;
const capacity = z.string().regex(/^(0|[1-9]\d{0,8})(\.\d{1,3})?$/);
const optionalMoney = money.nullable().default(null);
const offerShape = z.object({
  name: text(120), description: text(1000).nullable().default(null),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,60}$/).nullable().default(null),
  discountType: z.enum(['FIXED', 'PERCENTAGE']), discountValue: money,
  currency: currency.default('INR'), maxDiscount: optionalMoney, minOrder: optionalMoney,
  minCapacityKw: capacity.nullable().default(null), maxCapacityKw: capacity.nullable().default(null),
  projectCategories: boundedArray(z.enum(['RESIDENTIAL', 'COMMERCIAL']), 2).default([]),
  locations: boundedArray(text(80).transform(v => v.toLowerCase()), 50).default([]),
  startsAt: timestamp, expiresAt: timestamp, terms: text(2000).nullable().default(null),
  eventId: uuid.nullable().default(null), eventOccurrenceOn: date.nullable().default(null),
}).strict();
// Zod also runs this check when a field pattern has failed, so convert only well-formed numbers.
const parsed = (format: z.ZodString, value: string | null) =>
  value !== null && format.safeParse(value).success ? new Prisma.Decimal(value) : null;
export const offerFields = offerShape.superRefine((offer, ctx) => {
  const reject = (field: keyof typeof offerShape.shape) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: 'Invalid value' });
  const value = parsed(money, offer.discountValue);
  if (value && (value.lte(0) || (offer.discountType === 'PERCENTAGE' && value.gt(100)))) reject('discountValue');
  if (parsed(money, offer.maxDiscount)?.lte(0)) reject('maxDiscount');
  const min = parsed(capacity, offer.minCapacityKw);
  const max = parsed(capacity, offer.maxCapacityKw);
  if (min && max && min.gt(max)) reject('minCapacityKw');
  if (!(Date.parse(offer.startsAt) < Date.parse(offer.expiresAt))) reject('expiresAt');
});
const amountHelp = 'use digits with up to 2 decimal places and no commas, greater than 0';
const help: Partial<Record<string, string>> = {
  discountValue: amountHelp + ', and at most 100 for a percentage', maxDiscount: amountHelp + ', or null for no maximum',
};
// Names the first invalid offer field. Submitted values are never echoed.
export function validateOffer<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const field = result.error.issues.flatMap(issue => issue.path).find((key): key is string => typeof key === 'string' && Object.hasOwn(offerShape.shape, key));
  throw failure('INVALID_REQUEST', field === undefined ? undefined : field + ': ' + (help[field] ?? 'invalid value'));
}
export const customerFields = z.object({
  price: money, currency: currency.default('INR'), capacityKw: capacity.optional(),
  projectCategory: z.enum(['RESIDENTIAL', 'COMMERCIAL']).optional(), location: text(80).optional(),
}).strict();
export type Offer = z.output<typeof offerFields>;
export type PreviewInput = z.output<typeof customerFields>;
const ExactDecimal = Prisma.Decimal.clone({ precision: 40 });

export function calculate(offer: Offer, customer: PreviewInput, now: Date, approved: boolean) {
  const price = new ExactDecimal(customer.price);
  const value = new ExactDecimal(offer.discountValue);
  const reasons: string[] = [];
  if (customer.currency !== offer.currency) reasons.push('CURRENCY');
  if (offer.minOrder && price.lt(offer.minOrder)) reasons.push('MIN_ORDER');
  if ((offer.minCapacityKw && (!customer.capacityKw || new Prisma.Decimal(customer.capacityKw).lt(offer.minCapacityKw))) ||
      (offer.maxCapacityKw && (!customer.capacityKw || new Prisma.Decimal(customer.capacityKw).gt(offer.maxCapacityKw)))) reasons.push('CAPACITY');
  if (offer.projectCategories.length && (!customer.projectCategory || !offer.projectCategories.includes(customer.projectCategory)))
    reasons.push('PROJECT');
  if (offer.locations.length && (!customer.location || !offer.locations.includes(customer.location.trim().toLowerCase())))
    reasons.push('LOCATION');
  const validNow = Date.parse(offer.startsAt) <= now.getTime() && now.getTime() < Date.parse(offer.expiresAt);
  const raw = offer.discountType === 'FIXED' ? value : price.mul(value).div(100);
  const amount = ExactDecimal.min(price, raw, offer.maxDiscount ?? price).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return {
    original: price.toFixed(2), discount: amount.toFixed(2), final: price.minus(amount).toFixed(2),
    currency: offer.currency, reasons, validNow, eligible: approved && validNow && !reasons.length,
  };
}
