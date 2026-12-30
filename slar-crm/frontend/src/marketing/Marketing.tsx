import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Calendar, Upcoming } from './Calendar';
import { Discounts } from './Discounts';
import { Approvals } from './Approvals';
import { useMetrics } from './discounts-api';
import { Audiences } from './Audiences';
import { Templates } from './Templates';
import { Emails, EmailStatus } from './Emails';
import { Schedules } from './Schedules';
import { SocialPosts } from './SocialPosts';
import { ContentStudio } from './ContentStudio';
import { MarketingAnalytics } from './MarketingAnalytics';
import { SocialStatus } from './SocialAccounts';
import { useScoped } from './library-api';
import { z } from 'zod';
import { CheckCheck, Clock, FileText, Mail, Megaphone, Percent, Share2, Settings, ShieldCheck, Users } from 'lucide-react';
import { isAxiosError } from 'axios';
import { Badge, Button, Card, ConfirmModal, EmptyState, KpiCard, PageHeaderRow, usePageHeader } from '../components/ui';
import { type Access, provision, useAccess } from './api';
import { pages } from './navigation';
import { History } from './History';

const metrics = [
  ['total', Megaphone], ['scheduled', Clock], ['active', Percent],
  ['pending', CheckCheck], ['sent', Mail], ['published', Share2],
] as const;

const libraryCounts = z.object({ audiences: z.number(), templates: z.number(), consents: z.number() });
function LibraryCounts(props: { owner: string; access: Access }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { data } = useScoped(props, 'library/metrics', libraryCounts);
  return <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
    {([['audiences', Users], ['templates', FileText], ['consents', ShieldCheck]] as const).map(([key, Icon]) =>
      <KpiCard key={key} label={t('library.count.' + key)} value={data?.[key] ?? '—'} icon={<Icon size={17} />} hint={data ? undefined : t('unavailable')} />)}
  </div>;
}

function Capabilities({ access }: { access: Access }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { caps } = access;
  return <Card title={t('capabilities')}>
    <dl className="m-0 space-y-3 text-sm">
      {(['enabled', 'dryRun', 'email', 'social', 'ai'] as const).map(key => {
        const channel = key !== 'enabled' && key !== 'dryRun';
        const enabled = channel ? caps.available[key] : caps[key];
        return <div key={key} className="flex items-center justify-between gap-2 flex-wrap">
          <dt>{t(key === 'enabled' ? 'title' : key === 'dryRun' ? 'dry' : key)}</dt>
          <dd className="m-0 flex gap-2">
            {channel && <Badge>{t(caps.requested[key] ? 'requested' : 'off')}</Badge>}
            <Badge variant={enabled ? 'success' : 'neutral'} dot>{t(channel ? 'unavailable' : enabled ? 'on' : 'off')}</Badge>
          </dd>
        </div>;
      })}
    </dl>
  </Card>;
}

function Workspace({ access, slug }: { access: Access; slug: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const navigate = useNavigate();
  const client = useQueryClient();
  const [selected, setSelected] = useState('');
  useEffect(() => { window.scrollTo(0, 0); }, [slug]);
  const [confirm, setConfirm] = useState(false);
  const { scopes, me, caps, base, canAudit, canCreate } = access;
  useEffect(() => {
    if (selected && !scopes.some(s => s.id === selected)) setSelected('');
  }, [selected, scopes]);
  const owner = scopes.find(s => s.id === selected)?.id ?? scopes[0]?.id;
  const promotionMetrics = useMetrics({ owner: owner ?? '', access });
  const label = t(access.company ? 'company' : 'dealer');
  const create = useMutation({
    mutationFn: () => provision(me.scopeId), retry: false,
    onSettled: async () => {
      setConfirm(false);
      await client.invalidateQueries({ queryKey: ['marketing', me.userId] });
    },
  });
  const page = pages.find(([name]) => name === slug);
  const title = t(slug === 'overview' ? 'heading' : page?.[0] ?? 'denied');
  const section = t('title');
  usePageHeader({ title, breadcrumbs: [section, title] }, [section, title]);
  if (!page || (slug === 'audit-logs' && !canAudit)) return <EmptyState title={t('denied')} />;
  const [, Icon, phase] = page;
  const settings = <Button icon={<Settings size={15} />} onClick={() => navigate(base + '/settings')}>{t('settings')}</Button>;
  const missing = <EmptyState title={t('missing')} description={canCreate ? t('setup') : undefined}
    actionLabel={canCreate ? t('settings') : undefined} onAction={() => navigate(base + '/settings')} />;
  const history = (recent: boolean) => owner ?
    <History key={owner} owner={owner} userId={me.userId} recent={recent} /> : missing;

  return <section className="space-y-5 text-gray-900 dark:text-gray-100">
    <PageHeaderRow title={title} subtitle={slug === 'overview' ? t('intro') : slug === 'settings' ? t('readOnly') :
      slug === 'audit-logs' ? t('auditInfo') : undefined} />
    <div className="flex flex-wrap gap-3 items-center text-sm">
      <label className="flex flex-wrap gap-2 items-center min-w-0">
        {t('scope')}
        <select className="max-w-full rounded-lg border border-current/20 px-3 py-2 bg-transparent dark:[color-scheme:dark]"
          value={owner ?? ''} disabled={scopes.length < 2}
          onChange={event => {
            const id = event.target.value;
            if (scopes.some(s => s.id === id)) {
              setSelected(id);
              client.removeQueries({ queryKey: ['marketing', me.userId, 'history'] });
            }
          }}>
          {!owner && <option value="">{t('missing')}</option>}
          {scopes.map(s => <option key={s.id} value={s.id}>{label}{scopes.length > 1 ? ' · ' + s.id : ''}</option>)}
        </select>
      </label>
      <Badge variant="success" dot>{t('title')} · {t('on')}</Badge>
      <Badge variant={caps.dryRun ? 'info' : 'warning'}>{t('dry')} · {t(caps.dryRun ? 'on' : 'off')}</Badge>
      {slug === 'overview' && (owner || !canCreate) && <div className="sm:ml-auto">{settings}</div>}
    </div>
    {slug === 'calendar' || slug === 'promotions' ? owner ?
      <Calendar key={owner} access={access} owner={owner} promotions={slug === 'promotions'} /> :
      <Card>{missing}</Card> : slug === 'discounts' ? owner ? <Discounts owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'approvals' ? owner ? <Approvals owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'audiences' ? owner ? <Audiences key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'emails' ? owner ? <Emails key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'campaigns' ? owner ? <Schedules key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'social-posts' ? owner ? <SocialPosts key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'content-studio' ? owner ? <ContentStudio key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'analytics' ? owner ? <MarketingAnalytics key={owner} owner={owner} access={access} /> : <Card>{missing}</Card>
      : slug === 'templates' ? owner ? <Templates key={owner} owner={owner} access={access} /> : <Card>{missing}</Card> : phase ? <Card>
      <EmptyState icon={<Icon size={22} />} title={t('phase', { phase })} description={t(slug + 'Info')}
        actionLabel={t('back')} onAction={() => navigate(base)} />
    </Card> : slug === 'settings' ? <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Capabilities access={access} />
        <Card title={t('scope')} subtitle={label}>
          <div className="space-y-4 text-sm">
            <p className="break-all">{owner ?? t('missing')}</p>
            <strong>{t('permissions')}</strong>
            <ul className="list-disc pl-5 space-y-1">
              {me.permissions.map(p => <li key={p}>{t(p)}</li>)}
            </ul>
            {!owner && canCreate && <Button variant="primary" loading={create.isPending}
              onClick={() => setConfirm(true)}>{t('create')}</Button>}
            {create.isError && <p role="alert">{t('failed')}</p>}
            {create.isSuccess && owner && <p role="status">{t('created')}</p>}
          </div>
        </Card>
      </div>
      {owner && <EmailStatus owner={owner} access={access} />}
      {owner && <SocialStatus owner={owner} access={access} />}
      <Card><p className="text-sm m-0">{t('mail.future')}</p></Card>
      <ConfirmModal open={confirm && !owner && canCreate} title={t('create')} description={t('confirm', { owner: label })}
        confirmLabel={t('create')} cancelLabel={t('cancel')} loading={create.isPending}
        onCancel={() => setConfirm(false)} onConfirm={() => create.mutate()} />
    </> : slug === 'audit-logs' ? <Card>{history(false)}</Card> : <>
      {!owner && <Card>{missing}</Card>}
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3">
        {metrics.map(([key, Symbol]) => <KpiCard key={key} label={t(key)}
          value={key === 'active' ? promotionMetrics.data?.active ?? '—' : key === 'pending' ? promotionMetrics.data?.pending ?? '—' : '—'}
          icon={<Symbol size={17} />} hint={['active','pending'].includes(key) && promotionMetrics.data ? undefined : t('unavailable')} />)}
      </div>
      {owner && <LibraryCounts owner={owner} access={access} />}
      {owner && <div className="flex gap-2"><Button onClick={() => navigate(base + '/discounts')}>{t('discounts')}</Button>
        <Button onClick={() => navigate(base + '/approvals')}>{t('approvals')}</Button></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Capabilities access={access} />
        <Card title={t('events')}>
          {owner ? <Upcoming owner={owner} access={access} /> : <p>{t('missing')}</p>}
        </Card>
      </div>
      {canAudit && owner && <Card title={t('recent')} extra={<Button size="compact"
        onClick={() => navigate(base + '/audit-logs')}>{t('view')}</Button>}>{history(true)}</Card>}
    </>}
  </section>;
}

export default function Marketing() {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  const { pathname } = useLocation();
  const { access, query, eligible } = useAccess();
  if (!eligible) return <EmptyState title={t('denied')} />;
  if (query.isPending) return <p role="status">{t('loading')}</p>;
  if (query.isError) {
    const denied = isAxiosError(query.error) && [401, 403].includes(query.error.response?.status ?? 0);
    return <EmptyState title={t(denied ? 'denied' : 'error')} actionLabel={t('retry')} onAction={() => void query.refetch()} />;
  }
  if (!access || !pathname.startsWith(access.base))
    return <EmptyState title={t(query.data.state === 'disabled' ? 'disabled' : 'denied')} />;
  const slug = pathname.slice(access.base.length).replace(/^\/|\/$/g, '') || 'overview';
  return <Workspace key={access.me.userId + access.me.scopeId + slug} access={access} slug={slug} />;
}
