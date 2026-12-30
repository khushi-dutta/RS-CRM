import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, ConfirmModal, KpiCard, SlideOverDrawer } from '../components/ui';
import { Language6 } from './Discounts';
import { localTime, useDiscountList } from './discounts-api';
import { stages } from './email-api';
import { EventDate, EventSelect } from './EventSelect';
import { field, type Workspace } from './events';
import { pageOf, template, useRefresh, useScoped, variables, write } from './library-api';
import { Loading, Pager, Select, link } from './library-ui';
import { Picture, PostPreview } from './PostPreview';
import { AccountState, Accounts, SocialFailure, SocialStatus } from './SocialAccounts';
import { accountList, dryRun, manualState, media, metrics, platformName, platforms, post, simulations, socialStatus, uploadImage, usable, type Media, type Platform, type SocialPost } from './social-api';

const stageTone = { DRAFT: 'neutral', PENDING_APPROVAL: 'warning', APPROVED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' } as const;
const names = variables.filter(v => v !== 'customerName');

function Stage({ row }: { row: SocialPost }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  return <span className="inline-flex flex-wrap gap-2"><Badge variant={stageTone[row.stage]}>{t('stage.' + row.stage)}</Badge>
    {row.dryRun?.state === 'DRY_RUN_PASSED' && <Badge variant="info">{t('delivery.DRY_RUN_PASSED')}</Badge>}</span>;
}

function MediaPicker({ owner, access, platform, value, choose }: Workspace & { platform: Platform; value: string; choose: (id: string) => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const refresh = useRefresh(access);
  const [page, setPage] = useState(1);
  const [alt, setAlt] = useState('');
  const [file, setFile] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const query = useScoped({ owner, access }, 'social/media', pageOf(media), { page });
  const add = useMutation({ retry: false, mutationFn: () => uploadImage(owner, file!, alt), onSuccess: async saved => {
    choose(saved.id); setFile(undefined); setAlt(''); setPage(1); if (input.current) input.current.value = ''; await refresh(); } });
  const about = (m: Media) => m.width + ' × ' + m.height + ' · ' + (m.mimeType === 'image/png' ? 'PNG' : 'JPEG') + ' · ' + Math.max(1, Math.round(m.sizeBytes / 1024)) + ' KB';
  return <fieldset className="space-y-3 min-w-0 rounded-lg border border-current/20 p-3"><legend className="font-semibold px-1">{t('image')}</legend>
    <p className="m-0">{t('imageHelp.' + platform)}</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 min-w-0">{t('file')}<input ref={input} type="file" accept="image/jpeg,image/png" className={field + ' w-full'} onChange={e => { add.reset(); setFile(e.target.files?.[0]); }} /></label>
      <label className="grid gap-1 min-w-0">{t('altText')}<input className={field + ' w-full'} maxLength={1000} value={alt} onChange={e => setAlt(e.target.value)} /></label></div>
    <Button type="button" disabled={!file} loading={add.isPending} onClick={() => add.mutate()}>{t('upload')}</Button>
    <SocialFailure error={add.error} />
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noMedia') : undefined}>
      <div role="radiogroup" aria-label={t('image')} className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {query.data?.items.map(m => { const [problem] = m.problems[platform]; return <label key={m.id} data-media={m.id} className={'block min-w-0 overflow-hidden rounded-lg border cursor-pointer ' + (value === m.id ? 'border-blue-600 ring-2 ring-blue-600' : 'border-current/20')}>
          <span className="block h-24 overflow-hidden bg-gray-100"><Picture owner={owner} access={access} id={m.id} alt={m.altText ?? m.filename} className="block w-full h-24 object-cover" /></span>
          <span className="flex items-start gap-2 p-2 text-xs"><input type="radio" name="media" checked={value === m.id} onChange={() => choose(m.id)} /><span className="min-w-0 break-words">{m.filename}<small className="block">{about(m)}</small>
            {problem && <small className="block text-amber-800 dark:text-amber-300">{t('reason.' + problem)}</small>}</span></span></label>; })}</div></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} />
    {value && <Button type="button" size="compact" onClick={() => choose('')}>{t('removeImage')}</Button>}
  </fieldset>;
}

type Form = { name: string; description: string; platform: Platform; accountId: string; language: 'en' | 'hi'; caption: string; hashtags: string; callToAction: string; eventId: string; eventOccurrenceOn: string | null; promotionId: string; mediaId: string };
const tags = (value: string) => [...new Set(value.split(/[\s,]+/).filter(Boolean).map(v => v.startsWith('#') ? v : '#' + v))];
const without = <T,>(items: readonly (readonly [string, T])[], current?: { id: string } | null) => items.filter(([id]) => id !== current?.id);

function Composer({ owner, access, row, done }: Workspace & { row?: SocialPost; done: (id: string) => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const refresh = useRefresh(access);
  const [form, setForm] = useState<Form>({ name: row?.name ?? '', description: row?.description ?? '', platform: row?.platform ?? 'FACEBOOK', accountId: row?.account?.id ?? '', language: row?.content.language ?? 'en',
    caption: row?.content.caption ?? '', hashtags: row?.content.hashtags.join(' ') ?? '', callToAction: row?.content.callToAction ?? '', eventId: row?.event?.id ?? '', eventOccurrenceOn: row?.eventOccurrenceOn ?? null, promotionId: row?.promotion?.id ?? '', mediaId: row?.media?.id ?? '' });
  const [templateId, setTemplate] = useState('');
  const [period, setPeriod] = useState('ACTIVE');
  const [pages, setPages] = useState({ offer: 1, template: 1 });
  const target = useRef<{ part: 'caption' | 'callToAction'; at: number }>({ part: 'caption', at: form.caption.length });
  const accounts = useScoped({ owner, access }, 'social/accounts', accountList);
  const templates = useScoped({ owner, access }, 'templates', pageOf(template), { page: pages.template, channel: form.platform, status: 'ACTIVE' });
  const offers = useDiscountList({ owner, access }, { page: pages.offer, status: period });
  const save = useMutation({ retry: false, mutationFn: () => {
    const body = { ...form, description: form.description.trim() || null, accountId: form.accountId || null, hashtags: tags(form.hashtags), callToAction: form.callToAction.trim() || null,
      eventId: form.eventId || null, promotionId: form.promotionId || null, mediaId: form.mediaId || null };
    return row ? write(owner, 'social/posts/' + row.id, post, { revision: row.revision, updatedAt: row.updatedAt, post: body }, 'patch') : write(owner, 'social/posts', post, body);
  }, onSuccess: async saved => { await refresh(); done(saved.id); } });
  const set = (values: Partial<Form>) => { save.reset(); setForm(old => ({ ...old, ...values })); };
  const copy = () => {
    const from = templates.data?.items.find(v => v.id === templateId);
    if (from) set({ caption: from.body, language: from.language, hashtags: from.hashtags.join(' '), callToAction: from.ctaText ? from.ctaText + (from.ctaUrl ? ': ' + from.ctaUrl : '') : '' });
  };
  const insert = (variable: string) => {
    const { part, at } = target.current;
    const token = '{{' + variable + '}}';
    set({ [part]: form[part].slice(0, at) + token + form[part].slice(at) });
    target.current = { part, at: at + token.length };
  };
  const words = (part: 'caption' | 'callToAction') => ({ name: part, className: field, value: form[part],
    onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.currentTarget.selectionStart ?? 0 }; },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.target.selectionStart ?? 0 }; set({ [part]: e.target.value }); } });
  const choices = (accounts.data?.items ?? []).filter(a => a.platform === form.platform && (usable(a) || a.id === row?.account?.id));
  const limit = form.platform === 'INSTAGRAM' ? 2200 : 5000;
  return <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <label className="grid gap-1">{t('name')}<input className={field} name="name" required maxLength={120} value={form.name} onChange={e => set({ name: e.target.value })} /></label>
    <label className="grid gap-1">{l('description')}<input className={field} name="description" maxLength={1000} value={form.description} onChange={e => set({ description: e.target.value })} /></label>
    <div className="grid gap-3 sm:grid-cols-3">
      <Select label={t('platform')} value={form.platform} options={platforms.map(v => [v, platformName[v]])} onChange={v => { setTemplate(''); set({ platform: post.shape.platform.parse(v), accountId: '' }); }} />
      <Select label={t('account')} value={form.accountId} all={t('noAccount')} onChange={v => set({ accountId: v })} options={choices.map(a => [a.id, a.displayName + (a.synthetic ? ' · ' + t('synthetic') : '')])} />
      <Select label={t('contentLanguage')} value={form.language} options={[['en','English'],['hi','हिन्दी']]} onChange={v => set({ language: post.shape.content.shape.language.parse(v) })} /></div>
    {accounts.data && !choices.length && <p className="m-0">{t('connectFirst')}</p>}
    <div className="flex flex-wrap items-end gap-3"><Select label={m('template')} value={templateId} all={l('choose')} onChange={setTemplate}
      options={(templates.data?.items ?? []).map(v => [v.id, v.name + ' · ' + (v.language === 'hi' ? 'हिन्दी' : 'English')])} />
      <Button type="button" disabled={!templateId} onClick={copy}>{t('useTemplate')}</Button>
      <Pager page={pages.template} total={templates.data?.total} setPage={v => { setPages({ ...pages, template: v }); setTemplate(''); }} /></div>
    <p className="m-0">{t('templateHelp')}</p>
    <label className="grid gap-1">{t('caption')}<textarea rows={7} required maxLength={limit} {...words('caption')} /><small aria-live="polite">{form.caption.length} / {limit}</small></label>
    <fieldset><legend className="font-semibold">{l('insertVariable')}</legend><div className="flex flex-wrap gap-2 pt-2">
      {names.map(v => <Button key={v} type="button" size="compact" data-variable={v} onClick={() => insert(v)}>{l('variable.' + v)}</Button>)}</div></fieldset>
    <label className="grid gap-1">{t('callToAction')}<input maxLength={300} {...words('callToAction')} /></label>
    <label className="grid gap-1">{l('hashtags')}<input className={field} name="hashtags" maxLength={1500} placeholder="#solar #सौर" value={form.hashtags} onChange={e => set({ hashtags: e.target.value })} /></label>
    <div className="grid gap-3 sm:grid-cols-2">
      <EventSelect owner={owner} access={access} label={m('event')} none={m('noEvent')} name={row?.event?.name} value={form} onChange={v => set(v)} />
      <div className="space-y-2 min-w-0"><Select label={m('offer')} value={form.promotionId} all={m('noOffer')} onChange={v => set({ promotionId: v })}
        options={[...(row?.promotion ? [[row.promotion.id, row.promotion.name] as const] : []), ...without((offers.data?.items ?? []).map(o => [o.id, o.name] as const), row?.promotion)]} />
        <Pager page={pages.offer} total={offers.data?.total} setPage={v => { setPages({ ...pages, offer: v }); set({ promotionId: row?.promotion?.id ?? '' }); }} />
        <Select label={m('offerPeriod')} value={period} options={[['ACTIVE', m('offerNow')], ['APPROVED', m('offerLater')]]} onChange={v => { setPeriod(v); setPages({ ...pages, offer: 1 }); set({ promotionId: row?.promotion?.id ?? '' }); }} /></div></div>
    {[accounts, templates, offers].some(q => q.isError) && <p role="alert">{l('requestError')}</p>}
    <MediaPicker owner={owner} access={access} platform={form.platform} value={form.mediaId} choose={v => set({ mediaId: v })} />
    <Button type="submit" variant="primary" loading={save.isPending}>{m('save')}</Button>
    <SocialFailure error={save.error} />
  </form>;
}

function Result({ kind, value }: { kind: 'dryRun' | 'live'; value: SocialPost['dryRun'] }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  return <div data-result={kind}><h3 className="text-sm font-semibold m-0 mb-1">{t('figures.' + kind)}</h3>{!value ? <p className="m-0">{t('noAttempt')}</p> : <>
    <p className="m-0"><Badge variant={value.state === 'DRY_RUN_PASSED' ? 'info' : value.state === 'PUBLISHED' ? 'success' : ['FAILED','UNCERTAIN'].includes(value.state) ? 'warning' : 'neutral'}>{kind === 'live' && value.state === 'PUBLISHED' ? t('pilot.reported') : t('delivery.' + value.state)}</Badge> {localTime(value.at, i18n.language)}</p>
    {value.code && <p className="m-0 mt-1">{t('code.' + value.code, { defaultValue: t('code.REJECTED') })}</p>}
    {kind === 'live' && value.state === 'UNCERTAIN' && <p className="m-0 mt-1">{t('uncertainHelp')}</p>}
    {kind === 'live' && value.url && <a href={value.url} target="_blank" rel="noopener noreferrer">{t('openPost')}</a>}</>}</div>;
}

type Action = 'submit' | 'cancel' | 'duplicate' | 'dry-run';
function Details({ owner, access, id, edit, open }: Workspace & { id: string; edit: (row: SocialPost) => void; open: (id: string) => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const navigate = useNavigate();
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'social/posts/' + id, post);
  const status = useScoped({ owner, access }, 'social/configuration', socialStatus).data;
  const [mode, setMode] = useState<'copy' | 'cancel' | 'submit'>();
  const [confirm, setConfirm] = useState<SocialPost>();
  const [text, setText] = useState('');
  const [simulation, setSimulation] = useState<string>('SUCCESS');
  const manual = useScoped({ owner, access }, 'social/posts/' + id + '/manual', manualState);
  const publish = useMutation({ retry: false, mutationFn: (selected: SocialPost) => write(owner, 'social/posts/' + id + '/manual', post, {
    revision: selected.revision, updatedAt: selected.updatedAt, confirmed: true, contentId: selected.content.id,
    contentRevision: selected.content.revision, accountId: selected.account?.id, mediaId: selected.media?.id ?? null,
  }), onSettled: async () => { setConfirm(undefined); await refresh(); } });
  const reconcile = useMutation({ retry: false, mutationFn: () => write(owner, 'social/posts/' + id + '/manual/reconcile', post, {}), onSettled: refresh });
  const row = query.data;
  const act = useMutation({ retry: false, mutationFn: async (action: Action) => {
    const path = 'social/posts/' + id + '/' + action;
    const version = { revision: row?.revision, updatedAt: row?.updatedAt };
    if (action === 'dry-run') { const out = await write(owner, path, dryRun, { ...version, simulate: simulation }); return { note: t('dryRunNote.' + (out.post.dryRun?.state ?? 'PROCESSING')) }; }
    if (action === 'duplicate') return { copy: (await write(owner, path, post, { name: text })).id };
    await write(owner, path, post, action === 'cancel' ? { ...version, reason: text } : version);
    return { note: t(action === 'cancel' ? 'cancelled' : 'submitted') };
  }, onSettled: () => setMode(undefined), onSuccess: async out => { await refresh(); if (out.copy) open(out.copy); } });
  if (!row) return <Loading query={query} />;
  const simulate = !!status?.socialRequested && status.dryRun;
  const waiting = row.dryRun?.state === 'PROCESSING';
  const ask = (next: 'copy' | 'cancel') => { act.reset(); setText(''); setMode(next); };
  const { campaign, content } = row.approvals;
  return <div className="space-y-4 text-sm">
    <h2 className="text-xl font-semibold m-0 break-words">{row.name}</h2>
    <div className="flex flex-wrap gap-2"><Stage row={row} /><Badge>{platformName[row.platform]}</Badge><Badge>{m('revision')} {row.content.revision}</Badge><Badge>{row.content.language === 'hi' ? 'हिन्दी' : 'English'}</Badge></div>
    <p className="m-0" role="note">{t('stageHelp.' + row.stage)}</p>
    {row.description && <p className="m-0 break-words">{row.description}</p>}
    <dl className="grid gap-3 sm:grid-cols-3 m-0"><div><dt className="font-semibold">{t('account')}</dt><dd className="m-0 break-words" data-destination>{row.account ? <>{row.account.displayName} <AccountState row={row.account} /></> : t('noAccount')}</dd></div>
      {([['event', <EventDate key="event" name={row.event?.name} on={row.eventOccurrenceOn} empty={m('mail.noEvent')} />], ['offer', row.promotion ? row.promotion.name + (row.promotion.code ? ' · ' + row.promotion.code : '') : m('mail.noOffer')]] as const).map(([key, value]) =>
        <div key={key}><dt className="font-semibold">{m('mail.' + key)}</dt><dd className="m-0 break-words">{value}</dd></div>)}</dl>
    <div className="flex flex-wrap gap-2">
      {row.stage === 'DRAFT' && <><Button onClick={() => edit(row)}>{m('edit')}</Button><Button variant="primary" disabled={!row.account || act.isPending} onClick={() => { act.reset(); setMode('submit'); }}>{m('submitApproval')}</Button></>}
      {row.stage === 'PENDING_APPROVAL' && <Button onClick={() => navigate(access.base + '/approvals')}>{m('mail.openApprovals')}</Button>}
      {row.stage === 'APPROVED' && <Button onClick={() => navigate(access.base + '/campaigns?campaign=' + row.id)}>{m('mail.schedule')}</Button>}
      <Button onClick={() => ask('copy')}>{l('duplicate')}</Button>
      {['DRAFT','PENDING_APPROVAL','APPROVED'].includes(row.stage) && <Button variant="destructive" onClick={() => ask('cancel')}>{t('cancelPost')}</Button>}</div>
    {(mode === 'copy' || mode === 'cancel') && <form className="grid gap-3 rounded-lg border border-current/20 p-3" onSubmit={e => { e.preventDefault(); act.mutate(mode === 'copy' ? 'duplicate' : 'cancel'); }}>
      <label className="grid gap-1">{mode === 'copy' ? l('copyName') : m('mail.cancelReason')}<input className={field} required maxLength={mode === 'copy' ? 120 : 500} value={text} onChange={e => setText(e.target.value)} /></label>
      {mode === 'cancel' && <p className="m-0">{t('cancelHelp')}</p>}
      <div className="flex gap-2"><Button type="submit" variant={mode === 'copy' ? 'primary' : 'destructive'} loading={act.isPending}>{mode === 'copy' ? l('saveCopy') : t('cancelPost')}</Button><Button type="button" onClick={() => setMode(undefined)}>{t('close')}</Button></div></form>}
    {row.stage === 'APPROVED' && <Card title={t('dryRunTitle')}><div className="space-y-3"><p className="m-0">{t('dryRunHelp')}</p>
      {(!row.dryRun || waiting) && <div className="flex flex-wrap items-end gap-3"><Select label={t('simulate')} value={simulation} disabled={!simulate} options={simulations.filter(v => v !== 'PROCESSING' || row.platform === 'INSTAGRAM').map(v => [v, t('simulation.' + v)])} onChange={setSimulation} />
        <Button variant="primary" disabled={!simulate || act.isPending} loading={act.isPending && act.variables === 'dry-run'} onClick={() => act.mutate('dry-run')}>{t(waiting ? 'checkAgain' : 'startDryRun')}</Button></div>}
      {status && !simulate && <p className="m-0">{t('simulationOff')}</p>}</div></Card>}
    <SocialFailure error={act.error} />
    {act.data?.note && <p role="status" className="m-0">{act.data.note}</p>}
    {row.cancellationReason && <p className="m-0 break-words">{m('mail.cancelReason')}: {row.cancellationReason}</p>}
    {(row.stage === 'APPROVED' || row.dryRun || row.live) && <Card title={m('mail.results')}><div className="grid gap-4 sm:grid-cols-2"><Result kind="dryRun" value={row.dryRun} /><Result kind="live" value={row.live} /></div></Card>}
    {(campaign || content) && <Card title={m('approvals')}><ul className="m-0 p-0 list-none space-y-2">{([['campaign', campaign], ['content', content]] as const).map(([key, v]) => v &&
      <li key={key} data-approval={key}><strong>{m(key)}</strong>: {m(v.status)}{v.reviewedAt && ' · ' + localTime(v.reviewedAt, i18n.language)}{v.comments && <span className="break-words"> · {v.comments}</span>}</li>)}</ul></Card>}
    <PostPreview owner={owner} access={access} id={id} />
    <Card title={t('liveTitle')}><div className="space-y-3">
      <p className="m-0">{t('pilot.' + (manual.data?.reason ?? 'CHECKING'), { defaultValue: t('pilot.UNAVAILABLE') })}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!manual.data?.eligible || manual.isFetching || publish.isPending} onClick={() => setConfirm(row)}>{t('publish')}</Button>
        {manual.data?.canReconcile && <Button loading={reconcile.isPending} onClick={() => reconcile.mutate()}>{t('pilot.reconcile')}</Button>}
      </div>
      <SocialFailure error={publish.error ?? reconcile.error} />
    </div></Card>
    <ConfirmModal open={!!confirm} title={t('pilot.confirmTitle')} confirmLabel={t('publish')} cancelLabel={m('cancel')} loading={publish.isPending}
      description={confirm && <div className="space-y-2 break-words">
        <strong className="block">{platformName[confirm.platform]} · {confirm.account?.displayName} · {confirm.account?.providerAccountId}</strong>
        <span className="block whitespace-pre-wrap">{[confirm.content.caption, confirm.content.callToAction, confirm.content.hashtags.join(' ')].filter(Boolean).join('\n\n')}</span>
        {confirm.media && <div>{confirm.media.filename}<Picture owner={owner} access={access} id={confirm.media.id} alt={confirm.media.altText ?? confirm.media.filename} className="max-h-40 max-w-full object-contain" /></div>}
      </div>}
      onCancel={() => setConfirm(undefined)} onConfirm={() => { if (confirm) publish.mutate(confirm); }} />
    <ConfirmModal open={mode === 'submit'} title={m('submitApproval')} description={t('submitHelp')} confirmLabel={m('confirmAction')} cancelLabel={m('cancel')} loading={act.isPending}
      onCancel={() => setMode(undefined)} onConfirm={() => act.mutate('submit')} />
  </div>;
}

function PostDrawer({ owner, access, first, close }: Workspace & { first?: string; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const [id, setId] = useState(first);
  const [editing, setEditing] = useState<SocialPost>();
  return <SlideOverDrawer open width={800} title={t(editing ? 'editPost' : id ? 'details' : 'newPost')} onClose={close}>
    {editing || !id ? <Composer owner={owner} access={access} row={editing} done={saved => { setEditing(undefined); setId(saved); }} /> :
      <Details key={id} owner={owner} access={access} id={id} edit={setEditing} open={setId} />}
  </SlideOverDrawer>;
}

function Metrics(props: Workspace) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const query = useScoped(props, 'social/posts/metrics', metrics);
  const data = query.data;
  const list = (kind: 'dryRun' | 'live', values: Record<string, number>) => <div data-figures={kind}><h3 className="text-sm font-semibold m-0 mb-1">{t('figures.' + kind)}</h3><dl className="m-0">
    {Object.entries(values).map(([key, value]) => <div key={key} data-count={key} className="flex justify-between gap-3 py-1 border-b border-current/10"><dt>{t('count.' + key)}</dt><dd className="m-0 tabular-nums">{value}</dd></div>)}</dl></div>;
  return <Card title={t('metrics')}><Loading query={query}>{data && <div className="space-y-4 text-sm">
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">{(['drafts','pending','approved'] as const).map(key => <KpiCard key={key} label={t('count.' + key)} value={data[key]} />)}</div>
    <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{list('dryRun', data.dryRun)}{list('live', data.live)}</div><p className="m-0">{t('figuresHelp')}</p></div>}</Loading></Card>;
}

export function SocialPosts({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const [platform, setPlatform] = useState('');
  const [page, setPage] = useState(1);
  const [searchParams] = useSearchParams();
  const [selected, setSelected] = useState<{ id?: string } | undefined>(() => {
    const draft = searchParams.get('draft');
    return draft && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draft) ? { id: draft } : undefined;
  });
  const status = useScoped({ owner, access }, 'social/configuration', socialStatus).data;
  const query = useScoped({ owner, access }, 'social/posts', pageOf(post), { page, search: search.trim() || undefined, stage: stage || undefined, platform: platform || undefined });
  return <div className="space-y-4">
    <p role="note" className="m-0 rounded-lg border border-current/20 p-3 text-sm">
      {t('pilot.' + (status?.liveState === 'READY' && !status.liveAvailable ? 'PERMISSION_DENIED' : status?.liveState ?? 'CHECKING'))}
    </p>
    <Metrics owner={owner} access={access} />
    <Card><div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3"><Language6 /><Button variant="primary" onClick={() => setSelected({})}>{t('newPost')}</Button></div>
      <div className="flex flex-wrap items-end gap-3"><input className={field} aria-label={t('search')} placeholder={t('search')} maxLength={80} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        <Select label={l('status')} value={stage} all={l('all')} options={stages.map(v => [v, t('stage.' + v)])} onChange={v => { setStage(v); setPage(1); }} />
        <Select label={t('platform')} value={platform} all={l('all')} options={platforms.map(v => [v, platformName[v]])} onChange={v => { setPlatform(v); setPage(1); }} /></div>
      <Loading query={query} empty={query.data && !query.data.items.length ? t('none') : undefined}>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
          {[t('name'), t('platform'), l('status'), t('account'), l('updated')].map(key => <th className="p-3" key={key}>{key}</th>)}</tr></thead>
          <tbody>{query.data?.items.map(row => <tr key={row.id} className="border-b border-current/10">
            <td className="p-3"><button type="button" className={link} onClick={() => setSelected({ id: row.id })}>{row.name}</button></td>
            <td className="p-3">{platformName[row.platform]}</td><td className="p-3"><Stage row={row} /></td><td className="p-3">{row.account?.displayName ?? '—'}</td>
            <td className="p-3 whitespace-nowrap">{localTime(row.updatedAt, i18n.language)}</td></tr>)}</tbody></table></div></Loading>
      <Pager page={page} total={query.data?.total} setPage={setPage} /></div></Card>
    <Accounts owner={owner} access={access} />
    <SocialStatus owner={owner} access={access} />
    {selected && <PostDrawer owner={owner} access={access} first={selected.id} close={() => setSelected(undefined)} />}
  </div>;
}
