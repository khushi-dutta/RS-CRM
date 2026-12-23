import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { Badge, Button, ConfirmModal, FormField, SlideOverDrawer } from '../components/ui';
import { categories, field, save, type Entry, type Operation, type Workspace } from './events';

type Props = Workspace & { entry?: Entry; date: string; promotions: boolean; close: () => void };

export function EventDrawer({ access, owner, entry, date, promotions, close }: Props) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const navigate = useNavigate();
  const client = useQueryClient();
  const [mode, setMode] = useState<'detail' | 'create' | 'edit'>(entry ? 'detail' : 'create');
  const [confirm, setConfirm] = useState<Operation>();
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    name: entry?.name ?? '', category: entry?.category ?? (promotions ? 'PROMOTION' : 'FESTIVAL'),
    eventDate: entry?.eventDate ?? date, startDate: entry?.startDate ?? '', endDate: entry?.endDate ?? '',
    description: entry?.description ?? '', region: entry?.region ?? '', timezone: entry?.timezone ?? 'Asia/Kolkata',
    fixedAnnual: entry?.fixedAnnual ?? false, dateSource: entry?.dateSource ?? '', verify: false,
  });
  const manage = access.me.permissions.includes('MARKETING_MANAGE');
  const mutation = useMutation({
    mutationFn: (op: Operation) => save(owner, op, op === 'create' || op === 'edit' ? {
      ...form, startDate: form.startDate || null, endDate: form.endDate || null,
      description: form.description.trim() || null, region: form.region.trim() || null, dateSource: form.dateSource.trim() || null,
    } : {}, entry),
    retry: false,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['marketing', access.me.userId],
        predicate: q => ['events','history'].includes(String(q.queryKey[2])) });
      close();
    },
    onError: e => {
      setConfirm(undefined);
      const status = isAxiosError(e) ? e.response?.status : 0;
      if (status === 401 || status === 403) void client.invalidateQueries({ queryKey: ['marketing', access.me.userId] });
      setError(status === 409 ? 'conflict' : status === 400 ? (form.fixedAnnual ? 'invalidAnnual' : 'invalidEvent') : 'errorEvent');
    },
  });
  const submit = () => {
    if (!form.name.trim()) return setError('missingName');
    try {
      new Intl.DateTimeFormat('en', { timeZone: form.timezone });
    } catch { return setError('invalidEvent'); }
    if (!form.eventDate || (form.startDate && form.startDate > form.eventDate) ||
        (form.endDate && form.endDate < form.eventDate) || (form.verify && !form.dateSource.trim()))
      return setError('invalidEvent');
    setError('');
    if (mode !== 'detail') setConfirm(mode);
  };
  const input = (key: 'eventDate' | 'startDate' | 'endDate' | 'region' | 'name' | 'description' | 'dateSource' | 'timezone',
    label: string, max: number, isDate = false) => <FormField label={t(label)} required={['name','eventDate','timezone'].includes(key)}>
    <input aria-label={t(label)} type={isDate ? 'date' : 'text'} className={field} value={form[key]}
      maxLength={max} min={isDate ? '1900-01-01' : undefined} max={isDate ? '2200-12-31' : undefined}
      onChange={e => setForm({ ...form, [key]: e.target.value })} />
  </FormField>;
  const title = mode === 'detail' ? 'details' : mode === 'edit' ? 'edit' : promotions ? 'newPromo' : 'newEvent';
  const cancel = () => { if (!mutation.isPending && !confirm) close(); };
  return <SlideOverDrawer open title={t(title)} subtitle={t('allDay')} onClose={cancel}>
    <div className="space-y-4 text-sm break-words text-gray-900 dark:text-gray-100">
      {entry && mode === 'detail' ? <>
        <h2 className="text-lg font-semibold">{entry.name}</h2>
        <Badge variant={entry.status === 'VERIFIED' ? 'success' : 'neutral'}>{t(entry.status)}</Badge>
        <dl className="space-y-3">
          {[[t('category'), t(entry.category)], [t(entry.fixedAnnual ? 'series' : 'date'), entry.eventDate],
            [t('range'), (entry.startDate ?? entry.eventDate) + ' – ' + (entry.endDate ?? entry.eventDate)],
            [t('annual'), t(entry.fixedAnnual ? 'on' : 'off')], [t('zone'), entry.timezone],
            [t('region'), entry.region], [t('description'), entry.description], [t('source'), entry.dateSource],
            [t('updated'), new Date(entry.updatedAt).toLocaleString(i18n.language)]].map(([key,value]) =>
              <div key={key} className="grid grid-cols-2 gap-2"><dt className="font-medium">{key}</dt><dd>{value || '—'}</dd></div>)}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => navigate(access.base + '/discounts?event=' + entry.id)}>{t('relatedDiscounts')}</Button>
          {promotions && <Button onClick={() => navigate(access.base + '/calendar?event=' + entry.id)}>{t('openCalendar')}</Button>}
          {manage && <>
            {entry.status !== 'ARCHIVED' && <Button variant="primary" onClick={() => setMode('edit')}>{t('edit')}</Button>}
            <Button onClick={() => { setMode('create'); setForm({ ...form, name: '', verify: false, dateSource: '', fixedAnnual: false }); }}>
              {t('duplicate')}
            </Button>
            {entry.status === 'ARCHIVED' ? <Button onClick={() => setConfirm('restore')}>{t('restore')}</Button> :
              <Button variant="destructive" onClick={() => setConfirm('archive')}>{t('archive')}</Button>}
          </>}
        </div>
      </> : manage && <form className="grid gap-4" onSubmit={e => { e.preventDefault(); submit(); }}>
        {input('name','name',120)}
        <div className="grid sm:grid-cols-2 gap-3">
          <FormField label={t('category')}>
            <select aria-label={t('category')} className={field} disabled={promotions} value={form.category}
              onChange={e => setForm({ ...form, category: e.target.value as Entry['category'], fixedAnnual: false })}>
              {categories.map(c => <option key={c} value={c}>{t(c)}</option>)}
            </select>
          </FormField>
          {input('eventDate','date',10,true)}
          {input('startDate','start',10,true)}{input('endDate','end',10,true)}
          {input('region','region',80)}{input('timezone','zone',64)}
        </div>
        {input('description','description',1000)}
        {['COMPANY','FESTIVAL','NATIONAL_HOLIDAY'].includes(form.category) && <div>
          <label><input type="checkbox" checked={form.fixedAnnual}
            onChange={e => setForm({ ...form, fixedAnnual: e.target.checked })} /> {t('annual')}</label>
          <p className="text-xs mt-1">{t('annualHelp')}</p>
        </div>}
        {input('dateSource','source',240)}
        <label><input type="checkbox" checked={form.verify}
          onChange={e => setForm({ ...form, verify: e.target.checked })} /> {t('verify')}</label>
        {mode === 'edit' && <p>{t('verifyHelp')}</p>}
        <div className="flex gap-2"><Button type="button" onClick={cancel}>{t('cancel')}</Button>
          <Button type="submit" variant="primary" loading={mutation.isPending}>{t('save')}</Button></div>
      </form>}
      {error && <p role="alert" className="font-semibold text-red-700 dark:text-red-300">{t(error)}</p>}
    </div>
    <ConfirmModal open={!!confirm} title={t(confirm === 'archive' || confirm === 'restore' ? confirm : 'save')}
      description={t(confirm === 'archive' ? 'confirmArchive' : confirm === 'restore' ? 'confirmRestore' : 'confirmSave')}
      confirmLabel={t(confirm === 'archive' || confirm === 'restore' ? confirm : 'save')} cancelLabel={t('cancel')}
      loading={mutation.isPending} onCancel={() => setConfirm(undefined)}
      onConfirm={() => { if (confirm && !mutation.isPending) mutation.mutate(confirm); }} />
  </SlideOverDrawer>;
}
