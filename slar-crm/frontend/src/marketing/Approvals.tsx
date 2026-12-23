import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Card, ConfirmModal, SlideOverDrawer, Badge } from '../components/ui';
import { approval, useApprovals, phase6Error, localDay, localTime, type Approval } from './discounts-api';
import { request } from './api';
import { dateName, field, type Workspace } from './events';
import { Language6 } from './Discounts';
import { PostPreview } from './PostPreview';

function Review({ owner, access, row, close }: Workspace & { row: Approval; close: () => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const client = useQueryClient();
  const [action,setAction] = useState<'approve'|'reject'>();
  const [comments,setComments] = useState('');
  const [error,setError] = useState('');
  const { channel, ...object } = row.object;
  const mutation = useMutation({
    mutationFn: () => request('approvals/' + row.id + '/decision', approval, undefined,
      { scopeId: owner }, 'post', { revision: row.revision, action, comments: comments.trim() || undefined }),
    retry: false, onSuccess: async () => { await client.invalidateQueries({ queryKey: ['marketing',access.me.userId] }); close(); },
    onError: e => { setError(phase6Error(e)); setAction(undefined); },
  });
  return <SlideOverDrawer open title={t('approvalDetails')} onClose={() => { if (!mutation.isPending) close(); }}>
    <div className="space-y-4 text-sm break-words">
      <Badge>{t(row.status)}</Badge>
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.entries({ target: row.target, submittedBy: row.submitterName,
          submittedAt: localTime(row.submittedAt, i18n.language),
          reviewer: row.reviewerName && row.reviewedAt ? row.reviewerName + ' · ' + localTime(row.reviewedAt, i18n.language) : row.reviewerName,
          comments: row.comments, ...object,
          ...(row.object.eventOccurrenceOn && { eventOccurrenceOn: dateName(row.object.eventOccurrenceOn.slice(0, 10), i18n.language) }),
          ...(row.object.startsAt && { startsAt: localDay(row.object.startsAt) }),
          ...(row.object.expiresAt && { expiresAt: localDay(row.object.expiresAt) }),
          ...(row.object.scheduledAt && { scheduledAt: localTime(row.object.scheduledAt, i18n.language, row.object.timezone) }) }).map(([key,value]) => <div key={key}>
          <dt className="font-semibold">{t(key === 'name' ? 'objectName' : key)}</dt><dd className="whitespace-pre-wrap">{value == null ? '—' :
            Array.isArray(value) ? value.join(', ') || '—' : t(String(value), { defaultValue: String(value) })}</dd>
        </div>)}
      </dl>
      {/* The reviewer decides on the exact words, picture and destination. */}
      {object.campaignId && (channel === 'FACEBOOK' || channel === 'INSTAGRAM') && <PostPreview owner={owner} access={access} id={object.campaignId} />}
      {row.canReview ? <>
        <label className="grid gap-1">{t('comments')}<textarea className={field} maxLength={1000} value={comments}
          onChange={e => setComments(e.target.value)} /></label>
        <div className="flex flex-wrap gap-3"><Button variant="primary" onClick={() => setAction('approve')}>{t('approve')}</Button>
          <Button variant="destructive" onClick={() => {
            if (!comments.trim()) setError('reasonRequired'); else setAction('reject');
          }}>{t('reject')}</Button></div>
      </> : row.status === 'PENDING' && <p>{t('independentReview')}</p>}
      {error && <p role="alert">{t(error)}</p>}
      <ConfirmModal open={!!action} title={t(action ?? 'approve')} description={t('confirmReview')}
        confirmLabel={t('confirmAction')} cancelLabel={t('cancel')} loading={mutation.isPending}
        onCancel={() => setAction(undefined)} onConfirm={() => mutation.mutate()} />
    </div>
  </SlideOverDrawer>;
}
export function Approvals({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const [status,setStatus] = useState('PENDING');
  const [page,setPage] = useState(1);
  const [row,setRow] = useState<Approval>();
  const query = useApprovals({ owner, access }, { status: status || undefined,page });
  return <Card>
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3"><Language6 />
        <select aria-label={t('status')} className={field} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t('approvalHistory')}</option>{['PENDING','APPROVED','REJECTED','CANCELLED'].map(value =>
            <option key={value} value={value}>{t(value)}</option>)}</select></div>
      {query.isPending ? <p role="status">{t('loading')}</p> : query.isError ?
        <p role="alert">{t('error')} <Button onClick={() => void query.refetch()}>{t('retry')}</Button></p> : !query.data.items.length ?
          <p role="status">{t('empty')}</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-current/20">{['target','name','revision','submittedBy','submittedAt','status'].map(key =>
              <th className="p-3" key={key}>{t(key === 'name' ? 'objectName' : key)}</th>)}</tr></thead>
            <tbody>{query.data.items.map(item => <tr key={item.id} className="border-b border-current/10">
              <td className="p-3">{t(item.target)}</td><td className="p-3"><Button variant="secondary" onClick={() => setRow(item)}>
                {item.object.name ?? item.object.subject ?? item.object.caption ?? item.object.id}</Button></td>
              <td className="p-3">{item.revision}</td><td className="p-3">{item.submitterName}</td>
              <td className="p-3">{localTime(item.submittedAt, i18n.language)}</td><td className="p-3"><Badge>{t(item.status)}</Badge></td>
            </tr>)}</tbody></table></div>}
      <div className="flex justify-end gap-3"><Button disabled={page === 1} onClick={() => setPage(page-1)}>{t('prev')}</Button>
        <span>{t('page')} {page}</span><Button disabled={!query.data || page*20 >= query.data.total} onClick={() => setPage(page+1)}>{t('next')}</Button></div>
    </div>
    {row && <Review owner={owner} access={access} row={row} close={() => setRow(undefined)} />}
  </Card>;
}
