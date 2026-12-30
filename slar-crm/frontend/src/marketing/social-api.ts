import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '../lib/api';
import type { Workspace } from './events';
import { stages } from './email-api';

const uid = z.guid();
const at = z.string().datetime();
const count = z.number().int().nonnegative();
const text = z.string().nullable();
const link = z.object({ id: uid, name: z.string() });
export const platforms = ['FACEBOOK','INSTAGRAM'] as const;
export type Platform = typeof platforms[number];
export const platformName = { FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram' } as const;

export const account = z.object({ id: uid, scopeId: z.string(), platform: z.enum(platforms), providerAccountId: z.string(), displayName: z.string(), accountType: text,
  state: z.enum(['CONNECTED','MOCK_CONNECTED','EXPIRED','DISCONNECTED','REVOKED','UNVERIFIED']), synthetic: z.boolean(), permissions: z.array(z.string()),
  missingPermissions: z.array(z.string()), tokenExpiresAt: at.nullable(), connectedAt: at.nullable(), disconnectedAt: at.nullable(), disconnectReason: text, updatedAt: at });
export type Account = z.infer<typeof account>;
export const accountList = z.object({ items: z.array(account) });
export const usable = (a: Account) => ['CONNECTED','MOCK_CONNECTED'].includes(a.state) && !a.missingPermissions.length;
export const socialStatus = z.object({ socialRequested: z.boolean(), dryRun: z.boolean(), liveAvailable: z.boolean(), liveState: z.enum(['DISABLED', 'NOT_CONFIGURED', 'READY', 'WINDOW_CLOSED']), canConnectMeta: z.boolean(), apiVersion: z.string(),
  configured: z.object({ app: z.boolean(), redirect: z.boolean(), encryption: z.boolean(), webhook: z.boolean() }), queue: z.literal('UNAVAILABLE'), scheduling: z.literal('UNAVAILABLE') });
export const started = z.object({ provider: z.enum(['MOCK','META']), authorizationUrl: z.string(), expiresAt: at });
export const signedIn = z.object({ attemptId: uid, provider: z.enum(['MOCK','META']), expiresAt: at,
  accounts: z.array(z.object({ platform: z.enum(platforms), providerAccountId: z.string(), name: z.string(), accountType: z.string(), missing: z.array(z.string()) })) });
export type SignedIn = z.infer<typeof signedIn>;

const problems = z.array(z.string());
export const media = z.object({ id: uid, filename: z.string(), mimeType: z.string(), sizeBytes: count, width: count.nullable(), height: count.nullable(), altText: text, createdAt: at,
  problems: z.object({ FACEBOOK: problems, INSTAGRAM: problems }) });
export type Media = z.infer<typeof media>;

const decision = z.object({ id: uid, status: z.string(), comments: text, submittedAt: at, reviewedAt: at.nullable() }).nullable();
const attempt = z.object({ state: z.string(), code: text, at, prepared: z.boolean(), url: text }).nullable();
export const post = z.object({ id: uid, scopeId: z.string(), name: z.string(), description: text, stage: z.enum(stages), revision: z.number().int(), createdBy: uid, createdAt: at, updatedAt: at,
  cancellationReason: text, event: link.extend({ status: z.string() }).nullable(), eventOccurrenceOn: text, promotion: link.extend({ code: text }).nullable(), platform: z.enum(platforms), account: account.nullable(), media: media.nullable(),
  content: z.object({ id: uid, revision: z.number().int(), language: z.enum(['en','hi']), caption: z.string(), hashtags: z.array(z.string()), callToAction: text }),
  approvals: z.object({ campaign: decision, content: decision }), dryRun: attempt, live: attempt });
export type SocialPost = z.infer<typeof post>;
export const preview = z.object({ platform: z.enum(platforms), caption: z.string(), sampled: z.array(z.string()), warnings: z.array(z.string()),
  problems: z.object({ caption: problems, image: problems, account: problems }), media: media.nullable(), account: z.object({ displayName: z.string(), synthetic: z.boolean() }).nullable() });
export const metrics = z.object({ drafts: count, pending: count, approved: count, dryRun: z.object({ attempts: count, passed: count, failed: count }),
  live: z.object({ published: count, failed: count, uncertain: count }) });
export const manualState = z.object({ eligible: z.boolean(), reason: z.string(), canReconcile: z.boolean() });
export const dryRun = z.object({ simulated: z.literal(true), provider: z.literal('MOCK'), post });
export const simulations = ['SUCCESS','PROCESSING','UNCERTAIN','INVALID_AUTHORIZATION','MISSING_PERMISSIONS','INVALID_ACCOUNT','UNSUPPORTED_MEDIA','RATE_LIMITED','TRANSIENT','REJECTED'] as const;

export async function uploadImage(owner: string, file: File, altText: string) {
  const body = new FormData();
  body.append('altText', altText);
  body.append('image', file);
  const response = await api.post('/marketing/social/media', body, { params: { scopeId: owner }, timeout: 60000, headers: { 'Content-Type': 'multipart/form-data' } });
  return z.object({ success: z.literal(true), data: media }).parse(response.data).data;
}
// The picture comes from the API with the session, so its address in the storage never reaches the page.
// A stored picture never changes. Its key is outside the group that every save refreshes, so saving does not load all pictures again.
export function useImage({ owner, access }: Workspace, id?: string) {
  const { data, isError } = useQuery({ queryKey: ['marketing-image', access.me.userId, owner, id], enabled: !!id, retry: false, staleTime: Infinity, gcTime: 60000,
    queryFn: async ({ signal }) => (await api.get<Blob>('/marketing/social/media/' + id + '/image', { params: { scopeId: owner }, responseType: 'blob', signal, timeout: 30000 })).data });
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!data) { setUrl(undefined); return; }
    const next = URL.createObjectURL(data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [data]);
  return { url, isError };
}
