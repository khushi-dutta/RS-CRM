import { useState, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, ConfirmModal, SlideOverDrawer } from '../components/ui';
import { Language6 } from './Discounts';
import { localTime } from './discounts-api';
import { errorCode } from './email-api';
import { EventSelect, type EventChoice } from './EventSelect';
import { businessDay, dateName, field, shift, type Workspace } from './events';
import { pageOf, useRefresh, useScoped, write } from './library-api';
import { Failure, Loading, Pager, Select, link } from './library-ui';
import { automation, candidate, control, kinds, reminder, schedule, useLive, usualDays, type Candidate, type Schedule } from './schedule-api';

const business = 'Asia/Kolkata';
const zones = [business, 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'America/New_York'];
const tone = { PENDING: 'info', QUEUED: 'info', RUNNING: 'info', PAUSED: 'warning', UNCERTAIN: 'warning', COMPLETED: 'success', FAILED: 'danger', CANCELLED: 'neutral' } as const;
const channelName = { EMAIL: 'Email', FACEBOOK: 'Facebook', INSTAGRAM: 'Instagram' } as const;
const useText = () => useTranslation(undefined, { keyPrefix: 'marketing.sched' });
const useCode = () => { const { t } = useText(); return (code: string) => t('code.' + code, { defaultValue: t('code.OTHER') }); };

function Problem({ error }: { error: unknown }) {
  const { i18n } = useText();
  const words = useCode();
  const code = errorCode(error);
  return code && i18n.exists('marketing.sched.code.' + code) ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{words(code)}</p> : <Failure error={error} />;
}
const Facts = ({ items }: { items: readonly (readonly [string, ReactNode])[] }) => <dl className="grid gap-3 sm:grid-cols-2 m-0">{items.map(([key, value]) =>
  <div key={key} className="min-w-0"><dt className="font-semibold">{key}</dt><dd className="m-0 break-words">{value}</dd></div>)}</dl>;
const Simulated = () => { const { t } = useText(); return <Badge variant="info">{t('simulated')}</Badge>; };

function Status({ owner, access }: Workspace) {
  const { t, i18n } = useText();
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'schedules/status', automation);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const act = useMutation({ retry: false, mutationFn: (stop: boolean) => write(owner, 'schedules/' + (stop ? 'stop' : 'resume'), control, stop ? { reason } : {}),
    onSuccess: async () => { setReason(''); await refresh(); }, onSettled: () => setAsking(false) });
  const s = query.data;
  if (!s) return <Card title={t('status')}><Loading query={query} /></Card>;
  const { stopped } = s.control;
  const line = (name: string, value: string, good: boolean) => <div key={name} data-status={name} className="flex flex-wrap items-center justify-between gap-2"><dt>{t(name)}</dt>
    <dd className="m-0"><Badge variant={good ? 'success' : 'warning'} dot>{t('health.' + value)}</Badge></dd></div>;
  return <Card title={t('status')}><div className="space-y-4 text-sm">
    {stopped && <div role="alert" className="rounded-lg border border-solid border-red-600 p-3 space-y-1"><strong>{t('stoppedTitle')}</strong>
      <p className="m-0 break-words">{t('stoppedBy', { name: s.control.stoppedByName ?? '—', at: s.control.stoppedAt ? localTime(s.control.stoppedAt, i18n.language) : '—' })} · {s.control.reason}</p>
      <p className="m-0">{t('stoppedHelp')}</p></div>}
    <dl className="m-0 grid gap-3 sm:grid-cols-2">{line('scheduler', s.scheduler, s.scheduler === 'RUNNING')}{line('queue', s.queue, s.queue === 'AVAILABLE')}
      {line('emailChannel', s.channels.email ? 'ON' : 'OFF', s.channels.email)}{line('socialChannel', s.channels.social ? 'ON' : 'OFF', s.channels.social)}</dl>
    {!s.enabled ? <p role="note" className="m-0">{t('schedulerOff')}</p> : s.queue !== 'AVAILABLE' ? <p role="note" className="m-0">{t('queueAway')}</p> :
      s.lastRun && <p className="m-0">{t('lastRun')} {localTime(s.lastRun, i18n.language)}</p>}
    <p className="m-0"><Simulated /> {t('simulatedHelp')}</p>
    {stopped ? <Button variant="primary" onClick={() => { act.reset(); setAsking(true); }}>{t('resumeAll')}</Button> :
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); act.reset(); setAsking(true); }}>
        <label className="grid gap-1 min-w-0 grow">{t('stopReason')}<input className={field} name="stopReason" required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
        <Button type="submit" variant="destructive" disabled={!reason.trim()}>{t('stopAll')}</Button></form>}
    <Problem error={act.error} />
    <ConfirmModal open={asking} title={t(stopped ? 'resumeAll' : 'stopAll')} description={t(stopped ? 'resumeAllHelp' : 'stopAllHelp')} confirmLabel={t(stopped ? 'resumeAll' : 'stopAll')}
      cancelLabel={t('back')} loading={act.isPending} onCancel={() => setAsking(false)} onConfirm={() => act.mutate(!stopped)} />
  </div></Card>;
}

function When({ value, zone, change }: { value: string; zone: string; change: (value: string, zone: string) => void }) {
  const { t } = useText();
  return <div className="grid gap-3 sm:grid-cols-2">
    <label className="grid gap-1">{t('runAt')}<input className={field} type="datetime-local" name="runAt" required value={value} onChange={e => change(e.target.value, zone)} /></label>
    <Select label={t('timezone')} value={zone} options={[...new Set([...zones, zone])].map(z => [z, z === business ? z + ' (IST)' : z])} onChange={v => change(value, v)} /></div>;
}

function Create({ owner, access, first, done }: Workspace & { first: string; done: (id: string) => void }) {
  const { t, i18n } = useText();
  const refresh = useRefresh(access);
  const [page, setPage] = useState(1);
  const [row, setRow] = useState<Candidate>();
  const [when, setWhen] = useState({ runAt: '', timezone: business });
  const query = useScoped({ owner, access }, 'schedules/candidates', pageOf(candidate), { page });
  const picked = row ?? query.data?.items.find(c => c.id === first);
  const save = useMutation({ retry: false, mutationFn: () => write(owner, 'schedules', schedule, { campaignId: picked?.id, revision: picked?.revision, updatedAt: picked?.updatedAt, ...when }),
    onSuccess: async made => { await refresh(); done(made.id); } });
  return <form className="space-y-4 text-sm" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <p className="m-0">{t('createHelp')}</p>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noCandidates') : undefined}>
      <fieldset className="space-y-2"><legend className="font-semibold">{t('approvedCampaign')}</legend>{query.data?.items.map(c =>
        <label key={c.id} data-candidate={c.id} className="flex gap-3 rounded-lg border border-solid border-current/20 p-3 cursor-pointer"><input type="radio" name="campaign" checked={picked?.id === c.id} onChange={() => { save.reset(); setRow(c); }} />
          <span className="min-w-0 break-words"><strong>{c.name}</strong> <Badge>{channelName[c.channel]}</Badge> <Badge variant="success">{t('approved')}</Badge>
            <small className="block">{t('revision')} {c.revision} · {c.channel === 'EMAIL' ? t('recipientsCount', { count: c.recipients }) : (c.account?.name ?? '—') + (c.account?.synthetic ? ' · ' + t('synthetic') : '')}</small>
            {c.event && <small className="block">{c.event.name} · {c.event.on ? dateName(c.event.on, i18n.language) : t('noYear')}</small>}
            {c.promotion && <small className="block">{t('offerUntil', { name: c.promotion.name, at: localTime(c.promotion.expiresAt, i18n.language) })}</small>}</span></label>)}</fieldset></Loading>
    <Pager page={page} total={query.data?.total} setPage={v => { setPage(v); setRow(undefined); }} />
    {picked?.event && !picked.event.on && <p role="note" className="m-0">{t('code.OCCURRENCE_REQUIRED')}</p>}
    <When value={when.runAt} zone={when.timezone} change={(runAt, timezone) => { save.reset(); setWhen({ runAt, timezone }); }} />
    <p className="m-0"><Simulated /> {t('checkedAgain')}</p>
    <Button type="submit" variant="primary" disabled={!picked || !when.runAt} loading={save.isPending}>{t('save')}</Button>
    <Problem error={save.error} />
  </form>;
}

type Action = 'pause' | 'resume' | 'cancel' | 'reconcile' | 'reschedule';
function Details({ owner, access, id }: Workspace & { id: string }) {
  const { t, i18n } = useText();
  const words = useCode();
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'schedules/' + id, schedule);
  const [mode, setMode] = useState<'cancel' | 'reschedule' | 'close'>();
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState({ runAt: '', timezone: business });
  const row = query.data;
  const act = useMutation({ retry: false, mutationFn: (action: Action) => {
    const body = { generation: row?.generation, ...(action === 'reschedule' ? when : action === 'cancel' || action === 'reconcile' && mode === 'close' ? { reason } : {}) };
    return action === 'reschedule' ? write(owner, 'schedules/' + id, schedule, body, 'patch') : write(owner, 'schedules/' + id + '/' + action, schedule, body);
  }, onSuccess: async () => { setMode(undefined); setReason(''); await refresh(); } });
  if (!row) return <Loading query={query} />;
  const zoned = (value: string) => localTime(value, i18n.language, row.timezone) + ' (' + row.timezone + ')';
  const open = (next: typeof mode) => { act.reset(); setReason(''); setWhen({ runAt: row.localRunAt, timezone: row.timezone }); setMode(next); };
  const can = (...states: Schedule['status'][]) => states.includes(row.status);
  return <div className="space-y-4 text-sm">
    <h2 className="text-xl font-semibold m-0 break-words">{row.campaign.name}</h2>
    <div className="flex flex-wrap gap-2"><Badge variant={tone[row.status]}>{t('state.' + row.status)}</Badge><Badge>{channelName[row.channel]}</Badge>{row.simulated && <Simulated />}</div>
    <p className="m-0" role="note">{t('stateHelp.' + row.status)}</p>
    {row.errorCode && <p className="m-0" data-code={row.errorCode}>{words(row.errorCode)}</p>}
    {row.cancellationReason && <p className="m-0 break-words">{t('reason')}: {row.cancellationReason}</p>}
    <Facts items={[[t('runAt'), zoned(row.runAt)], ...(row.timezone === business ? [] : [[t('indiaTime'), localTime(row.runAt, i18n.language)] as const]),
      [t('event'), row.event ? row.event.name + (row.eventOccurrenceOn ? ' · ' + dateName(row.eventOccurrenceOn, i18n.language) : '') : '—'],
      [t('destination'), row.channel === 'EMAIL' ? t('recipientsCount', { count: row.recipientCount ?? 0 }) : (row.account?.name ?? '—') + (row.account?.synthetic ? ' · ' + t('synthetic') : '')],
      [t('createdBy'), row.createdByName], ...(row.nextAttemptAt ? [[t('nextAttempt'), zoned(row.nextAttemptAt)] as const] : []), ...(row.completedAt ? [[t('finishedAt'), zoned(row.completedAt)] as const] : [])]} />
    <div className="flex flex-wrap gap-2">
      {can('PENDING','QUEUED','PAUSED') && <Button onClick={() => open('reschedule')}>{t('reschedule')}</Button>}
      {can('PENDING','QUEUED','RUNNING') && <Button loading={act.isPending && act.variables === 'pause'} onClick={() => act.mutate('pause')}>{t('pause')}</Button>}
      {can('PAUSED') && <Button variant="primary" loading={act.isPending && act.variables === 'resume'} onClick={() => act.mutate('resume')}>{t('resume')}</Button>}
      {can('PENDING','QUEUED','RUNNING','PAUSED') && <Button variant="destructive" onClick={() => open('cancel')}>{t('cancel')}</Button>}
      {can('UNCERTAIN') && <><Button loading={act.isPending && act.variables === 'reconcile'} onClick={() => { setMode(undefined); act.mutate('reconcile'); }}>{t('checkAgain')}</Button><Button onClick={() => open('close')}>{t('closeUncertain')}</Button></>}</div>
    {mode && <form className="grid gap-3 rounded-lg border border-solid border-current/20 p-3" onSubmit={e => { e.preventDefault(); act.mutate(mode === 'close' ? 'reconcile' : mode); }}>
      {mode === 'reschedule' ? <When value={when.runAt} zone={when.timezone} change={(runAt, timezone) => { act.reset(); setWhen({ runAt, timezone }); }} /> : <>
        <p className="m-0">{t(mode === 'cancel' ? 'cancelHelp' : 'closeHelp')}</p>
        <label className="grid gap-1">{t('reason')}<input className={field} name="reason" required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label></>}
      <div className="flex flex-wrap gap-2"><Button type="submit" variant={mode === 'cancel' ? 'destructive' : 'primary'} loading={act.isPending}>{t(mode === 'cancel' ? 'cancel' : mode === 'close' ? 'closeUncertain' : 'save')}</Button>
        <Button type="button" onClick={() => setMode(undefined)}>{t('back')}</Button></div></form>}
    <Problem error={act.error} />
    <h3 className="text-sm font-semibold m-0">{t('attempts')}</h3>
    {!row.attempts.length ? <p className="m-0">{t('noAttempts')}</p> : <ol className="m-0 p-0 list-none space-y-2">{row.attempts.map(a =>
      <li key={a.number} data-attempt={a.number} className="rounded-lg border border-solid border-current/20 p-3"><strong>{t('attempt', { number: a.number })}</strong> · {localTime(a.startedAt, i18n.language, row.timezone)}{' '}
        <Badge variant={a.outcome === 'COMPLETED' ? 'success' : a.outcome === 'FAILED' ? 'danger' : a.outcome ? 'warning' : 'info'}>{t('outcome.' + (a.outcome ?? 'ACTIVE'))}</Badge>
        {a.errorCode && <p className="m-0 mt-1">{words(a.errorCode)}</p>}
        {a.finishedAt && !['ABANDONED','INTERRUPTED'].includes(a.outcome ?? '') && <p className="m-0 mt-1">{(['passed','failed','excluded','uncertain','waiting'] as const).map(k => t('result.' + k) + ' ' + a[k]).join(' · ')}</p>}</li>)}</ol>}
  </div>;
}

function List({ owner, access, view, open }: Workspace & { view: 'open' | 'problems' | 'history'; open: (id: string) => void }) {
  const { t, i18n } = useText();
  const words = useCode();
  const [page, setPage] = useState(1);
  const [channel, setChannel] = useState('');
  const query = useScoped({ owner, access }, 'schedules', pageOf(schedule), { page, view, channel: channel || undefined });
  return <div className="space-y-4">
    <div className="max-w-xs"><Select label={t('channel')} value={channel} all={t('allChannels')} options={Object.entries(channelName)} onChange={v => { setChannel(v); setPage(1); }} /></div>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('none.' + view) : undefined}>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">{['campaign','channel','runAt','event','state'].map(k => <th key={k} className="p-3">{t(k === 'state' ? 'execution' : k)}</th>)}</tr></thead>
        <tbody>{query.data?.items.map(r => <tr key={r.id} data-schedule={r.id} className="border-b border-current/10 align-top">
          <td className="p-3"><button type="button" className={link} onClick={() => open(r.id)}>{r.campaign.name}</button></td><td className="p-3">{channelName[r.channel]}</td>
          <td className="p-3">{localTime(r.runAt, i18n.language, r.timezone)}<small className="block">{r.timezone}</small></td>
          <td className="p-3">{r.event ? r.event.name : '—'}{r.eventOccurrenceOn && <small className="block">{dateName(r.eventOccurrenceOn, i18n.language)}</small>}</td>
          <td className="p-3"><span className="inline-flex flex-wrap gap-2"><Badge variant={tone[r.status]}>{t('state.' + r.status)}</Badge>{r.simulated && <Simulated />}</span>{r.errorCode && <small className="block mt-1">{words(r.errorCode)}</small>}</td></tr>)}</tbody></table></div></Loading>
    <Pager page={page} total={query.data?.total} setPage={setPage} /></div>;
}

function Reminders({ owner, access }: Workspace) {
  const { t, i18n } = useText();
  const refresh = useRefresh(access);
  const [page, setPage] = useState(1);
  const [event, setEvent] = useState<EventChoice>({ eventId: '', eventOccurrenceOn: null });
  const [kind, setKind] = useState<typeof kinds[number]>('PREPARE_CONTENT');
  const [days, setDays] = useState<string>(usualDays.PREPARE_CONTENT);
  const query = useScoped({ owner, access }, 'schedules/reminders', pageOf(reminder), { page });
  const add = useMutation({ retry: false, mutationFn: () => write(owner, 'schedules/reminders', reminder, { eventId: event.eventId, occurrenceOn: event.eventOccurrenceOn, kind, daysBefore: Number(days) }), onSuccess: refresh });
  const cancel = useMutation({ retry: false, mutationFn: (id: string) => write(owner, 'schedules/reminders/' + id + '/cancel', reminder, {}), onSuccess: refresh });
  const due = event.eventOccurrenceOn && days !== '' ? shift(event.eventOccurrenceOn, -Number(days)) : null;
  return <div className="space-y-4 text-sm">
    <p className="m-0">{t('remindersHelp')}</p>
    <form className="space-y-3 rounded-lg border border-solid border-current/20 p-3" onSubmit={e => { e.preventDefault(); add.mutate(); }}>
      <EventSelect owner={owner} access={access} label={t('event')} none={t('chooseEvent')} value={event} onChange={v => { add.reset(); setEvent(v); }} />
      <div className="grid gap-3 sm:grid-cols-2"><Select label={t('reminderKind')} value={kind} options={kinds.map(k => [k, t('kind.' + k)])} onChange={v => { const next = reminder.shape.kind.parse(v); add.reset(); setKind(next); setDays(usualDays[next]); }} />
        <label className="grid gap-1">{t('daysBefore')}<input className={field} name="daysBefore" type="number" required min={0} max={90} value={days} onChange={e => { add.reset(); setDays(e.target.value); }} /></label></div>
      {due && <p className="m-0" role="status">{due <= businessDay() ? t('duePast') : t('dueOn', { day: dateName(due, i18n.language) })}</p>}
      <Button type="submit" variant="primary" disabled={!event.eventOccurrenceOn} loading={add.isPending}>{t('addReminder')}</Button><Problem error={add.error} /></form>
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noReminders') : undefined}><ul className="m-0 p-0 list-none space-y-2">{query.data?.items.map(r =>
      <li key={r.id} data-reminder={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-solid border-current/20 p-3"><span className="min-w-0 break-words"><strong>{t('kind.' + r.kind)}</strong> · {r.event.name} · {dateName(r.occurrenceOn, i18n.language)}
        <small className="block">{t('due')} {localTime(r.dueAt, i18n.language)}</small></span><span className="flex flex-wrap gap-2"><Badge variant={r.status === 'SENT' ? 'success' : r.status === 'PENDING' ? 'info' : 'neutral'}>{t('reminderState.' + r.status)}</Badge>
        {r.status === 'PENDING' && <Button size="compact" disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)}>{t('cancelReminder')}</Button>}</span></li>)}</ul></Loading>
    <Problem error={cancel.error} /><Pager page={page} total={query.data?.total} setPage={setPage} /></div>;
}

const views = ['open','problems','history','reminders'] as const;
export function Schedules({ owner, access }: Workspace) {
  const { t } = useText();
  const [params, setParams] = useSearchParams();
  const first = params.get('campaign') ?? '';
  const [view, setView] = useState<typeof views[number]>('open');
  const [shown, setShown] = useState<string>(first ? 'new' : '');
  useLive({ owner, access });
  const close = () => { setShown(''); if (first) setParams({}, { replace: true }); };
  return <div className="space-y-5">
    <Status owner={owner} access={access} />
    <Card><div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><Language6 /><Button variant="primary" onClick={() => setShown('new')}>{t('new')}</Button></div>
      <div role="group" aria-label={t('views')} className="flex flex-wrap gap-2">{views.map(v => <Button key={v} variant={view === v ? 'primary' : 'secondary'} aria-pressed={view === v} onClick={() => setView(v)}>{t('view.' + v)}</Button>)}</div>
      {view === 'reminders' ? <Reminders owner={owner} access={access} /> : <List key={view} owner={owner} access={access} view={view} open={setShown} />}</div></Card>
    {shown && <SlideOverDrawer open width={640} title={t(shown === 'new' ? 'new' : 'details')} onClose={close}>
      {shown === 'new' ? <Create owner={owner} access={access} first={first} done={id => { setView('open'); if (first) setParams({}, { replace: true }); setShown(id); }} /> : <Details key={shown} owner={owner} access={access} id={shown} />}</SlideOverDrawer>}
  </div>;
}
