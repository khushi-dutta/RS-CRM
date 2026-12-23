import { failure } from '../utils/errors';

const parts = (zone: string) => new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
// "2027-10-29T09:00" on the clocks of the given zone. The zone of the server is never used.
export const localTime = (at: Date, zone: string) => parts(zone).format(at).replace(' ', 'T');

// A time that clocks skip is refused. When clocks go back, the earlier of the two moments is taken.
export function toInstant(local: string, zone: string): Date {
  const guess = Date.parse(local + ':00Z');
  if (Number.isFinite(guess)) {
    const found = [-24, 0, 24].map(hours => guess + hours * 3600000)
      .map(at => guess - (Date.parse(localTime(new Date(at), zone) + ':00Z') - at)).sort((a, b) => a - b)
      .find(at => localTime(new Date(at), zone) === local);
    if (found !== undefined) return new Date(found);
  }
  throw failure('INVALID_REQUEST', 'runAt: INVALID');
}
