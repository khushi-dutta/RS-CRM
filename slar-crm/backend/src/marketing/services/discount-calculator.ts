import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { currency, decimal, text, timestamp, uuid } from '../validation/common';

const money = decimal;
const capacity = z.string().regex(/^(0|[1-9]\d{0,8})(\.\d{1,3})?$/);
const optionalMoney = money.nullable().default(null);
export const offerFields = z.object({
  name: text(120), description: text(1000).nullable().default(null),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{1,60}$/).nullable().default(null),
  discountType: z.enum(['FIXED', 'PERCENTAGE']), discountValue: money,
  currency: currency.default('INR'), maxDiscount: optionalMoney, minOrder: optionalMoney,
  minCapacityKw: capacity.nullable().default(null), maxCapacityKw: capacity.nullable().default(null),
  projectCategories: z.array(z.enum(['RESIDENTIAL', 'COMMERCIAL'])).max(2).default([]),
  locations: z.array(text(80).transform(v => v.toLowerCase())).max(50).default([]),
  startsAt: timestamp, expiresAt: timestamp, terms: text(2000).nullable().default(null),
  eventId: uuid.nullable().default(null),
}).strict().refine(offer => {
  const d = new Prisma.Decimal(offer.discountValue);
  return d.gt(0) && (offer.discountType !== 'PERCENTAGE' || d.lte(100)) &&
    (offer.maxDiscount === null || new Prisma.Decimal(offer.maxDiscount).gt(0)) &&
    (!offer.minCapacityKw || !offer.maxCapacityKw ||
      new Prisma.Decimal(offer.minCapacityKw).lte(offer.maxCapacityKw)) &&
    Date.parse(offer.startsAt) < Date.parse(offer.expiresAt);
});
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
