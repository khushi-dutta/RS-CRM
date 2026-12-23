import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, Plus } from 'lucide-react';
import { Badge, Button, Card, DataTable, EmptyState } from '../components/ui';
import { EventDrawer } from './EventDrawer';
import { businessDay, categories, field, monday, month, shift, statuses, useDetail, useEvents,
  type Occurrence, type Workspace } from './events';

const link = 'text-left font-medium text-blue-700 dark:text-blue-300 hover:underline break-words focus-visible:outline';
const plain = 'bg-transparent border-0 p-0 cursor-pointer';
const display = (date: string, language: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) =>
  new Date(date).toLocaleDateString(language, { ...options, timeZone: 'UTC' });

export function Upcoming(props: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const navigate = useNavigate();
  const query = useEvents(props, 'events/upcoming', { limit: 4 });
  const path = props.access.base + '/calendar';
  return <div className="space-y-3 text-sm">
    {query.isPending ? <p role="status">{t('loading')}</p> : query.isError ?
      <EmptyState title={t('errorEvent')} actionLabel={t('retry')} onAction={() => void query.refetch()} /> :
      !query.data.items.length ? <p>{t('noUpcoming')}</p> : query.data.items.map(row => {
        const count = Math.max(0, (Date.parse(row.start) - Date.parse(query.data.today)) / 86400000);
        return <div key={row.id + row.on} className="space-y-1">
          <button className={link + ' ' + plain + ' max-w-full'} onClick={() => navigate(path + '?event=' + row.id + '&on=' + row.on)}>
            {row.name}</button>
          <div>{display(row.on, i18n.language)} · {t(row.category)} · {t(row.status)} · {count ? t('remaining',{ count }) : t('today')}</div>
        </div>;
      })}
    <Button size="compact" icon={<CalendarDays size={15} />} onClick={() => navigate(path)}>{t('openCalendar')}</Button>
  </div>;
}

export function Calendar(props: Workspace & { promotions: boolean }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { access, owner, promotions } = props;
  const [params, setParams] = useSearchParams();
  const id = params.get('event') ?? '';
  const on = params.get('on') ?? '';
  const [cursor, setCursor] = useState(() => /^\d{4}-\d\d-\d\d$/.test(on) && Number.isFinite(Date.parse(on))
    && on >= '1900-01-01' && on <= '2200-12-31' ? on : businessDay());
  const [view, setView] = useState(promotions ? 'year' : 'month');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [filters, setFilters] = useState({ search: '', category: '', status: '', region: '' });
  const language = i18n.language;
  const year = cursor.slice(0,4);
  const from = view === 'year' ? year + '-01-01' : view === 'week' ? monday(cursor) : monday(month(cursor,0));
  const to = view === 'year' ? year + '-12-31' : shift(from, view === 'week' ? 6 : 41);
  const limit = view === 'year' ? 20 : 100;
  const query = useEvents(props, promotions ? 'events' : 'calendar', {
    from: from < '1900-01-01' ? '1900-01-01' : from, to: to > '2200-12-31' ? '2200-12-31' : to,
    page, limit, search: filters.search.trim() || undefined, region: filters.region.trim() || undefined,
    status: filters.status || undefined, category: promotions ? 'PROMOTION' : filters.category || undefined,
  });
  const detail = useDetail(props, id);
  const rows = query.isSuccess ? query.data.items : [];
  const title = view === 'year' ? year : view === 'week' ? display(from, language) + ' – ' + display(to, language) :
    display(cursor, language, { month: 'long', year: 'numeric' });
  const change = (next: string) => {
    if (next >= '1900-01-01' && next <= '2200-12-31') { setCursor(next); setPage(1); }
  };
  const move = (n: number) => change(view === 'week' ? shift(cursor, n * 7) : month(cursor, view === 'year' ? n * 12 : n));
  const close = () => { setCreating(false); if (id) setParams({}, { replace: true }); };
  const filter = (key: string, value: string) => { setFilters({ ...filters, [key]: value }); setPage(1); };
  const open = (row: Occurrence) => setParams({ event: row.id, on: row.on });
  const days = Array.from({ length: view === 'month' ? 42 : 7 }, (_,i) => shift(from,i));
  const tag = (row: Occurrence) => <Badge variant={row.status === 'VERIFIED' ? 'success' : 'neutral'}>{t(row.status)}</Badge>;
  const manage = access.me.permissions.includes('MARKETING_MANAGE');
  return <>
    <Card>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <p className="m-0">{t(promotions ? 'promoIntro' : 'calendarIntro')}</p>
          <div className="flex flex-wrap gap-2">
            <select aria-label={t('language')} className={field} value={language.startsWith('hi') ? 'hi' : 'en'}
              onChange={e => void i18n.changeLanguage(e.target.value)}>
              <option value="en">English</option><option value="hi">हिन्दी</option>
            </select>
            {manage && <Button icon={<Plus size={16} />} variant="primary" onClick={() => setCreating(true)}>
              {t(promotions ? 'newPromo' : 'newEvent')}</Button>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Button aria-label={t('prev')} size="icon" onClick={() => move(-1)}><ArrowLeft size={16} /></Button>
          <h2 className="text-lg font-semibold m-0" aria-live="polite">{title}</h2>
          <Button aria-label={t('next')} size="icon" onClick={() => move(1)}><ArrowRight size={16} /></Button>
          <Button onClick={() => change(businessDay())}>{t('today')}</Button>
          <select aria-label={t('year')} value={year} className={field} onChange={e => change(e.target.value + cursor.slice(4,7) + '-01')}>
            {Array.from({length: 301},(_,i) => <option key={i}>{1900+i}</option>)}
          </select>
          {!promotions && <div className="flex gap-1 sm:ml-auto">
            {['month','week','year'].map(v => <Button key={v} aria-pressed={view === v} variant={view === v ? 'primary' : 'secondary'}
              onClick={() => { setView(v); setPage(1); }}>{t(v)}</Button>)}
          </div>}
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {(['search','region'] as const).map(k => <input key={k} aria-label={t(k)} className={field} maxLength={80}
            placeholder={t(k)} value={filters[k]} onChange={e => filter(k,e.target.value)} />)}
          {!promotions && <select aria-label={t('category')} className={field} value={filters.category} onChange={e => filter('category',e.target.value)}>
            <option value="">{t('categories')}</option>{categories.map(c => <option key={c} value={c}>{t(c)}</option>)}
          </select>}
          <select className={field} aria-label={t('status')} value={filters.status} onChange={e => filter('status',e.target.value)}>
            <option value="">{t('current')}</option>{statuses.map(s => <option key={s} value={s}>{t(s)}</option>)}
          </select>
          <Button variant="ghost" onClick={() => { setFilters({ search: '', region: '', category: '', status: '' }); setPage(1); }}>
            {t('reset')}</Button>
        </div>
        {query.isPending ? <p role="status">{t('loading')}</p> : query.isError ?
          <EmptyState title={t('errorEvent')} actionLabel={t('retry')} onAction={() => void query.refetch()} /> : <>
          <p role="status">{rows.length ? t('summary',{count: query.data.total}) : t('noEvents')}</p>
          {view === 'year' ? <DataTable<Occurrence> rowKey={row => row.id + row.on} dataSource={rows} pagination={false}
            emptyTitle={t('noEvents')} columns={[
              { title: t('date'), key: 'dates', render: (_,row) => display(row.start,language) + (row.start === row.end ? '' : ' – ' + display(row.end,language)) },
              { title: t('name'), key: 'event', render: (_,row) => <button className={link + ' ' + plain + ' max-w-xs'} onClick={() => open(row)}>{row.name}</button> },
              { title: t('category'), key: 'category', render: (_,row) => t(row.category) },
              { title: t('region'), key: 'region', render: (_,row) => row.region || '—' },
              { title: t('status'), key: 'status', render: (_,row) => tag(row) },
            ]} /> : <div className="overflow-x-auto">
            <div className={view === 'week' ? 'grid gap-2' : 'grid grid-cols-7 min-w-[680px] gap-1'}>
              {view === 'month' && days.slice(0,7).map(d => <strong key={d} className="text-center py-2">{display(d,language,{weekday:'short'})}</strong>)}
              {days.map(d => <div key={'d'+d} className={'p-2 min-w-0 rounded-lg border border-current/10 ' +
                (view === 'week' ? 'flex flex-wrap items-center gap-2' : 'min-h-[92px] ') +
                (d === query.data.today ? ' ring-1 ring-inset ring-blue-500' : '')}>
                <time dateTime={d} className={d === query.data.today ? 'font-bold text-blue-600 dark:text-blue-300' :
                  view === 'month' && d.slice(0,7) !== cursor.slice(0,7) ? 'opacity-50' : 'font-medium'}>
                  {display(d,language,view === 'week' ? {weekday:'short',month:'short',day:'numeric'} : {day:'numeric'})}</time>
                {rows.filter(r => r.start <= d && r.end >= d).map(r =>
                  <button key={r.id + r.on} onClick={() => open(r)} title={r.name + ' · ' + t(r.status)}
                    className={link + ' block max-w-full mt-1 px-1.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950 text-xs'}>
                    {r.name} · {t(r.status)}</button>)}
              </div>)}
            </div>
          </div>}
          {(page > 1 || query.data.total > limit) && <div className="flex gap-3 items-center">
            <Button disabled={page === 1} onClick={() => setPage(page-1)}>{t('prev')}</Button>{t('page')} {page}
            <Button disabled={page*limit >= query.data.total} onClick={() => setPage(page+1)}>{t('next')}</Button>
          </div>}
        </>}
      </div>
    </Card>
    {id && detail.isError && <EmptyState title={t('errorEvent')} actionLabel={t('cancel')} onAction={close} />}
    {id && detail.isPending && <p role="status">{t('loading')}</p>}
    {(creating && manage || id && detail.isSuccess) && <EventDrawer key={id || 'new'} access={access} owner={owner}
      date={cursor} promotions={promotions} entry={id ? detail.data : undefined} close={close} />}
  </>;
}
