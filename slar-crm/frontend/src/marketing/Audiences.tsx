import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, ConfirmModal, SlideOverDrawer } from '../components/ui';
import { Language6 } from './Discounts';
import { localTime } from './discounts-api';
import { field, type Workspace } from './events';
import { audience, audiencePreview, consent, consentDetail, consentSources, consentStates, filters, outcomes, pageOf, sources,
  statusField, statusSets, useRefresh, useScoped, write, type Audience, type AudienceFilters, type Consent } from './library-api';
import { Failure, Loading, Pager, Select, link } from './library-ui';

const tone = (state: string) => ['ELIGIBLE','GRANTED'].includes(state) ? 'success' as const :
  ['MISSING','UNKNOWN'].includes(state) ? 'neutral' as const : 'warning' as const;

function Preview({ owner, access, id, draft }: Workspace & { id?: string; draft?: AudienceFilters }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [page, setPage] = useState(1);
  const [outcome, setOutcome] = useState('');
  const query = useScoped({ owner, access }, id ? 'audiences/' + id + '/preview' : 'audiences/preview', audiencePreview,
    { page, outcome: outcome || undefined }, draft);
  const counts = query.data?.counts;
  const line = (key: string, value: number, strong = false) => <div key={key} data-count={key}
    className={'flex justify-between gap-3 py-1 border-b border-current/10' + (strong ? ' font-semibold' : '')}><dt>{t(key)}</dt><dd className="m-0 tabular-nums">{value}</dd></div>;
  return <Card title={t('previewTitle')}><div className="space-y-4 text-sm">
    <Loading query={query}>{counts && <>
      <p className="m-0">{t('previewHelp')}</p>
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <dl className="m-0">{line('matched', counts.matched, true)}{sources.map(s => line(s, counts.bySource[s]))}
          {line('missingEmail', counts.missingEmail)}{line('invalidEmail', counts.invalidEmail)}
          {line('duplicateRecords', counts.duplicateRecords)}</dl>
        <dl className="m-0">{line('uniqueEmails', counts.uniqueEmails, true)}{line('eligible', counts.eligible, true)}{line('excluded', counts.excluded, true)}
          {(['MISSING','UNKNOWN','WITHDRAWN','UNSUBSCRIBED','SUPPRESSED'] as const).map(key => line(key, counts.exclusions[key]))}</dl>
      </div>
    </>}</Loading>
    <Select label={t('outcome')} value={outcome} all={t('allOutcomes')} options={outcomes.map(v => [v, t(v)])}
      onChange={v => { setOutcome(v); setPage(1); }} />
    {query.data && (query.data.items.length ? <ul className="m-0 p-0 list-none divide-y divide-current/10">{query.data.items.map((row, i) =>
      <li key={i} className="py-2 flex flex-wrap justify-between gap-2"><span className="min-w-0 break-all">{row.displayName ?? t('noName')} · {row.email}
        <small className="block">{row.sources.map(s => t(s)).join(', ')}</small></span><Badge variant={tone(row.outcome)}>{t(row.outcome)}</Badge></li>)}</ul> :
      <p role="status">{t('noRecipients')}</p>)}
    <Pager page={page} total={query.data?.total} setPage={setPage} />
  </div></Card>;
}

type Draft = AudienceFilters & { name: string; description: string | null };
const blank: Draft = { name: '', description: null, sources: ['CUSTOMER'], locations: [], rawLeadStatuses: [], leadStatuses: [], customerStatuses: [] };

function AudienceDrawer({ owner, access, row, close }: Workspace & { row?: Audience; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const refresh = useRefresh(access);
  const [editing, setEditing] = useState(!row);
  const [draft, setDraft] = useState<Draft>(row ? { ...filters.parse(row), name: row.name, description: row.description } : blank);
  const [places, setPlaces] = useState(draft.locations.join(', '));
  const [preview, setPreview] = useState<AudienceFilters>();
  const update = (change: Partial<Draft>) => { setDraft({ ...draft, ...change }); setPreview(undefined); };
  const clean = () => ({ ...draft, locations: places.split(',').map(v => v.trim()).filter(Boolean) });
  const save = useMutation({ retry: false, mutationFn: () => row ?
    write(owner, 'audiences/' + row.id, audience, { updatedAt: row.updatedAt, audience: clean() }, 'patch') :
    write(owner, 'audiences', audience, clean()), onSuccess: async () => { await refresh(); close(); } });
  const toggle = <T extends string>(list: readonly T[], value: T, on: boolean) => on ? [...list, value] : list.filter(v => v !== value);
  return <SlideOverDrawer open width={720} title={t(!row ? 'newAudience' : editing ? 'editAudience' : 'audienceDetails')}
    onClose={() => { if (!save.isPending) close(); }}><div className="space-y-4 text-sm">
    {!editing && row ? <>
      <h2 className="text-xl font-semibold m-0 break-words">{row.name}</h2>{row.description && <p className="break-words">{row.description}</p>}
      <dl className="grid gap-3 sm:grid-cols-2 m-0">
        <div><dt className="font-semibold">{t('sources')}</dt><dd className="m-0">{row.sources.map(s => t(s)).join(', ')}</dd></div>
        <div><dt className="font-semibold">{t('locations')}</dt><dd className="m-0 break-words">{row.locations.join(', ') || t('anyLocation')}</dd></div>
        {row.sources.map(s => <div key={s}><dt className="font-semibold">{t(statusField[s])}</dt>
          <dd className="m-0">{row[statusField[s]].map(v => t('state.' + v)).join(', ') || t('anyStatus')}</dd></div>)}
      </dl>
      <Button onClick={() => setEditing(true)}>{m('edit')}</Button>
      <Preview owner={owner} access={access} id={row.id} />
    </> : <form className="space-y-4" onChange={() => save.reset()} onSubmit={e => { e.preventDefault(); save.mutate(); }}>
      <label className="grid gap-1">{t('name')}<input className={field} required maxLength={120} value={draft.name} onChange={e => update({ name: e.target.value })} /></label>
      <label className="grid gap-1">{t('description')}<input className={field} maxLength={1000} value={draft.description ?? ''} onChange={e => update({ description: e.target.value || null })} /></label>
      <fieldset><legend className="font-semibold">{t('sources')}</legend><div className="flex flex-wrap gap-4 pt-2">{sources.map(s =>
        <label key={s} className="flex gap-2"><input type="checkbox" checked={draft.sources.includes(s)} onChange={e =>
          update({ sources: toggle(draft.sources, s, e.target.checked), ...(e.target.checked ? {} : { [statusField[s]]: [] }) })} />{t(s)}</label>)}</div></fieldset>
      {sources.filter(s => draft.sources.includes(s)).map(s => <fieldset key={s} data-statuses={s}><legend className="font-semibold">{t(statusField[s])}</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2 pt-2">{statusSets[statusField[s]].map(v => <label key={v} className="flex gap-2">
          <input type="checkbox" checked={draft[statusField[s]].includes(v)} onChange={e =>
            update({ [statusField[s]]: toggle(draft[statusField[s]], v, e.target.checked) })} />{t('state.' + v)}</label>)}</div></fieldset>)}
      <p className="m-0">{t('statusHelp')}</p>
      <div className="grid gap-1"><label className="grid gap-1">{t('locations')}<input className={field} aria-describedby="location-help" value={places}
        onChange={e => { setPlaces(e.target.value); setPreview(undefined); }} /></label><small id="location-help">{t('locationHelp')}</small></div>
      <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" loading={save.isPending}>{t('saveAudience')}</Button>
        <Button type="button" disabled={!draft.sources.length} onClick={() => setPreview(filters.parse(clean()))}>{t('previewTitle')}</Button></div>
      <Failure error={save.error} />
      {preview && <Preview key={JSON.stringify(preview)} owner={owner} access={access} draft={preview} />}
    </form>}
  </div></SlideOverDrawer>;
}

function AudienceList({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Audience | 'new'>();
  const query = useScoped({ owner, access }, 'audiences', pageOf(audience), { page, search: search.trim() || undefined });
  return <div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><input className={field} aria-label={t('searchAudiences')} placeholder={t('searchAudiences')} maxLength={80}
      value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
      <Button variant="primary" onClick={() => setSelected('new')}>{t('newAudience')}</Button></div>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noAudiences') : undefined}>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
        {['name','sources','locations','updated'].map(key => <th className="p-3" key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{query.data?.items.map(row => <tr key={row.id} className="border-b border-current/10">
          <td className="p-3"><button type="button" className={link} onClick={() => setSelected(row)}>{row.name}</button></td>
          <td className="p-3">{row.sources.map(s => t(s)).join(', ')}</td><td className="p-3">{row.locations.join(', ') || t('anyLocation')}</td>
          <td className="p-3 whitespace-nowrap">{localTime(row.updatedAt, i18n.language)}</td></tr>)}</tbody></table></div></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} />
    {selected && <AudienceDrawer owner={owner} access={access} row={selected === 'new' ? undefined : selected} close={() => setSelected(undefined)} />}
  </div>;
}

// Mirrors the server's transition rules, which remain authoritative.
function operations(row?: Consent) {
  if (!row) return ['GRANT','WITHDRAW','UNSUBSCRIBE','SUPPRESS'];
  if (row.status === 'SUPPRESSED' || row.suppressionReason) return row.withdrawnAt ? ['RELEASE'] : ['UNSUBSCRIBE','RELEASE'];
  return { UNKNOWN: ['GRANT','WITHDRAW','UNSUBSCRIBE','SUPPRESS'], GRANTED: ['WITHDRAW','UNSUBSCRIBE','SUPPRESS'],
    WITHDRAWN: ['GRANT','UNSUBSCRIBE','SUPPRESS'], UNSUBSCRIBED: ['SUPPRESS'] }[row.status];
}
function ConsentHistory({ owner, access, id }: Workspace & { id: string }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const query = useScoped({ owner, access }, 'consents/' + id, consentDetail);
  return <Card title={t('history')}><Loading query={query}><ol className="m-0 p-0 list-none divide-y divide-current/10">{query.data?.history.map((h, i) =>
    <li key={i} className="py-2 space-y-1"><strong>{t('operation.' + h.operation)}</strong> · {t(h.status)} · {localTime(h.at, i18n.language)}
      <div className="break-words">{sourceLabel(h.source, t)}{h.evidence && ' · ' + h.evidence}</div>
      {h.actorId && <small className="break-all">{t('recordedBy')} {h.actorId}</small>}</li>)}</ol></Loading></Card>;
}
const sourceLabel = (source: string, t: (key: string, options: { defaultValue: string }) => string) =>
  t('source.' + source.replace('MANUAL:', ''), { defaultValue: source });

function ConsentDrawer({ owner, access, row, close }: Workspace & { row?: Consent; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const { t: m } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const refresh = useRefresh(access);
  const allowed = operations(row);
  const [email, setEmail] = useState(row?.email ?? '');
  const [operation, setOperation] = useState('');
  const [source, setSource] = useState('');
  const [evidence, setEvidence] = useState('');
  const [confirm, setConfirm] = useState(false);
  const save = useMutation({ retry: false, mutationFn: () => write(owner, 'consents', consent, { email, operation, source, evidence, updatedAt: row?.updatedAt ?? null }),
    onSuccess: async () => { await refresh(); close(); }, onError: () => setConfirm(false) });
  return <SlideOverDrawer open width={640} title={t(row ? 'consentDetails' : 'recordConsent')} onClose={() => { if (!save.isPending) close(); }}>
    <div className="space-y-4 text-sm">
      {row && <><p className="m-0 font-semibold break-all">{row.email}</p><Badge variant={tone(row.status)}>{t(row.status)}</Badge>
        <p className="m-0">{t(row.verification)}</p>{row.suppressionReason && <p className="m-0 break-words">{t('suppressionReason')}: {t('blocked.' + row.suppressionReason, { defaultValue: row.suppressionReason })}</p>}</>}
      <form className="space-y-4" onChange={() => save.reset()} onSubmit={e => { e.preventDefault(); setConfirm(true); }}>
        {!row && <label className="grid gap-1">{t('email')}<input type="email" required maxLength={254} className={field} value={email} onChange={e => setEmail(e.target.value)} /></label>}
        <Select label={t('change')} value={operation} all={t('choose')} options={allowed.map(v => [v, t('operation.' + v)])} onChange={setOperation} />
        {operation && <p className="m-0" role="note">{t('operationHelp.' + operation)}</p>}
        <Select label={t('sourceLabel')} value={source} all={t('choose')} options={consentSources.map(v => [v, t('source.' + v)])} onChange={setSource} />
        <div className="grid gap-1"><label className="grid gap-1">{t('evidence')}<textarea className={field} aria-describedby="evidence-help" required minLength={10} maxLength={500}
          rows={3} value={evidence} onChange={e => setEvidence(e.target.value.replace(/\s/g, ' '))} /></label><small id="evidence-help">{t('evidenceHelp')}</small></div>
        <Button type="submit" variant="primary" disabled={!operation || !source || evidence.trim().length < 10}>{t('saveConsent')}</Button>
      </form>
      <Failure error={save.error} />
      {row && <ConsentHistory owner={owner} access={access} id={row.id} />}
    </div>
    <ConfirmModal open={confirm} title={operation ? t('operation.' + operation) : ''} description={<span className="break-all">{t('confirmConsent', { email })}</span>}
      confirmLabel={m('confirmAction')} cancelLabel={m('cancel')} loading={save.isPending} onCancel={() => setConfirm(false)} onConfirm={() => save.mutate()} />
  </SlideOverDrawer>;
}

function ConsentList({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Consent | 'new'>();
  // The address is sent in the request body and never in a URL.
  const query = useScoped({ owner, access }, 'consents/search', pageOf(consent), {}, { page, search: search.trim() || undefined, status: status || undefined });
  return <div className="space-y-4">
    <p className="text-sm m-0">{t('consentInfo')}</p>
    <div className="flex flex-wrap items-end gap-3"><input className={field} aria-label={t('searchConsent')} placeholder={t('searchConsent')} maxLength={254}
      value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
      <Select label={t('status')} value={status} all={t('allStates')} options={consentStates.map(v => [v, t(v)])} onChange={v => { setStatus(v); setPage(1); }} />
      <div className="sm:ml-auto"><Button variant="primary" onClick={() => setSelected('new')}>{t('recordConsent')}</Button></div></div>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noConsent') : undefined}>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
        {['email','status','channel','sourceLabel','granted','withdrawn','updated'].map(key => <th className="p-3" key={key}>{t(key)}</th>)}</tr></thead>
        <tbody>{query.data?.items.map(row => <tr key={row.id} className="border-b border-current/10">
          <td className="p-3"><button type="button" className={link + ' break-all'} onClick={() => setSelected(row)}>{row.email}</button></td>
          <td className="p-3"><Badge variant={tone(row.status)}>{t(row.status)}</Badge></td><td className="p-3">{t(row.channel)}</td>
          <td className="p-3">{sourceLabel(row.source, t)}</td>
          {[row.grantedAt, row.withdrawnAt, row.updatedAt].map((v, i) => <td key={i} className="p-3 whitespace-nowrap">{v ? localTime(v, i18n.language) : '—'}</td>)}</tr>)}</tbody></table></div></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} />
    {selected && <ConsentDrawer owner={owner} access={access} row={selected === 'new' ? undefined : selected} close={() => setSelected(undefined)} />}
  </div>;
}

export function Audiences(props: Workspace) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const [tab, setTab] = useState<'audiencesTab' | 'consentTab'>('audiencesTab');
  return <Card><div className="space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div role="tablist" className="flex gap-2">{(['audiencesTab','consentTab'] as const).map(key =>
      <Button key={key} role="tab" aria-selected={tab === key} variant={tab === key ? 'primary' : 'secondary'} onClick={() => setTab(key)}>{t(key)}</Button>)}</div><Language6 /></div>
    {tab === 'audiencesTab' ? <AudienceList {...props} /> : <ConsentList {...props} />}
  </div></Card>;
}
