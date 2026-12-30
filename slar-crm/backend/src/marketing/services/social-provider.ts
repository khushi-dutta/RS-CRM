import { createHmac } from 'crypto';
import { z } from 'zod';
import { graphVersion, socialBlockers, socialConfig } from '../config/social';
import { failure } from '../utils/errors';

export type Platform = 'FACEBOOK' | 'INSTAGRAM';
export const problems = ['INVALID_AUTHORIZATION','MISSING_PERMISSIONS','INVALID_ACCOUNT','INVALID_CONTENT','UNSUPPORTED_MEDIA','RATE_LIMITED','TRANSIENT','REJECTED','DUPLICATE_POST'] as const;
export type Problem = typeof problems[number];
// REJECTED means that certainly nothing was published. Anything unclear is UNCERTAIN and is never repeated automatically.
export type Refusal = { outcome: 'REJECTED' | 'UNCERTAIN'; code: string };
export type Published = { outcome: 'PUBLISHED'; id: string; url: string | null } | Refusal;
export type Container = { outcome: 'CREATED'; id: string } | Refusal;
export type ContainerState = 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED' | 'UNKNOWN';
export type Account = { platform: Platform; id: string; token: string };
export type Post = { deliveryId: string; caption: string; imageUrl: string | null; altText: string | null };
export type GrantedAccount = Account & { name: string; accountType: string; missing: string[] };
export type Grant = { userId: string; expiresAt: string | null; permissions: string[]; accounts: GrantedAccount[] };

type BeforeWrite = () => Promise<Refusal | null>;

export interface SocialProvider {
  readonly name: 'MOCK' | 'META';
  authorizationUrl(state: string, redirectUri: string): string;
  authorize(code: string, redirectUri: string, scopeId: string): Promise<Grant>;
  publishFacebook(account: Account, post: Post, beforeWrite?: BeforeWrite): Promise<Published>;
  // Instagram works in steps. Each step is one short request, and the caller stores the state between them.
  createContainer(account: Account, post: Post, beforeWrite?: BeforeWrite): Promise<Container>;
  containerState(account: Account, containerId: string): Promise<ContainerState>;
  publishContainer(account: Account, containerId: string, beforeWrite?: BeforeWrite): Promise<Published>;
}

export const required: Record<Platform, readonly string[]> = {
  FACEBOOK: ['pages_show_list','pages_read_engagement','pages_manage_posts'],
  INSTAGRAM: ['pages_show_list','pages_read_engagement','instagram_basic','instagram_content_publish'],
};

export type GraphRequest = { method: 'GET' | 'POST'; url: string; body?: URLSearchParams; token?: string };
export type Transport = (request: GraphRequest) => Promise<{ status: number; body: unknown }>;
const network: Transport = async ({ method, url, body, token }) => {
  const response = await fetch(url, { method, body, redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: token ? { Authorization: 'Bearer ' + token } : {} });
  const text = await response.text();
  if (text.length > 1024 * 1024) throw new Error('Response too large');
  return { status: response.status, body: JSON.parse(text) };
};

const errorShape = z.object({ error: z.object({ code: z.number().int() }) });
// Documented Graph API error codes. The message can contain account details, so it is never kept.
export function classify(status: number, body: unknown): Problem {
  const parsed = errorShape.safeParse(body);
  const code = parsed.success ? parsed.data.error.code : null;
  if (code === 190 || code === 102 || code === null && status === 401) return 'INVALID_AUTHORIZATION';
  if (code === 3 || code === 10 || code !== null && code >= 200 && code <= 299) return 'MISSING_PERMISSIONS';
  if (code !== null && [4, 17, 32, 341, 613, 80001, 80002].includes(code) || status === 429) return 'RATE_LIMITED';
  if (code === 1 || code === 2 || status >= 500) return 'TRANSIENT';
  if (code === 100) return 'INVALID_CONTENT';
  if (code === 506) return 'DUPLICATE_POST';
  return 'REJECTED';
}
export class GraphFailure extends Error { constructor(readonly problem: Problem) { super(problem); } }

const numeric = z.string().regex(/^\d{3,40}$/);
const tokenText = z.string().min(20).max(2000).regex(/^[\x21-\x7e]+$/);
const label = z.string().trim().min(1).transform(v => v.replace(/\p{Cc}+/gu, ' ').slice(0, 200));
const debugShape = z.object({ data: z.object({ app_id: z.string(), is_valid: z.boolean(), user_id: numeric.optional(), scopes: z.array(z.string().max(100)).max(200),
  expires_at: z.number().int().nonnegative().optional(), data_access_expires_at: z.number().int().nonnegative().optional() }) });
const pagesShape = z.object({ data: z.array(z.object({ id: numeric, name: label, access_token: tokenText.optional(), tasks: z.array(z.string()).default([]),
  instagram_business_account: z.object({ id: numeric, username: label.optional() }).optional() })).max(100),
  paging: z.object({ cursors: z.object({ after: z.string().max(500) }).optional(), next: z.string().optional() }).optional() });

export class MetaProvider implements SocialProvider {
  readonly name = 'META';
  constructor(private readonly transport: Transport = network) {}

  private settings() {
    const { appId, appSecret } = socialConfig();
    if (socialBlockers().length || !appId || !appSecret) throw failure('LIVE_DISABLED');
    return { appId, appSecret };
  }
  // Only this fixed host is ever addressed. Paths contain validated numbers and never text from a user.
  private async call(method: 'GET' | 'POST', path: string, params: Record<string, string>, token?: string) {
    const { appSecret } = this.settings();
    const values = new URLSearchParams(token ? { ...params, appsecret_proof: createHmac('sha256', appSecret).update(token).digest('hex') } : params);
    const base = 'https://graph.facebook.com/' + graphVersion + '/' + path;
    const answer = await this.transport(method === 'GET' ? { method, url: base + '?' + values, token } : { method, url: base, body: values, token });
    if (answer.status < 200 || answer.status > 299 || errorShape.safeParse(answer.body).success) throw new GraphFailure(classify(answer.status, answer.body));
    return answer.body;
  }

  authorizationUrl(state: string, redirectUri: string) {
    const scope = [...new Set([...required.FACEBOOK, ...required.INSTAGRAM])].join(',');
    return 'https://www.facebook.com/' + graphVersion + '/dialog/oauth?' + new URLSearchParams({ client_id: this.settings().appId, redirect_uri: redirectUri,
      state, response_type: 'code', scope });
  }

  private async inspect(token: string) {
    const { appId, appSecret } = this.settings();
    const { data } = debugShape.parse(await this.call('GET', 'debug_token', { input_token: token }, appId + '|' + appSecret));
    // A token of another app is not ours, whoever presents it.
    const now = Math.floor(Date.now() / 1000);
    if (!data.is_valid || data.app_id !== appId ||
        [data.expires_at, data.data_access_expires_at].some(value => value && value <= now))
      throw new GraphFailure('INVALID_AUTHORIZATION');
    return data;
  }
  async authorize(code: string, redirectUri: string): Promise<Grant> {
    const { appId, appSecret } = this.settings();
    const answer = z.object({ access_token: tokenText });
    const short = answer.parse(await this.call('GET', 'oauth/access_token', { client_id: appId, redirect_uri: redirectUri, client_secret: appSecret, code })).access_token;
    const long = answer.parse(await this.call('GET', 'oauth/access_token', { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret,
      fb_exchange_token: short })).access_token;
    const info = await this.inspect(long);
    if (!info.user_id) throw new GraphFailure('INVALID_AUTHORIZATION');
    const accounts: GrantedAccount[] = [];
    let after: string | undefined;
    for (let page = 0; page < 10; page++) {
      const list = pagesShape.parse(await this.call('GET', 'me/accounts', { limit: '100',
        fields: 'id,name,tasks,access_token,instagram_business_account{id,username}', ...(after ? { after } : {}) }, long));
      for (const p of list.data) {
        if (!p.access_token) continue;
        const lacking = (platform: Platform) => [...required[platform].filter(name => !info.scopes.includes(name)), ...(p.tasks.includes('CREATE_CONTENT') ? [] : ['CREATE_CONTENT'])];
        accounts.push({ platform: 'FACEBOOK', id: p.id, name: p.name, accountType: 'PAGE', token: p.access_token, missing: lacking('FACEBOOK') });
        const ig = p.instagram_business_account;
        if (ig) accounts.push({ platform: 'INSTAGRAM', id: ig.id, name: ig.username ?? p.name, accountType: 'PROFESSIONAL', token: p.access_token, missing: lacking('INSTAGRAM') });
      }
      after = list.paging?.next ? list.paging.cursors?.after : undefined;
      if (!after) break;
    }
    // A long-lived Page token has no end date of its own, but the access to the person's data has one.
    const ends = Math.min(info.data_access_expires_at || Infinity, info.expires_at || Infinity);
    return { userId: info.user_id, expiresAt: Number.isFinite(ends) ? new Date(ends * 1000).toISOString() : null, permissions: info.scopes, accounts };
  }

  // Checked immediately before every publication, because permissions can be withdrawn at any time.
  private async ready(account: Account): Promise<Refusal | null> {
    const info = await this.inspect(account.token);
    return required[account.platform].every(name => info.scopes.includes(name)) ? null : { outcome: 'REJECTED', code: 'MISSING_PERMISSIONS' };
  }
  // Before the publishing request nothing can have been published. During it, only a clear refusal proves that.
  private static refusal(error: unknown, publishing: boolean): Refusal {
    if (!(error instanceof GraphFailure)) return publishing ? { outcome: 'UNCERTAIN', code: 'NO_RESPONSE' } : { outcome: 'REJECTED', code: 'TRANSIENT' };
    if (publishing && error.problem === 'TRANSIENT') return { outcome: 'UNCERTAIN', code: 'PROVIDER_ERROR' };
    return { outcome: 'REJECTED', code: error.problem };
  }
  async publishFacebook(account: Account, post: Post, beforeWrite?: BeforeWrite): Promise<Published> {
    if (socialBlockers().length) return { outcome: 'REJECTED', code: 'LIVE_DISABLED' };
    try { const problem = await this.ready(account); if (problem) return problem; } catch (error) { return MetaProvider.refusal(error, false); }
    const refused = await beforeWrite?.();
    if (refused) return refused;
    try {
      const body = post.imageUrl ?
        await this.call('POST', numeric.parse(account.id) + '/photos', { url: post.imageUrl, caption: post.caption, ...(post.altText ? { alt_text_custom: post.altText } : {}) }, account.token) :
        await this.call('POST', numeric.parse(account.id) + '/feed', { message: post.caption }, account.token);
      const answer = z.object({ id: z.string().max(100), post_id: z.string().max(100).optional() }).safeParse(body);
      const id = answer.success ? post.imageUrl ? answer.data.post_id : answer.data.id : undefined;
      // Without the number of the post there is no proof of what happened.
      if (!id || !/^\d+_\d+$/.test(id) || (beforeWrite && !id.startsWith(account.id + '_'))) return { outcome: 'UNCERTAIN', code: 'NO_POST_ID' };
      return { outcome: 'PUBLISHED', id, url: 'https://www.facebook.com/' + id };
    } catch (error) { return MetaProvider.refusal(error, true); }
  }
  async createContainer(account: Account, post: Post, beforeWrite?: BeforeWrite): Promise<Container> {
    if (socialBlockers().length) return { outcome: 'REJECTED', code: 'LIVE_DISABLED' };
    if (!post.imageUrl) return { outcome: 'REJECTED', code: 'UNSUPPORTED_MEDIA' };
    try {
      const problem = await this.ready(account);
      if (problem) return problem;
      const refused = await beforeWrite?.();
      if (refused) return refused;
      const body = await this.call('POST', numeric.parse(account.id) + '/media', { image_url: post.imageUrl, caption: post.caption,
        ...(post.altText ? { alt_text: post.altText } : {}) }, account.token);
      const answer = z.object({ id: numeric }).safeParse(body);
      return answer.success ? { outcome: 'CREATED', id: answer.data.id } : { outcome: 'REJECTED', code: 'TRANSIENT' };
    } catch (error) { return MetaProvider.refusal(error, false); }
  }
  async containerState(account: Account, containerId: string): Promise<ContainerState> {
    try {
      const body = await this.call('GET', numeric.parse(containerId), { fields: 'status_code' }, account.token);
      const answer = z.object({ status_code: z.enum(['IN_PROGRESS','FINISHED','ERROR','EXPIRED','PUBLISHED']) }).safeParse(body);
      return answer.success ? answer.data.status_code : 'UNKNOWN';
    } catch { return 'UNKNOWN'; }
  }
  async publishContainer(account: Account, containerId: string, beforeWrite?: BeforeWrite): Promise<Published> {
    if (socialBlockers().length) return { outcome: 'REJECTED', code: 'LIVE_DISABLED' };
    if (beforeWrite) {
      try { const problem = await this.ready(account); if (problem) return problem; } catch (error) { return MetaProvider.refusal(error, false); }
      const refused = await beforeWrite();
      if (refused) return refused;
    }
    try {
      const body = await this.call('POST', numeric.parse(account.id) + '/media_publish', { creation_id: numeric.parse(containerId) }, account.token);
      const answer = z.object({ id: numeric }).safeParse(body);
      // This request returns no address, and none is guessed.
      return answer.success ? { outcome: 'PUBLISHED', id: answer.data.id, url: null } : { outcome: 'UNCERTAIN', code: 'NO_POST_ID' };
    } catch (error) { return MetaProvider.refusal(error, true); }
  }
}

export const simulations = ['SUCCESS','PROCESSING','UNCERTAIN','INVALID_AUTHORIZATION','MISSING_PERMISSIONS','INVALID_ACCOUNT','UNSUPPORTED_MEDIA','RATE_LIMITED','TRANSIENT','REJECTED'] as const;
export type Simulation = typeof simulations[number];

// Answers from memory and never opens a connection. Every name and number shows that it is not real.
export class MockSocialProvider implements SocialProvider {
  readonly name = 'MOCK';
  readonly calls: { step: 'FACEBOOK' | 'CONTAINER' | 'STATUS' | 'PUBLISH'; account: string; caption?: string }[] = [];
  constructor(private readonly simulate: Simulation = 'SUCCESS') {}
  authorizationUrl(state: string, redirectUri: string) { return redirectUri + '?' + new URLSearchParams({ code: 'mock-code', state }); }
  async authorize(code: string, _redirectUri: string, scopeId: string): Promise<Grant> {
    if (code !== 'mock-code') throw new GraphFailure('INVALID_AUTHORIZATION');
    const key = 'mock_' + scopeId.replace(/[^a-z0-9]/g, '');
    const account = (platform: Platform, suffix: string, name: string, missing: string[] = []): GrantedAccount => ({ platform, id: key + '_' + suffix, name,
      accountType: platform === 'FACEBOOK' ? 'PAGE' : 'PROFESSIONAL', token: 'mock-token-' + key + suffix, missing });
    return { userId: key + '_user', expiresAt: new Date(Date.now() + 60 * 86400000).toISOString(), permissions: [...new Set([...required.FACEBOOK, ...required.INSTAGRAM])],
      accounts: [account('FACEBOOK', 'page', 'Synthetic Solar Page'), account('INSTAGRAM', 'ig', 'synthetic_solar'),
        account('FACEBOOK', 'limited', 'Synthetic Page without posting rights', ['CREATE_CONTENT'])] };
  }
  private refusal(): Refusal | null {
    if (this.simulate === 'SUCCESS' || this.simulate === 'PROCESSING') return null;
    return this.simulate === 'UNCERTAIN' ? { outcome: 'UNCERTAIN', code: 'NO_RESPONSE' } : { outcome: 'REJECTED', code: this.simulate };
  }
  async publishFacebook(account: Account, post: Post): Promise<Published> {
    this.calls.push({ step: 'FACEBOOK', account: account.id, caption: post.caption });
    return this.refusal() ?? { outcome: 'PUBLISHED', id: 'mock_' + post.deliveryId, url: null };
  }
  async createContainer(account: Account, post: Post): Promise<Container> {
    this.calls.push({ step: 'CONTAINER', account: account.id, caption: post.caption });
    // An unclear answer matters only for the publishing step.
    const refusal = this.refusal();
    return refusal?.outcome === 'REJECTED' ? refusal : { outcome: 'CREATED', id: 'mock_' + post.deliveryId };
  }
  async containerState(account: Account): Promise<ContainerState> {
    this.calls.push({ step: 'STATUS', account: account.id });
    return this.simulate === 'PROCESSING' ? 'IN_PROGRESS' : this.simulate === 'UNSUPPORTED_MEDIA' ? 'ERROR' : 'FINISHED';
  }
  async publishContainer(account: Account, containerId: string): Promise<Published> {
    this.calls.push({ step: 'PUBLISH', account: account.id });
    return this.refusal() ?? { outcome: 'PUBLISHED', id: containerId, url: null };
  }
}
