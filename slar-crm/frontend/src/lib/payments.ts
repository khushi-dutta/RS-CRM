import dayjs, { Dayjs } from 'dayjs';

export const PAYMENT_STAGES = [
  { value: 'BOOKING', label: 'Booking amount' },
  { value: 'FIRST_INSTALLMENT', label: 'First installment' },
  { value: 'SECOND_INSTALLMENT', label: 'Second installment' },
  { value: 'FINAL', label: 'Final payment' },
  { value: 'OTHER', label: 'Other' },
];

export const PAYMENT_MODES = [
  { value: 'UPI', label: 'UPI' },
  { value: 'NEFT', label: 'NEFT' },
  { value: 'RTGS', label: 'RTGS' },
  { value: 'CASH', label: 'Cash' },
  { value: 'CHEQUE', label: 'Cheque' },
];

/** A payment cannot come from the future. */
export const isFutureDay = (d: Dayjs) => d.isAfter(dayjs(), 'day');

/** The server fills in the present time for today; another day is saved at its noon, the same day everywhere. */
export const paymentDateForServer = (d: Dayjs) => (d.isSame(dayjs(), 'day') ? undefined : d.hour(12).toISOString());
