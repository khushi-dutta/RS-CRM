import dayjs from 'dayjs';
import { api } from './api';

export interface StartPoint {
  lat: number;
  lng: number;
  label: string;
}

const key = (userId?: string) => `route-start-${userId}`;

/** The starting point this person chose on the route page, kept on this device. */
export const savedStart = (userId?: string): StartPoint | null => {
  try {
    const start = JSON.parse(localStorage.getItem(key(userId)) || 'null');
    return Number.isFinite(start?.lat) && Number.isFinite(start?.lng) ? start : null;
  } catch {
    return null;
  }
};

export const saveStart = (userId: string | undefined, start: StartPoint | null) => {
  if (start) localStorage.setItem(key(userId), JSON.stringify(start));
  else localStorage.removeItem(key(userId));
};

export const contactOf = (visit: any) => visit.customer || visit.lead || {};

/**
 * Files the salesperson's petrol claim once their last visit of the day has ended.
 * Returns what to tell them, or null when there was nothing to file.
 */
export async function fileTravelLogWhenDone(userId: string): Promise<{ filed: boolean; text: string } | null> {
  const today = dayjs().format('YYYY-MM-DD');
  const isToday = (visit: any) => dayjs(visit.scheduledAt).format('YYYY-MM-DD') === today;

  const { data: route } = await api.get('/visits/my-route');
  if (route.data.some(isToday)) return null;

  const now = dayjs();
  const { data: logs } = await api.get('/travel-logs', { params: { userId, month: now.month() + 1, year: now.year() } });
  // The log covers every visit of the day, so it is sent only once
  if (logs.data.some((log: any) => log.date.slice(0, 10) === today)) {
    return { filed: false, text: "Today's travel log was already submitted, so this visit was not added to it." };
  }

  const { data: visits } = await api.get('/visits', { params: { date: today, status: 'COMPLETED' } });
  const start = savedStart(userId) || (route.office ? { ...route.office, label: 'Office' } : null);
  const stops = [
    ...(start ? [{ lat: start.lat, lng: start.lng, name: start.label }] : []),
    ...visits.data.filter((v: any) => v.lat && v.lng).map((v: any) => ({ lat: v.lat, lng: v.lng, name: contactOf(v).name })),
  ];
  if (stops.length < 2) return null;
  await api.post('/travel-logs', { date: today, stops, notes: 'Auto-submitted after completing all sales visits' });
  return { filed: true, text: "All of today's visits are done, so your travel log was sent to accounts." };
}
