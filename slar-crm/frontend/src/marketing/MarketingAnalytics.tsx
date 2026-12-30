import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { z } from 'zod';
import { Button, Card } from '../components/ui';
import { request } from './api';
import { type Workspace } from './events';
import { EventSelect, type EventChoice } from './EventSelect';
import { Loading, Pager, Select } from './library-ui';
import { useScoped, channels, pageOf } from './library-api';
import { historicalReport, schedulerReport } from './studio-api';
import { states as scheduleStates, automation as schedulerStatus } from './schedule-api';
import { discount } from './discounts-api';

const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const initial = { from: day(-29), to: day(0), channel: '', campaignId: '', promotionId: '',
  status: '', scheduleStatus: '', mode: '', event: { eventId: '', eventOccurrenceOn: null } as EventChoice, occurrence: 'exact' };
const campaignStates = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RUNNING', 'SCHEDULED', 'COMPLETED', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED'] as const;
const field = 'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

function filters(input: typeof initial) {
  const { event, occurrence, ...rest } = input;
  return { ...Object.fromEntries(Object.entries(rest).filter(([, value]) => !!value)),
    eventId: event.eventId || undefined,
    eventOccurrenceOn: event.eventId && occurrence !== 'all' ? occurrence === 'unknown' ? 'unknown' : event.eventOccurrenceOn ?? undefined : undefined };
}

export function MarketingAnalytics(props: Workspace) {
  const { owner } = props;
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.reporting' });
  const [values, setValues] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const [tab, setTab] = useState<'history' | 'schedules'>('history');
  const [page, setPage] = useState(1);
  const [offerPage, setOfferPage] = useState(1);
  const current = filters(applied);
  const report = useScoped(props, 'analytics', historicalReport, { ...current, page });
  const schedule = useScoped(props, 'analytics/schedules', schedulerReport, { ...current, page });
  const operations = useScoped(props, 'schedules/status', schedulerStatus);
  const offers = useScoped(props, 'discounts', pageOf(discount), { page: offerPage });
  const exportCsv = useMutation({
    mutationFn: () => request('analytics/export', z.object({ csv: z.string() }), undefined, { ...current, scopeId: owner }),
    onSuccess: ({ csv }) => {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'marketing-campaigns.csv';
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  const translate = (key: string) => t('values.' + key, { defaultValue: key });
  const entries = (items: Record<string, number>) => Object.entries(items).map(([key, value]) => <div key={key} className="flex items-center justify-between gap-2"><dt>{translate(key)}</dt><dd>{value}</dd></div>);
  const tabTo = (value: typeof tab) => { setTab(value); setPage(1); };
  const names = (items: { id: string; name: string }[]) => items.map(row => [row.id, row.name] as const);
  const label = (values: readonly string[]) => values.map(value => [value, translate(value)] as const);
  const date = (value: string) => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value));
  const history = report.data;
  const execution = schedule.data;
  return <section className="space-y-4">
    <Card title={t('filters')}>
      <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-4" onSubmit={e => { e.preventDefault(); setApplied(values); setPage(1); }}>
        <label className="grid gap-1">{t('from')}<input className={field} type="date" required value={values.from}
          onChange={e => setValues(old => ({ ...old, from: e.target.value }))} /></label>
        <label className="grid gap-1">{t('to')}<input className={field} type="date" required min={values.from} value={values.to}
          onChange={e => setValues(old => ({ ...old, to: e.target.value }))} /></label>
        <Select label={t('channel')} value={values.channel} all={t('all')} options={label(channels)}
          onChange={channel => setValues(old => ({ ...old, channel }))} />
        <Select label={t('mode')} value={values.mode} all={t('all')} options={label(['DRY_RUN', 'LIVE'])}
          onChange={mode => setValues(old => ({ ...old, mode }))} />
        <Select label={t('campaign')} value={values.campaignId} all={t('all')} options={names(history?.campaignOptions ?? [])}
          onChange={campaignId => setValues(old => ({ ...old, campaignId }))} />
        <div className="min-w-0"><Select label={t('promotion')} value={values.promotionId} all={t('all')} options={names(offers.data?.items ?? [])}
          onChange={promotionId => setValues(old => ({ ...old, promotionId }))} />
          <Pager page={offerPage} total={offers.data?.total} setPage={setOfferPage} /></div>
        <Select label={t('campaignStatus')} value={values.status} all={t('all')} options={label(campaignStates)}
          onChange={status => setValues(old => ({ ...old, status }))} />
        <Select label={t('scheduleStatus')} value={values.scheduleStatus} all={t('all')} options={label(scheduleStates)}
          onChange={scheduleStatus => setValues(old => ({ ...old, scheduleStatus }))} />
        <div className="min-w-0 md:col-span-2"><EventSelect {...props} label={t('event')} none={t('all')} value={values.event}
          onChange={event => setValues(old => ({ ...old, event, occurrence: 'exact' }))} /></div>
        {values.event.eventId && <Select label={t('occurrence')} value={values.occurrence}
          options={['exact', 'all', 'unknown'].map(a => [a, t(a)])} onChange={occurrence => setValues(old => ({ ...old, occurrence }))} />}
        <div className="flex items-end"><Button type="submit" variant="primary">{t('apply')}</Button></div>
      </form>
    </Card>
    <div className="flex flex-wrap gap-2">
      <Button variant={tab === 'history' ? 'primary' : undefined} onClick={() => tabTo('history')}>{t('history')}</Button>
      <Button variant={tab === 'schedules' ? 'primary' : undefined} onClick={() => tabTo('schedules')}>{t('scheduler')}</Button>
      {tab === 'history' && <Button onClick={() => exportCsv.mutate()} disabled={exportCsv.isPending}>{t('export')}</Button>}
    </div>
    {exportCsv.isError && <p role="alert">{t('exportFailed')}</p>}
    {tab === 'history' ? <Loading query={report}>{history && <>
      <p className="text-sm">{t('historicalBasis')}</p>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={t('campaigns')}><strong>{history.campaigns.total}</strong><dl>{entries(history.campaigns.status)}</dl></Card>
        <Card title={t('approvals')}><dl>{entries(history.approvals)}</dl></Card>
        <Card title={t('currentScope')}><dl>{entries({ audiences: history.current.audiences, offers: history.current.activeOffers,
          suppression: history.current.providerSuppression, ...history.current.consent })}</dl></Card>
      </div>
      <Card title={t('byChannel')}>
        <div className="h-56 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={history.delivery.map(row => ({ channel: translate(row.channel) + ' · ' + translate(row.mode), attempts: row.attempts }))}>
              <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="channel" hide /><YAxis allowDecimals={false} />
              <Tooltip /><Bar name={t('attempts')} dataKey="attempts" fill="#287c9d" />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {history.delivery.map(row => <dl key={row.channel + row.mode} className="min-w-0 rounded border p-3 dark:border-gray-700">
            <dt className="font-semibold">{translate(row.channel)} · {translate(row.mode)}</dt>
            {entries(row.mode === 'DRY_RUN' ? { attempts: row.attempts, simulatedPassed: row.simulatedPassed ?? 0, failed: row.failed, uncertain: row.uncertain } :
              { attempts: row.attempts, accepted: row.accepted, delivered: row.delivered, published: row.published, failed: row.failed, uncertain: row.uncertain })}
          </dl>)}
        </div>
      </Card>
      <Card title={t('campaignComparison')}>
        <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>
          {['campaign','campaignStatus','channel','mode','attempts','accepted','confirmed','failed','uncertain'].map(key => <th key={key} className="p-2">{t(key)}</th>)}
        </tr></thead><tbody>
          {history.comparison.items.flatMap(row => row.delivery.map(delivery => <tr key={row.id + delivery.channel + delivery.mode}>
            <td className="p-2">{row.name}</td><td>{translate(row.status)}</td><td>{translate(delivery.channel)}</td><td>{translate(delivery.mode)}</td>
            <td>{delivery.attempts}</td><td>{delivery.mode === 'LIVE' ? delivery.accepted : '—'}</td>
            <td>{delivery.mode === 'LIVE' ? delivery.delivered + delivery.published : '—'}</td><td>{delivery.failed}</td><td>{delivery.uncertain}</td>
          </tr>))}
        </tbody></table></div>
        {!history.comparison.items.length && <p>{t('empty')}</p>}
        <Pager page={page} total={history.comparison.total} setPage={setPage} />
      </Card>
      {!!history.occurrences.length && <Card title={t('occurrences')}>
        <ul>{history.occurrences.map(row => <li key={(row.eventId || '') + (row.on || '')}>
          {row.name} · {row.on || t('unknown')} · {row.campaigns}
        </li>)}</ul>
      </Card>}
      <p>{t('unavailable')}</p>
    </>}</Loading> : <>
      <Card title={t('operational')}><Loading query={operations}>{operations.data && <dl className="grid gap-2 sm:grid-cols-3">
        <div><dt>{t('scheduler')}</dt><dd>{translate(operations.data.scheduler)}</dd></div>
        <div><dt>{t('queue')}</dt><dd>{translate(operations.data.queue)}</dd></div>
        <div><dt>{t('emergencyStop')}</dt><dd>{t(operations.data.control.stopped ? 'stopped' : 'active')}</dd></div>
      </dl>}</Loading></Card>
      <Loading query={schedule}>{execution && <>
        <p className="text-sm">{t('schedulerBasis')}</p>
        <div className="grid gap-4 lg:grid-cols-3">
          {execution.modes.map(row => <Card key={row.mode} title={translate(row.mode)}><dl>
            {entries({ upcoming: row.upcoming, retries: row.retries, abandoned: row.abandoned, ...row.status })}
          </dl></Card>)}
          <Card title={t('reminders')}><dl>{entries(execution.reminders)}</dl></Card>
        </div>
        <Card title={t('executionHistory')}>
          <div className="overflow-auto"><table className="w-full text-left text-sm"><thead><tr>
            {['campaign','channel','mode','scheduleStatus','runAt','delay','latest'].map(key => <th key={key} className="p-2">{t(key)}</th>)}
          </tr></thead><tbody>
            {execution.items.map(row => <tr key={row.id} className="border-t dark:border-gray-700">
              <td className="p-2">{row.campaign.name}{row.event && <small className="block">{row.event.name} · {row.eventOccurrenceOn ?? t('unknown')}</small>}</td>
              <td>{translate(row.channel)}</td><td>{translate(row.mode)}</td>
              <td>{translate(row.status)}{row.errorCode && <small className="block">{translate(row.errorCode)}</small>}</td>
              <td>{date(row.runAt)}</td><td>{row.startDelayMs === null ? '—' : t('seconds', { seconds: (row.startDelayMs / 1000).toFixed(1) })}</td>
              <td>{row.latest ? <span>{t('outcome', { number: row.latest.number, result: translate(row.latest.outcome || 'RUNNING'),
                passed: row.latest.passed, failed: row.latest.failed, uncertain: row.latest.uncertain, excluded: row.latest.excluded, waiting: row.latest.waiting })}</span> : '—'}</td>
            </tr>)}
          </tbody></table></div>
          {!execution.items.length && <p>{t('empty')}</p>}
          <Pager page={page} total={execution.total} setPage={setPage} />
        </Card>
      </>}</Loading>
    </>}
  </section>;
}
