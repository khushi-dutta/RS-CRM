/**
 * The company works on India time, whatever the server's clock is set to.
 * These turn a moment into an India calendar day and back.
 */
const OFFSET_MS = 330 * 60 * 1000; // UTC+5:30, no daylight saving

/** 'YYYY-MM-DD' of the India day this moment falls on. */
export function indiaDate(at: Date = new Date()): string {
  return new Date(at.getTime() + OFFSET_MS).toISOString().slice(0, 10);
}

/** The first and last moment of an India day given as 'YYYY-MM-DD'. */
export function indiaDayRange(day: string): { start: Date; end: Date } {
  const start = new Date(`${day}T00:00:00.000+05:30`);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1) };
}

/** The first moment of the India day of this moment. */
export function startOfIndiaDay(at: Date = new Date()): Date {
  return indiaDayRange(indiaDate(at)).start;
}

/** Year and month (1-12) in India of this moment. */
export function indiaYearMonth(at: Date = new Date()): { year: number; month: number } {
  const [y, m] = indiaDate(at).split('-').map(Number);
  return { year: y, month: m };
}

/** The first moment of an India month; month is 1-12 and may run past 12 or below 1. */
export function startOfIndiaMonth(year: number, month: number): Date {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return new Date(`${d.toISOString().slice(0, 7)}-01T00:00:00.000+05:30`);
}
