import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import DOMPurify from 'dompurify';
import { Badge, Button, Card, ConfirmModal, SlideOverDrawer } from '../components/ui';
import { Language6 } from './Discounts';
import { localTime, useDiscountList } from './discounts-api';
import { field, useEvents, type Workspace } from './events';
import { channels, content, pageOf, template, templateCategories, templateDetail, templatePreview, useRefresh, useScoped, variables, write,
  type Content, type Template } from './library-api';
import { Failure, Loading, Pager, Select, link } from './library-ui';

const languages = [['en','English'],['hi','हिन्दी']] as const;
// Three independent barriers: sanitized markup without any attribute, a sandbox without scripts,
// and a policy that refuses every network request.
const frame = (html: string) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>body{font:15px/1.5 system-ui,sans-serif;color:#1d1d1f;background:#fff;margin:16px;overflow-wrap:anywhere}a{color:#0062c4;text-decoration:underline}</style>` +
  DOMPurify.sanitize(html, { ALLOWED_TAGS: ['p','h1','h2','h3','strong','em','u','ul','ol','li','blockquote','br','hr','a'], ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false });

function Preview({ owner, access, draft }: Workspace & { draft: Content }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [eventId, setEvent] = useState('');
  const [promotionId, setPromotion] = useState('');
  const [eventPage, setEventPage] = useState(1);
  const [offerPage, setOfferPage] = useState(1);
  const events = useEvents({ owner, access }, 'events/upcoming', { limit: 20, page: eventPage });
  const offers = useDiscountList({ owner, access }, { page: offerPage });
  const run = useMutation({ retry: false, mutationFn: () => write(owner, 'templates/preview', templatePreview,
    { template: content.parse(draft), eventId: eventId || null, promotionId: promotionId || null }) });
  const out = run.data;
  const names = (list: string[]) => list.map(v => t('variable.' + v)).join(', ');
  return <Card title={t('safePreview')}><div className="space-y-3 text-sm">
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><Select label={t('previewEvent')} value={eventId} all={t('sampleData')} onChange={v => { setEvent(v); run.reset(); }}
        options={[...new Map(events.data?.items.map(e => [e.id, e.name + ' · ' + e.on] as const))]} />
        <Pager page={eventPage} total={events.data?.total} setPage={v => { setEventPage(v); setEvent(''); run.reset(); }} /></div>
      <div className="space-y-2"><Select label={t('previewOffer')} value={promotionId} all={t('sampleData')} onChange={v => { setPromotion(v); run.reset(); }}
        options={(offers.data?.items ?? []).map(o => [o.id, o.name])} />
        <Pager page={offerPage} total={offers.data?.total} setPage={v => { setOfferPage(v); setPromotion(''); run.reset(); }} /></div>
    </div>
    {(events.isError || offers.isError) && <p role="alert">{t('requestError')}</p>}
    <Button type="button" loading={run.isPending} onClick={() => run.mutate()}>{t('showPreview')}</Button>
    <Failure error={run.error} />
    {out && <div role="region" aria-label={t('safePreview')} className="space-y-3">
      {!!out.sampled.length && <p className="m-0">{t('sampled')}: {names(out.sampled)}</p>}
      {!!out.missing.length && <p role="alert" className="m-0">{t('missingValues')}: {names(out.missing)}</p>}
      {out.warnings.map(w => <p key={w} role="alert" className="m-0">{t('warning.' + w)}</p>)}
      {out.html !== null ? <><p className="m-0 break-words"><strong>{t('subject')}:</strong> {out.subject}</p>
        <iframe title={t('htmlPreview')} sandbox="" referrerPolicy="no-referrer" className="w-full h-72 rounded-lg border border-current/20 bg-white" srcDoc={frame(out.html)} />
        <strong>{t('textBody')}</strong><pre className="m-0 whitespace-pre-wrap break-words font-sans rounded-lg border border-current/20 p-3">{out.text}</pre></> :
        <pre data-caption className="m-0 whitespace-pre-wrap break-words font-sans rounded-lg border border-current/20 p-3">{out.caption}</pre>}
    </div>}
  </div></Card>;
}

const blank: Content = { channel: 'EMAIL', language: 'en', category: 'FESTIVAL_GREETING', subject: null, body: '', textBody: null, ctaText: null, ctaUrl: null, hashtags: [] };
type Part = 'subject' | 'body' | 'textBody' | 'ctaText' | 'ctaUrl';

function Editor({ owner, access, row, close }: Workspace & { row?: Template; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const refresh = useRefresh(access);
  const [name, setName] = useState(row?.name ?? '');
  const [draft, setDraft] = useState<Content>(row ? content.parse(row) : blank);
  const [tags, setTags] = useState(draft.hashtags.join(' '));
  const target = useRef<{ part: Part; at: number }>({ part: 'body', at: draft.body.length });
  const mail = draft.channel === 'EMAIL';
  const clean = (): Content => ({ ...draft, subject: mail ? draft.subject : null, textBody: mail ? draft.textBody : null,
    hashtags: mail ? [] : tags.split(/[\s,]+/).filter(Boolean).map(v => v.startsWith('#') ? v : '#' + v) });
  const save = useMutation({ retry: false, mutationFn: () => row ?
    write(owner, 'templates/' + row.id, template, { version: row.version, updatedAt: row.updatedAt, template: clean() }, 'patch') :
    write(owner, 'templates', template, { ...clean(), name }), onSuccess: async () => { await refresh(); close(); } });
  const set = (part: Part, value: string) => setDraft({ ...draft, [part]: part === 'body' ? value : value || null });
  const input = (part: Part, max: number, rows = 0) => {
    const props = { className: field, maxLength: max, value: draft[part] ?? '', name: part,
      onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.currentTarget.selectionStart ?? 0 }; },
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { target.current = { part, at: e.target.selectionStart ?? 0 }; set(part, e.target.value); } };
    return <label className="grid gap-1">{t(part === 'body' && !mail ? 'caption' : part)}{rows ? <textarea rows={rows} {...props} /> : <input {...props} />}</label>;
  };
  const insert = (variable: string) => {
    save.reset();
    const { part, at } = target.current;
    const value = draft[part] ?? '';
    const token = '{{' + variable + '}}';
    set(part, value.slice(0, at) + token + value.slice(at));
    target.current = { part, at: at + token.length };
  };
  return <form className="space-y-4 text-sm" onChange={() => save.reset()}
    onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    {row ? <p className="m-0">{t('revisionHelp', { version: row.version + 1 })}</p> :
      <label className="grid gap-1">{t('name')}<input className={field} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>}
    <div className="grid gap-3 sm:grid-cols-3">
      <Select label={t('channel')} disabled={!!row} value={draft.channel} options={channels.map(v => [v, t(v)])}
        onChange={v => { target.current = { part: 'body', at: draft.body.length }; setDraft({ ...draft, channel: content.shape.channel.parse(v) }); }} />
      <Select label={t('language')} disabled={!!row} value={draft.language} options={languages} onChange={v => setDraft({ ...draft, language: content.shape.language.parse(v) })} />
      <Select label={t('category')} value={draft.category} options={templateCategories.map(v => [v, t(v)])} onChange={v => setDraft({ ...draft, category: content.shape.category.parse(v) })} />
    </div>
    {mail && input('subject', 200)}
    {input('body', mail ? 20000 : draft.channel === 'INSTAGRAM' ? 2200 : 5000, 8)}
    <p className="m-0">{t(mail ? 'htmlHelp' : 'captionHelp')}</p>
    <fieldset><legend className="font-semibold">{t('insertVariable')}</legend><div className="flex flex-wrap gap-2 pt-2">
      {variables.filter(v => mail || v !== 'customerName').map(v => <Button key={v} type="button" size="compact" data-variable={v} onClick={() => insert(v)}>{t('variable.' + v)}</Button>)}</div></fieldset>
    {mail && input('textBody', 20000, 4)}
    <div className="grid gap-3 sm:grid-cols-2">{input('ctaText', 80)}{input('ctaUrl', 500)}</div>
    {!mail && <label className="grid gap-1">{t('hashtags')}<input className={field} value={tags} onChange={e => setTags(e.target.value)} /></label>}
    <Button type="submit" variant="primary" loading={save.isPending}>{t(row ? 'saveVersion' : 'saveTemplate')}</Button>
    <Failure error={save.error} />
    <Preview key={JSON.stringify([draft, tags])} owner={owner} access={access} draft={clean()} />
  </form>;
}

function TemplateDrawer({ owner, access, first, close }: Workspace & { first?: string; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [id, setId] = useState(first);
  return <SlideOverDrawer open width={760} title={t(id ? 'templateDetails' : 'newTemplate')} onClose={close}>
    {id ? <Details key={id} owner={owner} access={access} id={id} open={setId} close={close} /> : <Editor owner={owner} access={access} close={close} />}
  </SlideOverDrawer>;
}

function Details({ owner, access, id, open, close }: Workspace & { id: string; open: (id: string) => void; close: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'templates/' + id, templateDetail);
  const [mode, setMode] = useState<'view' | 'edit' | 'copy' | 'archive'>('view');
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('');
  const row = query.data;
  const act = useMutation({ retry: false, mutationFn: (path: 'duplicate' | 'archive') => write(owner, 'templates/' + id + '/' + path, template,
    path === 'duplicate' ? { name, language: language || undefined } : { version: row?.version, updatedAt: row?.updatedAt }),
    onSuccess: async () => { await refresh(); close(); }, onError: () => { if (mode === 'archive') setMode('view'); } });
  if (!row) return <Loading query={query} />;
  if (mode === 'edit') return <Editor owner={owner} access={access} row={row} close={close} />;
  const latest = row.versions[0]?.id === row.id;
  const parts = [['subject', row.subject], [row.channel === 'EMAIL' ? 'body' : 'caption', row.body], ['textBody', row.textBody],
    ['ctaText', row.ctaText], ['ctaUrl', row.ctaUrl], ['hashtags', row.hashtags.join(' ')]] as const;
  return <div className="space-y-4 text-sm">
    <h2 className="text-xl font-semibold m-0 break-words">{row.name}</h2>
    <div className="flex flex-wrap gap-2"><Badge variant={row.status === 'ACTIVE' ? 'success' : 'neutral'}>{t('templateState.' + row.status)}</Badge>
      <Badge>{t('version')} {row.version}</Badge><Badge>{t(row.channel)}</Badge><Badge>{row.language === 'hi' ? 'हिन्दी' : 'English'}</Badge><Badge>{t(row.category)}</Badge></div>
    <div className="flex flex-wrap gap-2">
      {latest && row.status === 'ACTIVE' && <Button onClick={() => setMode('edit')}>{m('edit')}</Button>}
      <Button onClick={() => { setName(''); setLanguage(row.language); setMode('copy'); }}>{t('duplicate')}</Button>
      {latest && row.status === 'ACTIVE' && <Button variant="destructive" onClick={() => setMode('archive')}>{m('archive')}</Button>}</div>
    {mode === 'copy' && <form className="grid gap-3 rounded-lg border border-current/20 p-3" onSubmit={e => { e.preventDefault(); act.mutate('duplicate'); }}>
      <label className="grid gap-1">{t('copyName')}<input className={field} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
      <Select label={t('language')} value={language} options={languages} onChange={setLanguage} />
      <div><Button type="submit" variant="primary" loading={act.isPending}>{t('saveCopy')}</Button></div></form>}
    <Failure error={act.error} />
    <dl className="m-0 space-y-3">{parts.filter(([, value]) => value).map(([key, value]) => <div key={key}><dt className="font-semibold">{t(key)}</dt>
      <dd className="m-0 whitespace-pre-wrap break-words">{value}</dd></div>)}</dl>
    <Preview owner={owner} access={access} draft={content.parse(row)} />
    <Card title={t('versions')}><ul className="m-0 p-0 list-none space-y-2">{row.versions.map(v => <li key={v.id}>
      {v.id === row.id ? <strong>{t('version')} {v.version}</strong> : <button type="button" className={link} onClick={() => open(v.id)}>{t('version')} {v.version}</button>}
      {' · '}{t('templateState.' + v.status)} · {localTime(v.createdAt, i18n.language)}</li>)}</ul></Card>
    <ConfirmModal open={mode === 'archive'} destructive title={t('archiveTemplate')} description={t('archiveHelp')} confirmLabel={m('confirmAction')}
      cancelLabel={m('cancel')} loading={act.isPending} onCancel={() => setMode('view')} onConfirm={() => act.mutate('archive')} />
  </div>;
}

export function Templates({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [filter, setFilter] = useState({ search: '', channel: '', language: '', category: '', status: 'ACTIVE' });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<{ id?: string }>();
  const query = useScoped({ owner, access }, 'templates', pageOf(template), { page,
    ...Object.fromEntries(Object.entries(filter).map(([key, value]) => [key, value.trim() || undefined])) });
  const change = (key: string, value: string) => { setFilter({ ...filter, [key]: value }); setPage(1); };
  return <Card><div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><Language6 /><Button variant="primary" onClick={() => setSelected({})}>{t('newTemplate')}</Button></div>
    <div className="flex flex-wrap items-end gap-3"><input className={field} aria-label={t('searchTemplates')} placeholder={t('searchTemplates')} maxLength={80}
      value={filter.search} onChange={e => change('search', e.target.value)} />
      <Select label={t('channel')} value={filter.channel} all={t('all')} options={channels.map(v => [v, t(v)])} onChange={v => change('channel', v)} />
      <Select label={t('templateLanguage')} value={filter.language} all={t('all')} options={languages} onChange={v => change('language', v)} />
      <Select label={t('category')} value={filter.category} all={t('all')} options={templateCategories.map(v => [v, t(v)])} onChange={v => change('category', v)} />
      <Select label={t('status')} value={filter.status} options={(['ACTIVE','ARCHIVED'] as const).map(v => [v, t('templateState.' + v)])} onChange={v => change('status', v)} /></div>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noTemplates') : undefined}>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
        {['name','channel','language','category','version','updated'].map(key => <th className="p-3" key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{query.data?.items.map(row => <tr key={row.id} className="border-b border-current/10">
          <td className="p-3"><button type="button" className={link} onClick={() => setSelected({ id: row.id })}>{row.name}</button></td>
          <td className="p-3">{t(row.channel)}</td><td className="p-3">{row.language === 'hi' ? 'हिन्दी' : 'English'}</td><td className="p-3">{t(row.category)}</td>
          <td className="p-3">{row.version}</td><td className="p-3 whitespace-nowrap">{localTime(row.updatedAt, i18n.language)}</td></tr>)}</tbody></table></div></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} />
    {selected && <TemplateDrawer owner={owner} access={access} first={selected.id} close={() => setSelected(undefined)} />}
  </div></Card>;
}
