import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, ConfirmModal, KpiCard, SlideOverDrawer } from '../components/ui';
import { Language6 } from './Discounts';
import { localTime, useDiscountList } from './discounts-api';
import { deliveries, dryRun, errorCode, mail, mailDetail, mailMetrics, mailPreview, mailStatus, mailVariables, prepared, recipient, stages, testResult,
  written, type Deliveries, type Mail, type MailDetail, type Written } from './email-api';
import { EventDate, EventSelect } from './EventSelect';
import { field, type Workspace } from './events';
import { audience, pageOf, template, useRefresh, useScoped, write } from './library-api';
import { Failure, Loading, Pager, Select, link } from './library-ui';
import { frame } from './preview-frame';

const stageTone = { DRAFT: 'neutral', PENDING_APPROVAL: 'warning', APPROVED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' } as const;
const mailErrors = ['APPROVAL_REQUIRED','PROMOTION_EXPIRED','RECIPIENTS_REQUIRED','EVENT_UNVERIFIED','EMAIL_DISABLED','STALE_REVISION'];
const dryRunDone = (row: Mail) => row.stage === 'APPROVED' && row.recipients > 0 && row.dryRunRecipients === row.recipients;

function MailFailure({ error }: { error: unknown }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const code = errorCode(error);
  return mailErrors.includes(code) ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{t('error.' + code)}</p> : <Failure error={error} />;
}
function Stage({ row }: { row: Mail }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  return <span className="inline-flex flex-wrap gap-2"><Badge variant={stageTone[row.stage]}>{t('stage.' + row.stage)}</Badge>
    {dryRunDone(row) && <Badge variant="info">{t('dryRunDone')}</Badge>}</span>;
}

// Read-only. The server reports only whether a value is present, never the value.
export function EmailStatus(props: Workspace) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const query = useScoped(props, 'emails/configuration', mailStatus);
  const data = query.data;
  const line = (key: string, text: string, good = false) => <div key={key} data-config={key} className="flex flex-wrap justify-between gap-2">
    <dt>{t('config.' + key)}</dt><dd className="m-0"><Badge variant={good ? 'info' : 'neutral'}>{text}</Badge></dd></div>;
  return <Card title={t('config.title')}><Loading query={query}>{data && <div className="space-y-3 text-sm">
    <p className="m-0">{t('config.help')}</p>
    <dl className="m-0 grid gap-x-8 gap-y-2 sm:grid-cols-2">
      {(['providerKey','providerAccount','senderAddress','senderName','replyTo','unsubscribe','webhook'] as const).map(key =>
        line(key, t(data.configured[key] ? 'config.present' : 'config.absent'), data.configured[key]))}
      {line('senderVerification', t('config.notChecked'))}
      {line('simulation', t(data.emailRequested && data.dryRun ? 'config.ready' : 'config.disabled'), data.emailRequested && data.dryRun)}
      {(['live'] as const).map(key => line(key, t('config.unavailable')))}
    </dl></div>}</Loading></Card>;
}

function Figures({ data }: { data: Deliveries }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const list = (group: 'dryRun' | 'live') => <div data-figures={group}><h3 className="text-sm font-semibold m-0 mb-1">{t('figures.' + group)}</h3><dl className="m-0">
    {Object.entries(deliveries.shape[group].parse(data[group])).map(([key, value]) => <div key={key} data-count={key} className="flex justify-between gap-3 py-1 border-b border-current/10">
      <dt>{t(group + '.' + key)}</dt><dd className="m-0 tabular-nums">{value}</dd></div>)}</dl></div>;
  return <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 text-sm">{list('dryRun')}{list('live')}</div>;
}

function Message({ owner, access, id, recipientId }: Workspace & { id: string; recipientId?: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const query = useScoped({ owner, access }, 'emails/' + id + '/preview', mailPreview, { recipientId });
  const out = query.data;
  return <Card title={l('safePreview')}><Loading query={query}>{out && <div role="region" aria-label={l('safePreview')} className="space-y-3 text-sm">
    <p className="m-0">{out.sample ? t('samplePerson') : t('previewFor', { email: out.to })}</p>
    {!!out.missing.length && <p role="alert" className="m-0">{l('missingValues')}: {out.missing.map(v => l('variable.' + v)).join(', ')}</p>}
    {out.warnings.map(w => <p key={w} role="alert" className="m-0">{l('warning.' + w)}</p>)}
    <p className="m-0 break-words"><strong>{l('subject')}:</strong> {out.subject}</p>
    <iframe title={l('htmlPreview')} sandbox="" referrerPolicy="no-referrer" className="w-full h-72 rounded-lg border border-current/20 bg-white" srcDoc={frame(out.html)} />
    <strong>{l('textBody')}</strong><pre className="m-0 whitespace-pre-wrap break-words font-sans rounded-lg border border-current/20 p-3">{out.text}</pre>
  </div>}</Loading></Card>;
}

function Recipients({ owner, access, row, show }: Workspace & { row: MailDetail; show: (id: string) => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [page, setPage] = useState(1);
  const query = useScoped({ owner, access }, 'emails/' + row.id + '/recipients', pageOf(recipient), { page });
  const reason = (code: string | null) => code ? ' · ' + t('code.' + code, { defaultValue: l(code, { defaultValue: t('code.OTHER') }) }) : '';
  return <Card title={t('recipients')}><div className="space-y-3 text-sm">
    <p className="m-0" data-eligible={row.eligibleNow} data-excluded={row.excludedNow}>{t('recipientsNow', { total: row.recipients, eligible: row.eligibleNow, excluded: row.excludedNow })}</p>
    <p className="m-0">{t('recipientsHelp')}</p>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noRecipients') : undefined}>
      <ul className="m-0 p-0 list-none divide-y divide-current/10">{query.data?.items.map(r => <li key={r.id} data-recipient className="py-2 flex flex-wrap justify-between gap-2">
        <span className="min-w-0 break-all">{r.displayName ?? l('noName')} · {r.email}
          {r.dryRun && <small className="block">{t('figures.dryRun')}: {t('delivery.' + r.dryRun.state)}{reason(r.dryRun.code)}</small>}
          {r.live && <small className="block">{t('figures.live')}: {t('delivery.' + r.live.state)}{reason(r.live.code)}</small>}</span>
        <span className="flex flex-wrap items-center gap-2"><Badge variant={r.outcome === 'ELIGIBLE' ? 'success' : 'warning'}>{l(r.outcome)}</Badge>
          <Button size="compact" onClick={() => show(r.id)}>{t('showPerson')}</Button></span></li>)}</ul></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} />
  </div></Card>;
}

type Links = { name: string; description: string; audienceId: string; eventId: string; promotionId: string };
const empty: Written = { language: 'en', subject: '', body: '', textBody: null };
const without = <T,>(items: readonly (readonly [string, T])[], current?: { id: string } | null) => items.filter(([id]) => id !== current?.id);

function Composer({ owner, access, row, done }: Workspace & { row?: MailDetail; done: (id: string) => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const refresh = useRefresh(access);
  const [links, setLinks] = useState<Links>({ name: row?.name ?? '', description: row?.description ?? '', audienceId: row?.audience?.id ?? '',
    eventId: row?.event?.id ?? '', promotionId: row?.promotion?.id ?? '' });
  const [occurrence, setOccurrence] = useState(row?.eventOccurrenceOn ?? null);
  const [source, setSource] = useState<'write' | 'template'>('write');
  const [templateId, setTemplate] = useState('');
  const [draft, setDraft] = useState<Written>(row ? written.parse(row.content) : empty);
  const [period, setPeriod] = useState('ACTIVE');
  const [pages, setPages] = useState({ audience: 1, offer: 1, template: 1 });
  const target = useRef<{ part: 'subject' | 'body' | 'textBody'; at: number }>({ part: 'body', at: draft.body.length });
  const audiences = useScoped({ owner, access }, 'audiences', pageOf(audience), { page: pages.audience });
  const templates = useScoped({ owner, access }, 'templates', pageOf(template), { page: pages.template, channel: 'EMAIL', status: 'ACTIVE' });
  const offers = useDiscountList({ owner, access }, { page: pages.offer, status: period });
  const save = useMutation({ retry: false, mutationFn: () => {
    const campaign = { name: links.name, description: links.description.trim() || null, audienceId: links.audienceId || null, eventId: links.eventId || null, eventOccurrenceOn: occurrence,
      promotionId: links.promotionId || null, ...(source === 'template' ? { templateId } : { content: { ...draft, textBody: draft.textBody || null } }) };
    return row ? write(owner, 'emails/' + row.id, mail, { revision: row.revision, updatedAt: row.updatedAt, campaign }, 'patch') : write(owner, 'emails', mail, campaign);
  }, onSuccess: async saved => { await refresh(); done(saved.id); } });
  const set = (key: keyof Links, value: string) => { save.reset(); setLinks({ ...links, [key]: value }); };
  // A linked record stays selectable even when it is on another page of its list.
  const pick = (key: 'audienceId' | 'promotionId', page: 'audience' | 'offer', label: string, none: string,
    current: { id: string; name: string } | null | undefined, items: readonly (readonly [string, string])[], total?: number) =>
    <div className="space-y-2 min-w-0"><Select label={label} value={links[key]} all={none} onChange={v => set(key, v)}
      options={[...(current ? [[current.id, current.name] as const] : []), ...without(items, current)]} />
      <Pager page={pages[page]} total={total} setPage={v => { setPages({ ...pages, [page]: v }); set(key, current?.id ?? ''); }} /></div>;
  const input = (part: 'subject' | 'body' | 'textBody', max: number, rows = 0) => {
    const props = { className: field, maxLength: max, value: draft[part] ?? '', name: part, required: part !== 'textBody',
      onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.currentTarget.selectionStart ?? 0 }; },
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.target.selectionStart ?? 0 }; setDraft({ ...draft, [part]: e.target.value }); } };
    return <label className="grid gap-1">{l(part)}{rows ? <textarea rows={rows} {...props} /> : <input {...props} />}</label>;
  };
  const insert = (variable: string) => {
    save.reset();
    const { part, at } = target.current;
    const value = draft[part] ?? '';
    const token = '{{' + variable + '}}';
    setDraft({ ...draft, [part]: value.slice(0, at) + token + value.slice(at) });
    target.current = { part, at: at + token.length };
  };
  return <form className="space-y-4 text-sm" onChange={() => save.reset()} onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <label className="grid gap-1">{t('name')}<input className={field} name="name" required maxLength={120} value={links.name} onChange={e => set('name', e.target.value)} /></label>
    <label className="grid gap-1">{l('description')}<input className={field} name="description" maxLength={1000} value={links.description} onChange={e => set('description', e.target.value)} /></label>
    {pick('audienceId', 'audience', t('audience'), t('noAudience'), row?.audience, (audiences.data?.items ?? []).map(a => [a.id, a.name]), audiences.data?.total)}
    <div className="grid gap-3 sm:grid-cols-2">
      <EventSelect owner={owner} access={access} label={t('event')} none={t('noEvent')} name={row?.event?.name} value={{ eventId: links.eventId, eventOccurrenceOn: occurrence }}
        onChange={v => { set('eventId', v.eventId); setOccurrence(v.eventOccurrenceOn); }} />
      <div className="space-y-2 min-w-0">{pick('promotionId', 'offer', t('offer'), t('noOffer'), row?.promotion, (offers.data?.items ?? []).map(o => [o.id, o.name]), offers.data?.total)}
        <Select label={t('offerPeriod')} value={period} options={[['ACTIVE', t('offerNow')], ['APPROVED', t('offerLater')]]}
          onChange={v => { setPeriod(v); setPages({ ...pages, offer: 1 }); set('promotionId', row?.promotion?.id ?? ''); }} /></div>
    </div>
    {[audiences, templates, offers].some(q => q.isError) && <p role="alert">{l('requestError')}</p>}
    <fieldset><legend className="font-semibold">{t('contentSource')}</legend><div className="flex flex-wrap gap-4 pt-2">{(['write','template'] as const).map(v =>
      <label key={v} className="flex gap-2"><input type="radio" name="source" checked={source === v} onChange={() => setSource(v)} />{t('source.' + v)}</label>)}</div></fieldset>
    {source === 'template' ? <div className="space-y-2"><Select label={t('template')} value={templateId} all={l('choose')} onChange={setTemplate}
      options={(templates.data?.items ?? []).map(v => [v.id, v.name + ' · ' + (v.language === 'hi' ? 'हिन्दी' : 'English')])} />
      <Pager page={pages.template} total={templates.data?.total} setPage={v => { setPages({ ...pages, template: v }); setTemplate(''); }} />
      <p className="m-0">{t('templateHelp')}</p></div> : <>
      <Select label={t('contentLanguage')} value={draft.language} options={[['en','English'],['hi','हिन्दी']]} onChange={v => setDraft({ ...draft, language: written.shape.language.parse(v) })} />
      {input('subject', 200)}{input('body', 20000, 8)}
      <p className="m-0">{l('htmlHelp')}</p>
      <fieldset><legend className="font-semibold">{l('insertVariable')}</legend><div className="flex flex-wrap gap-2 pt-2">
        {mailVariables.map(v => <Button key={v} type="button" size="compact" data-variable={v} onClick={() => insert(v)}>{l('variable.' + v)}</Button>)}</div></fieldset>
      {input('textBody', 20000, 4)}</>}
    <p className="m-0">{t('footerHelp')}</p>
    <Button type="submit" variant="primary" disabled={source === 'template' && !templateId} loading={save.isPending}>{t('save')}</Button>
    <MailFailure error={save.error} />
  </form>;
}

type Action = 'recipients' | 'submit' | 'cancel' | 'duplicate' | 'dry-run' | 'test';
function Details({ owner, access, id, edit, open }: Workspace & { id: string; edit: (row: MailDetail) => void; open: (id: string) => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const navigate = useNavigate();
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'emails/' + id, mailDetail);
  const status = useScoped({ owner, access }, 'emails/configuration', mailStatus);
  const [mode, setMode] = useState<'copy' | 'cancel' | 'submit'>();
  const [text, setText] = useState('');
  const [person, setPerson] = useState<string>();
  const row = query.data;
  const act = useMutation({ retry: false, mutationFn: async (action: Action) => {
    const path = 'emails/' + id + '/' + action;
    const version = { revision: row?.revision, updatedAt: row?.updatedAt };
    if (action === 'recipients') { const { recipients, counts } = await write(owner, path, prepared, version); return { note: t('prepared', { count: recipients, excluded: counts.excluded }) }; }
    if (action === 'dry-run') { const { processed } = await write(owner, path, dryRun, version); return { note: t('dryRunNote', { count: processed }) }; }
    if (action === 'test') { const out = await write(owner, path, testResult, {}); return { note: t(out.passed ? 'testPassed' : 'testFailed', { email: out.to }) + (out.senderConfigured ? '' : ' ' + t('sampleSender')) }; }
    if (action === 'duplicate') { const copy = await write(owner, path, mail, { name: text }); return { copy: copy.id }; }
    await write(owner, path, mail, action === 'cancel' ? { ...version, reason: text } : version);
    return { note: t(action === 'cancel' ? 'cancelled' : 'submitted') };
  }, onSettled: () => setMode(undefined), onSuccess: async out => { await refresh(); if (out.copy) open(out.copy); } });
  if (!row) return <Loading query={query} />;
  const simulate = !!status.data?.emailRequested && status.data.dryRun;
  const run = (action: Action, variant: 'primary' | 'secondary', disabled = false) =>
    <Button variant={variant} disabled={disabled || act.isPending} loading={act.isPending && act.variables === action} onClick={() => act.mutate(action)}>{t('action.' + action)}</Button>;
  const ask = (next: 'copy' | 'cancel') => { act.reset(); setText(''); setMode(next); };
  const { campaign, content } = row.approvals;
  return <div className="space-y-4 text-sm">
    <h2 className="text-xl font-semibold m-0 break-words">{row.name}</h2>
    <div className="flex flex-wrap gap-2"><Stage row={row} /><Badge>{m('revision')} {row.revision}</Badge><Badge>{row.content.language === 'hi' ? 'हिन्दी' : 'English'}</Badge></div>
    <p className="m-0" role="note">{t('stageHelp.' + row.stage)}</p>
    {row.description && <p className="m-0 break-words">{row.description}</p>}
    <dl className="grid gap-3 sm:grid-cols-3 m-0">{([['audience', row.audience?.name ?? t('noAudience')], ['event', <EventDate key="event" name={row.event?.name} on={row.eventOccurrenceOn} empty={t('noEvent')} />],
      ['offer', row.promotion ? row.promotion.name + (row.promotion.code ? ' · ' + row.promotion.code : '') : t('noOffer')]] as const).map(([key, value]) =>
      <div key={key}><dt className="font-semibold">{t(key)}</dt><dd className="m-0 break-words">{value}</dd></div>)}</dl>
    <div className="flex flex-wrap gap-2">
      {row.stage === 'DRAFT' && <><Button onClick={() => edit(row)}>{m('edit')}</Button>{run('recipients', 'secondary', !row.audience)}
        <Button variant="primary" disabled={!row.recipients || act.isPending} onClick={() => { act.reset(); setMode('submit'); }}>{m('submitApproval')}</Button></>}
      {row.stage === 'PENDING_APPROVAL' && <Button onClick={() => navigate(access.base + '/approvals')}>{t('openApprovals')}</Button>}
      {row.stage === 'APPROVED' && run('dry-run', 'primary', !simulate)}
      {row.stage !== 'CANCELLED' && run('test', 'secondary', !simulate)}
      <Button onClick={() => ask('copy')}>{l('duplicate')}</Button>
      {['DRAFT','PENDING_APPROVAL','APPROVED'].includes(row.stage) && <Button variant="destructive" onClick={() => ask('cancel')}>{t('action.cancel')}</Button>}
    </div>
    {status.data && !simulate && <p className="m-0">{t('simulationOff')}</p>}
    {(mode === 'copy' || mode === 'cancel') && <form className="grid gap-3 rounded-lg border border-current/20 p-3" onSubmit={e => { e.preventDefault(); act.mutate(mode === 'copy' ? 'duplicate' : 'cancel'); }}>
      <label className="grid gap-1">{mode === 'copy' ? l('copyName') : t('cancelReason')}<input className={field} required maxLength={mode === 'copy' ? 120 : 500} value={text} onChange={e => setText(e.target.value)} /></label>
      {mode === 'cancel' && <p className="m-0">{t('cancelHelp')}</p>}
      <div className="flex gap-2"><Button type="submit" variant={mode === 'copy' ? 'primary' : 'destructive'} loading={act.isPending}>{mode === 'copy' ? l('saveCopy') : t('action.cancel')}</Button>
        <Button type="button" onClick={() => setMode(undefined)}>{t('close')}</Button></div></form>}
    <MailFailure error={act.error} />
    {act.data?.note && <p role="status" className="m-0">{act.data.note}</p>}
    {row.cancellationReason && <p className="m-0 break-words">{t('cancelReason')}: {row.cancellationReason}</p>}
    {(campaign || content) && <Card title={m('approvals')}><ul className="m-0 p-0 list-none space-y-2">{([['campaign', campaign], ['content', content]] as const).map(([key, v]) => v &&
      <li key={key} data-approval={key}><strong>{m(key)}</strong>: {m(v.status)}{v.reviewedAt && ' · ' + localTime(v.reviewedAt, i18n.language)}{v.comments && <span className="break-words"> · {v.comments}</span>}</li>)}</ul></Card>}
    {!!(row.dryRunRecipients || row.stage === 'APPROVED') && <Card title={t('results')}><Figures data={row.deliveries} /><p className="m-0 mt-3 text-sm">{t('figuresHelp')}</p></Card>}
    <Card title={t('liveTitle')}><div className="space-y-3"><p className="m-0">{t('liveHelp')}</p>
      <div className="flex flex-wrap gap-2"><Button disabled>{t('liveSend')}</Button><Button disabled={row.stage !== 'APPROVED'} onClick={() => navigate(access.base + '/campaigns?campaign=' + row.id)}>{t('schedule')}</Button></div></div></Card>
    <Recipients owner={owner} access={access} row={row} show={setPerson} />
    {person && <Button size="compact" onClick={() => setPerson(undefined)}>{t('showSample')}</Button>}
    <Message key={person ?? ''} owner={owner} access={access} id={id} recipientId={person} />
    <ConfirmModal open={mode === 'submit'} title={m('submitApproval')} description={t('submitHelp', { count: row.recipients })} confirmLabel={m('confirmAction')}
      cancelLabel={m('cancel')} loading={act.isPending} onCancel={() => setMode(undefined)} onConfirm={() => act.mutate('submit')} />
  </div>;
}

function MailDrawer({ owner, access, first, close }: Workspace & { first?: string; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const [id, setId] = useState(first);
  const [editing, setEditing] = useState<MailDetail>();
  return <SlideOverDrawer open width={800} title={t(editing ? 'editMail' : id ? 'details' : 'newMail')} onClose={close}>
    {editing || !id ? <Composer owner={owner} access={access} row={editing} done={saved => { setEditing(undefined); setId(saved); }} /> :
      <Details key={id} owner={owner} access={access} id={id} edit={setEditing} open={setId} />}
  </SlideOverDrawer>;
}

function Metrics(props: Workspace) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const query = useScoped(props, 'emails/metrics', mailMetrics);
  const data = query.data;
  return <Card title={t('metrics.title')}><Loading query={query}>{data && <div className="space-y-4">
    <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">{(['campaigns','recipients','eligible','excluded','suppressed','unsubscribed'] as const).map(key =>
      <KpiCard key={key} label={t('metrics.' + key)} value={data[key]} />)}</div>
    <Figures data={data.deliveries} /><p className="m-0 text-sm">{t('figuresHelp')}</p></div>}</Loading></Card>;
}

export function Emails({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.mail' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const [page, setPage] = useState(1);
  const [searchParams] = useSearchParams();
  const [selected, setSelected] = useState<{ id?: string } | undefined>(() => {
    const draft = searchParams.get('draft');
    return draft && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(draft) ? { id: draft } : undefined;
  });
  const query = useScoped({ owner, access }, 'emails', pageOf(mail), { page, search: search.trim() || undefined, stage: stage || undefined });
  return <div className="space-y-4">
    <Metrics owner={owner} access={access} />
    <Card><div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3"><Language6 /><Button variant="primary" onClick={() => setSelected({})}>{t('newMail')}</Button></div>
      <div className="flex flex-wrap items-end gap-3"><input className={field} aria-label={t('search')} placeholder={t('search')} maxLength={80} value={search}
        onChange={e => { setSearch(e.target.value); setPage(1); }} />
        <Select label={l('status')} value={stage} all={l('all')} options={stages.map(v => [v, t('stage.' + v)])} onChange={v => { setStage(v); setPage(1); }} /></div>
      <Loading query={query} empty={query.data && !query.data.items.length ? t('none') : undefined}>
        <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
          {[t('name'), l('status'), t('audience'), t('recipients'), l('updated')].map(key => <th className="p-3" key={key}>{key}</th>)}</tr></thead>
          <tbody>{query.data?.items.map(row => <tr key={row.id} className="border-b border-current/10">
            <td className="p-3"><button type="button" className={link} onClick={() => setSelected({ id: row.id })}>{row.name}</button></td>
            <td className="p-3"><Stage row={row} /></td><td className="p-3">{row.audience?.name ?? '—'}</td><td className="p-3">{row.recipients}</td>
            <td className="p-3 whitespace-nowrap">{localTime(row.updatedAt, i18n.language)}</td></tr>)}</tbody></table></div></Loading>
      <Pager page={page} total={query.data?.total} setPage={setPage} />
    </div></Card>
    <EmailStatus owner={owner} access={access} />
    {selected && <MailDrawer owner={owner} access={access} first={selected.id} close={() => setSelected(undefined)} />}
  </div>;
}
