import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, ConfirmModal, SlideOverDrawer, Badge } from '../components/ui';
import { businessDay, shift, field, useEvents, type Workspace } from './events';
import { request } from './api';
import { discount, moneyFormat, mutationResponse, offer, previewSchema, useDiscountList, version, phase6Error, invalidField, localDay, type Discount, type Offer } from './discounts-api';

const states = ['DRAFT','PENDING_APPROVAL','APPROVED','ACTIVE','REJECTED','EXPIRED','ARCHIVED'];
const initial = (): Offer => ({
  name: '', description: null, code: null, discountType: 'FIXED', discountValue: '',
  currency: 'INR', maxDiscount: null, minOrder: null, minCapacityKw: null, maxCapacityKw: null,
  projectCategories: [], locations: [], startsAt: businessDay() + 'T00:00:00+05:30',
  expiresAt: shift(businessDay(), 7) + 'T00:00:00+05:30', terms: null, eventId: null,
});
const labelKey = (key: string) => key === 'name' ? 'offerName' : key === 'future' ? 'futureValidity' : key;
function useRefresh(access: Workspace['access']) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ['marketing', access.me.userId] });
}
function useErrorText() {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  return (error: unknown) => {
    const name = invalidField(error);
    return (name ? t(labelKey(name)) + ': ' : '') + t(phase6Error(error));
  };
}
export function Language6() {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  return <label className="flex items-center gap-2">{t('language')}<select className={field}
    value={i18n.language.startsWith('hi') ? 'hi' : 'en'} onChange={e => void i18n.changeLanguage(e.target.value)}>
    <option value="en">English</option><option value="hi">हिन्दी</option></select></label>;
}
function Calculator({ owner, draft, row }: { owner: string; draft: Offer; row?: Discount }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const errorText = useErrorText();
  const [price,setPrice] = useState('300000');
  const [capacity,setCapacity] = useState('');
  const [category,setCategory] = useState('');
  const [location,setLocation] = useState('');
  const preview = useMutation({ mutationFn: () => {
    const customer = { price, currency: draft.currency, capacityKw: capacity || undefined,
      projectCategory: category || undefined, location: location || undefined };
    return request(row ? 'discounts/' + row.id + '/preview' : 'discounts/preview', previewSchema, undefined,
      { scopeId: owner }, 'post', row ? { customer } : { offer: draft, customer });
  }, retry: false });
  const change = (setter: (value: string) => void, value: string) => { setter(value); preview.reset(); };
  return <Card title={t('calculator')}>
    <div className="grid gap-3 sm:grid-cols-2">
      {([['price',price,setPrice],['capacityKw',capacity,setCapacity],['location',location,setLocation]] as const).map(([key,value,setter]) =>
        <label key={key} className="grid gap-1">{t(key)}<input className={field} value={value}
          onChange={e => change(setter,e.target.value)} /></label>)}
      <label className="grid gap-1">{t('projectCategory')}<select className={field} value={category}
        onChange={e => change(setCategory,e.target.value)}><option value="">{t('allOptions')}</option>
        <option value="RESIDENTIAL">{t('RESIDENTIAL')}</option><option value="COMMERCIAL">{t('COMMERCIAL')}</option></select></label>
    </div>
    <div className="mt-3"><Button loading={preview.isPending} onClick={() => preview.mutate()}>{t('calculate')}</Button></div>
    {preview.isError && <p role="alert">{errorText(preview.error)}</p>}
    {preview.data && <div role="status" className="mt-3 space-y-2 border-t border-current/10 pt-3">
      <div className="grid grid-cols-3 gap-2 text-sm">{(['original','discount','final'] as const).map(key =>
        <div key={key}><p>{t(key)}</p><strong>{moneyFormat(preview.data[key], preview.data.currency, i18n.language)}</strong></div>)}</div>
      <Badge>{t(preview.data.eligible ? 'eligible' : 'previewOnly')}</Badge>
      {!preview.data.validNow && <p>{t('outsideValidity')}</p>}
      {preview.data.reasons.map(reason => <p key={reason}>{t(reason)}</p>)}
    </div>}
  </Card>;
}

function DiscountDrawer({ access, owner, row, close }: Workspace & { row?: Discount; close: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const navigate = useNavigate();
  const refresh = useRefresh(access);
  const [editing,setEditing] = useState(!row);
  const [draft,setDraft] = useState<Offer>(row ? offer.parse(row) : initial());
  const [confirmed,setConfirmed] = useState<'save'|'submit'|'archive'>();
  const [eventPage,setEventPage] = useState(1);
  const errorText = useErrorText();
  const [error,setError] = useState<unknown>();
  const eventList = useEvents({ owner, access }, 'events/upcoming', { limit: 50, page: eventPage });
  const replace = !!row?.approval;
  const mutation = useMutation({ mutationFn: (action: 'save'|'submit'|'archive') => {
    if (action === 'save') {
      const cleanOffer = { ...draft, locations: draft.locations.map(v => v.trim()).filter(Boolean) };
      if (!row) return request('discounts', discount, undefined, { scopeId: owner }, 'post', cleanOffer);
      return request('discounts/' + row.id + (replace ? '/replace' : ''), discount, undefined,
        { scopeId: owner }, replace ? 'post' : 'patch', { ...version(row), offer: cleanOffer });
    }
    if (!row) throw Error('Missing discount');
    return request('discounts/' + row.id + '/' + action, action === 'submit' ? mutationResponse : discount,
      undefined, { scopeId: owner }, 'post', version(row));
  }, retry: false, onSuccess: async () => { await refresh(); close(); },
    onError: e => { setError(e); setConfirmed(undefined); } });
  const input = (key: 'name'|'description'|'code'|'discountValue'|'currency'|'maxDiscount'|'minOrder'|'minCapacityKw'|'maxCapacityKw'|'terms') =>
    <label key={key} className="grid gap-1">{t(labelKey(key))}<input className={field} value={draft[key] ?? ''}
      onChange={e => setDraft({ ...draft, [key]: ['name','discountValue','currency'].includes(key) ? e.target.value : e.target.value || null })} /></label>;
  const canEdit = row && !['ARCHIVED','PENDING_APPROVAL'].includes(row.status);
  return <SlideOverDrawer open title={t(editing ? row ? replace ? 'replaceOffer' : 'editOffer' : 'newDiscount' : 'offerDetails')}
    onClose={() => { if (!mutation.isPending) close(); }}>
    <div className="space-y-4 text-sm">
      {!editing && row ? <>
        <h2 className="text-xl font-semibold">{row.name}</h2><Badge>{t(row.effectiveStatus === 'DRAFT' ? 'offerDraft' : row.effectiveStatus)}</Badge>
        <dl className="grid grid-cols-2 gap-3 break-words">
          {Object.entries(offer.parse(row)).filter(([key]) => key !== 'eventId').map(([key,value]) =>
            <div key={key}><dt className="font-semibold">{t(labelKey(key))}</dt><dd>{Array.isArray(value) ? value.map(v => t(v)).join(', ') || '—' :
              value === null ? '—' : ['startsAt','expiresAt'].includes(key) ? localDay(value) :
                ['maxDiscount','minOrder'].includes(key) || key === 'discountValue' && row.discountType === 'FIXED' ?
                  moneyFormat(value,row.currency,i18n.language) : t(value,{defaultValue:value})}</dd></div>)}
          <div><dt>{t('revision')}</dt><dd>{row.revision}</dd></div>
          <div><dt>{t('event')}</dt><dd>{row.event ? <Button size="compact" onClick={() => navigate(access.base + '/calendar?event=' + row.eventId)}>
            {row.event.name}</Button> : '—'}</dd></div>
        </dl>
        {row.approval?.comments && <p role="status">{t('comments')} · {row.approval.comments}</p>}
        <div className="flex flex-wrap gap-2">
          {canEdit && <Button onClick={() => { setEditing(true); if (replace) setDraft({ ...draft, code: null }); }}>{t(replace ? 'replaceOffer' : 'edit')}</Button>}
          {row.status === 'DRAFT' && !row.approval && <Button variant="primary" onClick={() => setConfirmed('submit')}>{t('submitApproval')}</Button>}
          {canEdit && <Button variant="destructive" onClick={() => setConfirmed('archive')}>{t('archive')}</Button>}
        </div>
      </> : <>
        {replace && <p role="status">{t('replacementHelp')}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {input('name')}{input('code')}{input('description')}
          <label className="grid gap-1">{t('discountType')}<select className={field} value={draft.discountType}
            onChange={e => setDraft({ ...draft, discountType: e.target.value === 'FIXED' ? 'FIXED' : 'PERCENTAGE' })}>
            <option value="FIXED">{t('FIXED')}</option><option value="PERCENTAGE">{t('PERCENTAGE')}</option></select></label>
          {input('discountValue')}{input('currency')}{input('maxDiscount')}{input('minOrder')}{input('minCapacityKw')}{input('maxCapacityKw')}
          {(['startsAt','expiresAt'] as const).map(key => <label key={key} className="grid gap-1">{t(key)} (IST)
            <input type="date" className={field} value={draft[key] ? localDay(draft[key]) : ''}
              onChange={e => setDraft({ ...draft, [key]: e.target.value ? e.target.value + 'T00:00:00+05:30' : '' })} /></label>)}
          <fieldset className="space-y-2"><legend>{t('projectCategories')}</legend>
            {['RESIDENTIAL','COMMERCIAL'].map(value => <label key={value} className="flex gap-2">
              <input type="checkbox" checked={draft.projectCategories.includes(value)} onChange={e => setDraft({ ...draft,
                projectCategories: e.target.checked ? [...draft.projectCategories,value] : draft.projectCategories.filter(v => v !== value) })} />{t(value)}</label>)}</fieldset>
          <label className="grid gap-1">{t('locations')}<input className={field} value={draft.locations.join(',')}
            onChange={e => setDraft({ ...draft, locations: e.target.value.split(',') })} /></label>
          {input('terms')}
          <label className="grid gap-1">{t('event')}<select className={field} value={draft.eventId ?? ''}
            onChange={e => setDraft({ ...draft,eventId:e.target.value || null })}><option value="">{t('noAssociation')}</option>
            {row?.event && !eventList.data?.items.some(e => e.id === row.eventId) && <option value={row.event.id}>{row.event.name}</option>}
            {[...new Map((eventList.data?.items ?? []).map(e => [e.id,e])).values()].map(e =>
              <option key={e.id} value={e.id}>{e.name} · {e.on}</option>)}</select></label>
          {eventList.isError && <p role="alert">{t('error')}</p>}
          {eventList.data && eventList.data.total > 50 && <div className="flex gap-2">
            <Button disabled={eventPage === 1} onClick={() => setEventPage(eventPage-1)}>{t('prev')}</Button>
            <Button disabled={eventPage * 50 >= eventList.data.total} onClick={() => setEventPage(eventPage+1)}>{t('next')}</Button></div>}
        </div>
        <p>{t('validityHelp')}</p><Button variant="primary" onClick={() => setConfirmed('save')}>{t('saveOffer')}</Button>
      </>}
      {!!error && <p role="alert">{errorText(error)}</p>}
      <Calculator key={JSON.stringify(draft) + editing} owner={owner} draft={draft} row={editing ? undefined : row} />
      <ConfirmModal open={!!confirmed} title={t(confirmed === 'submit' ? 'submitApproval' : confirmed === 'archive' ? 'archive' : 'saveOffer')}
        description={t('confirmOffer')} confirmLabel={t('confirmAction')} cancelLabel={t('cancel')}
        loading={mutation.isPending} onCancel={() => setConfirmed(undefined)} onConfirm={() => confirmed && mutation.mutate(confirmed)} />
    </div>
  </SlideOverDrawer>;
}

export function Discounts({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const [params,setParams] = useSearchParams();
  const [search,setSearch] = useState('');
  const [status,setStatus] = useState('');
  const [validity,setValidity] = useState('');
  const [project,setProject] = useState('');
  const [location,setLocation] = useState('');
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState<Discount | 'new'>();
  const query = useDiscountList({ owner, access }, { page, search: search || undefined, status: status || undefined,
    validity: validity || undefined, projectCategory: project || undefined, location: location || undefined, eventId: params.get('event') || undefined });
  return <Card>
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3"><Language6 /><Button variant="primary" onClick={() => setSelected('new')}>{t('newDiscount')}</Button></div>
      <div className="flex flex-wrap gap-2">
        <input aria-label={t('searchOffers')} placeholder={t('searchOffers')} className={field} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        {([['status',status,setStatus,states], ['validity',validity,setValidity,['current','future','expired']],
          ['projectCategory',project,setProject,['RESIDENTIAL','COMMERCIAL']]] as const).map(([key,value,setter,options]) =>
          <select aria-label={t(key)} key={key} className={field} value={value} onChange={e => { setter(e.target.value); setPage(1); }}>
            <option value="">{t('allOptions')} · {t(key)}</option>{options.map(v => <option value={v} key={v}>{t(v === 'DRAFT' ? 'offerDraft' : labelKey(v))}</option>)}</select>)}
        <input aria-label={t('location')} placeholder={t('location')} className={field} value={location} onChange={e => { setLocation(e.target.value); setPage(1); }} />
        {params.has('event') && <Button onClick={() => { setParams({}); setPage(1); }}>{t('reset')}</Button>}
      </div>
      {query.isPending ? <p role="status">{t('loading')}</p> : query.isError ? <p role="alert">{t('error')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></p> :
        !query.data.items.length ? <p role="status">{t('noOffers')}</p> :
          <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-current/20">
            {['name','code','discountValue','expiresAt','status','event'].map(key => <th className="p-3" key={key}>{t(labelKey(key))}</th>)}
          </tr></thead><tbody>{query.data.items.map(row => <tr key={row.id} className="border-b border-current/10">
            <td className="p-3"><Button variant="secondary" onClick={() => setSelected(row)}>{row.name}</Button></td>
            <td className="p-3">{row.code || '—'}</td><td className="p-3">{row.discountType === 'PERCENTAGE' ? row.discountValue + '%' :
              moneyFormat(row.discountValue,row.currency,i18n.language)}</td><td className="p-3">{localDay(row.expiresAt)}</td>
            <td className="p-3"><Badge>{t(row.effectiveStatus === 'DRAFT' ? 'offerDraft' : row.effectiveStatus)}</Badge></td><td className="p-3">{row.event?.name ?? '—'}</td>
          </tr>)}</tbody></table></div>}
      <div className="flex justify-end gap-3"><Button disabled={page === 1} onClick={() => setPage(page-1)}>{t('prev')}</Button>
        <span>{t('page')} {page}</span><Button disabled={!query.data || page*20 >= query.data.total} onClick={() => setPage(page+1)}>{t('next')}</Button></div>
    </div>
    {selected && <DiscountDrawer owner={owner} access={access} row={selected === 'new' ? undefined : selected} close={() => setSelected(undefined)} />}
  </Card>;
}
