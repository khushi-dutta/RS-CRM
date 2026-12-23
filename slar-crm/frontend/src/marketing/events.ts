import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { request, type Access } from './api';

export const categories = ['FESTIVAL','NATIONAL_HOLIDAY','COMPANY','PROMOTION','OTHER'] as const;
export const statuses = ['DRAFT','VERIFIED','ARCHIVED'] as const;
const day = z.string().date();
const event = z.object({
  id: z.string().uuid(), scopeId: z.string(), name: z.string(), description: z.string().nullable(),
  category: z.enum(categories), status: z.enum(statuses), eventDate: day, year: z.number().int(),
  startDate: day.nullable(), endDate: day.nullable(), region: z.string().nullable(), timezone: z.string(),
  fixedAnnual: z.boolean(), dateSource: z.string().nullable(), verifiedAt: z.string().nullable(),
  verifiedBy: z.string().nullable(), createdBy: z.string(), createdAt: z.string(), updatedAt: z.string().datetime(),
});
const occurrence = event.extend({ start: day, end: day, on: day });
const list = z.object({ page: z.number(), limit: z.number(), total: z.number(), today: day, items: z.array(occurrence).max(100) });
export type Entry = z.infer<typeof event>;
export type Occurrence = z.infer<typeof occurrence>;
export type Workspace = { owner: string; access: Access };
export const field = 'block min-w-0 max-w-full rounded-lg border border-current/20 px-3 py-2 bg-transparent text-sm dark:[color-scheme:dark]';
export const businessDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const shift = (value: string, days: number) => new Date(Date.parse(value) + days * 86400000).toISOString().slice(0,10);
export const dateName = (day: string, language: string) => new Date(day).toLocaleDateString(language, { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
export const month = (value: string, delta: number) =>
  new Date(Date.UTC(Number(value.slice(0,4)), Number(value.slice(5,7)) - 1 + delta, 1)).toISOString().slice(0,10);
export const monday = (value: string) => shift(value, -((new Date(value).getUTCDay() + 6) % 7));

export function useEvents({ owner, access }: Workspace, path: string, filters: object) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'events', owner, path, filters],
    queryFn: async ({ signal }) => {
      const result = await request(path, list, signal, { ...filters, scopeId: owner });
      if (result.items.some(row => row.scopeId !== owner)) throw new Error('Invalid scope');
      return result;
    },
    retry: false, gcTime: 0,
  });
}

export function useDetail({ owner, access }: Workspace, id: string) {
  return useQuery({
    queryKey: ['marketing', access.me.userId, 'events', owner, 'detail', id],
    queryFn: async ({ signal }) => {
      const row = await request('events/' + z.string().uuid().parse(id), event, signal, { scopeId: owner });
      if (row.id !== id || row.scopeId !== owner) throw new Error('Invalid event');
      return row;
    },
    enabled: !!id, retry: false, gcTime: 0,
  });
}

export type Operation = 'create' | 'edit' | 'archive' | 'restore';
export async function save(owner: string, operation: Operation, body: object, entry?: Entry) {
  const suffix = operation === 'create' ? '' : '/' + z.string().uuid().parse(entry?.id)
    + (operation === 'edit' ? '' : '/' + operation);
  const data = operation === 'create' ? body : { ...body, updatedAt: entry?.updatedAt };
  const row = await request('events' + suffix, event, undefined, { scopeId: owner }, operation === 'edit' ? 'patch' : 'post', data);
  if (row.scopeId !== owner) throw new Error('Invalid scope');
  return row;
}
