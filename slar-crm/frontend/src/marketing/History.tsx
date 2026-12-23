import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { isAxiosError } from 'axios';
import { RefreshCw } from 'lucide-react';
import { Button, DataTable, EmptyState } from '../components/ui';
import { actions, historyPage, type Audit, type Filters } from './api';

const field = 'rounded-lg border border-current/20 bg-transparent px-2 py-1.5 dark:[color-scheme:dark]';

export function History({ owner, userId, recent = false }: { owner: string; userId: string; recent?: boolean }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [action, setAction] = useState<Filters['action']>();
  const label = (a: Audit['action']) => t(a === 'SCOPE_PROVISIONED' ? 'provisioned' : a);
  const client = useQueryClient();
  const iso = (value: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
  const filters: Filters = { page, limit: recent ? 3 : limit, from: iso(from), to: iso(to),
    action };
  const invalid = !!(filters.from && filters.to && filters.from > filters.to);
  const query = useQuery({
    queryKey: ['marketing', userId, 'history', owner, filters],
    queryFn: async ({ signal }) => {
      try { return await historyPage(owner, filters, signal); }
      catch (error) {
        if (isAxiosError(error) && [401, 403, 404, 503].includes(error.response?.status ?? 0))
          void client.invalidateQueries({ queryKey: ['marketing', userId], predicate: q => q.queryKey.at(-1) === 'access' });
        throw error;
      }
    },
    enabled: !invalid, retry: false, gcTime: 0,
  });
  const rows = query.data ?? [];
  const refresh = () => void query.refetch();
  const time = (row: Audit) => new Date(row.createdAt).toLocaleString(i18n.language);
  return <div className="space-y-4 text-sm">
    {!recent && <div className="flex flex-wrap gap-3 items-end">
      <label className="grid gap-1">{t('action')}
        <select className={field} value={action ?? ''}
          onChange={e => { setAction(actions.find(a => a === e.target.value)); setPage(1); }}>
          <option value="">{t('all')}</option>{actions.map(a => <option key={a} value={a}>{label(a)}</option>)}
        </select>
      </label>
      {(['from', 'to'] as const).map(key => <label key={key} className="grid gap-1 min-w-0">
        {t(key)}<input type="datetime-local" className={field} value={key === 'from' ? from : to}
          onChange={e => { (key === 'from' ? setFrom : setTo)(e.target.value); setPage(1); }} />
      </label>)}
      <Button variant="secondary" icon={<RefreshCw size={15} />} onClick={refresh}
        disabled={invalid || query.isFetching}>{t('refresh')}</Button>
    </div>}
    {invalid ? <p role="alert">{t('dates')}</p> : query.isFetching || query.isPending ?
      <p role="status">{t('loading')}</p> : query.isError ?
        <EmptyState title={t('error')} actionLabel={t('retry')} onAction={refresh} /> :
        !rows.length ? <EmptyState title={t('empty')} /> :
        recent ? <ul className="list-none p-0 m-0 divide-y divide-current/10">
          {rows.map(row => <li key={row.id} className="flex flex-wrap justify-between gap-2 py-3">
            <span>{label(row.action)}</span><time dateTime={row.createdAt}>{time(row)}</time>
          </li>)}
        </ul> :
        <DataTable<Audit> rowKey="id" dataSource={rows} pagination={false} columns={[
          { title: t('time'), key: 'time', render: (_, row) => time(row) },
          { title: t('actor'), dataIndex: 'actorId', render: value => <span className="break-all">{value ?? '—'}</span> },
          { title: t('action'), key: 'action', render: (_, row) => label(row.action) },
          { title: t('entity'), key: 'entity', render: (_, row) => <span className="break-all">{t(row.entityType === 'MarketingScope' ? 'scope' : 'event')} · {row.entityId}</span> },
          { title: t('owner'), key: 'owner', render: (_, row) => row.changes.ownership ? t(row.changes.ownership.toLowerCase()) : '—' },
        ]} />}
    {!recent && !invalid && <div className="flex flex-wrap justify-end items-center gap-3">
      <label className="flex items-center gap-2 sm:mr-auto">{t('size')}
        <select className={field} value={limit} onChange={event => {
          setLimit(Number(event.target.value));
          setPage(1);
        }}>
          {[1, 10, 25, 50].map(n => <option key={n}>{n}</option>)}
        </select>
      </label>
      <Button variant="secondary" disabled={page === 1 || query.isFetching} onClick={() => setPage(page - 1)}>{t('prev')}</Button>
      <span>{t('page')} {page}</span>
      <Button variant="secondary" disabled={!query.isSuccess || query.isFetching || rows.length < filters.limit || page >= 10000}
        onClick={() => setPage(page + 1)}>{t('next')}</Button>
    </div>}
  </div>;
}
