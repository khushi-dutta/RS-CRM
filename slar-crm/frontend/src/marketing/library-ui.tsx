import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../components/ui';
import { field } from './events';
import { failureOf } from './library-api';

export function Failure({ error }: { error: unknown }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  if (!error) return null;
  const { kind, field: name, reason } = failureOf(error);
  return <p role="alert" className="text-sm text-red-700 dark:text-red-300">
    {name ? t(name, { defaultValue: name }) + ': ' + t('reason.' + reason, { defaultValue: t('reason.INVALID') }) : t(kind)}</p>;
}
export function Pager({ page, total, setPage }: { page: number; total?: number; setPage: (page: number) => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  if (page === 1 && (total ?? 0) <= 20) return null;
  return <div className="flex items-center justify-end gap-3 text-sm"><Button size="compact" disabled={page === 1} onClick={() => setPage(page - 1)}>{t('prev')}</Button>
    <span>{t('page')} {page}</span><Button size="compact" disabled={page * 20 >= (total ?? 0)} onClick={() => setPage(page + 1)}>{t('next')}</Button></div>;
}
export function Select({ label, value, options, all, onChange, disabled }: { label: string; value: string; all?: string; disabled?: boolean;
  options: readonly (readonly [string, string])[]; onChange: (value: string) => void }) {
  return <label className="grid gap-1 text-sm min-w-0">{label}<select className={field} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
    {all !== undefined && <option value="">{all}</option>}{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label>;
}
export function Loading({ query, empty, children }: { query: { isPending: boolean; isError: boolean; refetch: () => unknown }; empty?: string; children?: ReactNode }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  if (query.isPending) return <p role="status">{t('loading')}</p>;
  if (query.isError) return <p role="alert">{t('error')} <Button size="compact" onClick={() => void query.refetch()}>{t('retry')}</Button></p>;
  return empty ? <p role="status">{empty}</p> : <>{children}</>;
}
export const link = 'bg-transparent border-0 p-0 cursor-pointer text-left font-semibold underline text-inherit';
