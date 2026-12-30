import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Badge, Button, Card } from '../components/ui';
import { localTime } from './discounts-api';
import { errorCode } from './email-api';
import { field, type Workspace } from './events';
import { useRefresh, useScoped, write } from './library-api';
import { Failure, Loading } from './library-ui';
import { account, accountList, platformName, signedIn, socialStatus, started, usable, type Account, type SignedIn } from './social-api';

const codes = ['SOCIAL_DISABLED','NOT_CONFIGURED','LIVE_DISABLED','CONNECTION_INVALID','CONNECTION_DENIED','PROVIDER_FAILED','ACCOUNT_IN_USE','ACCOUNT_UNAVAILABLE','CREDENTIAL_UNAVAILABLE',
  'STORAGE_UNAVAILABLE','PAYLOAD_TOO_LARGE','APPROVAL_REQUIRED','PROMOTION_EXPIRED','EVENT_UNVERIFIED','STALE_REVISION'];
export function SocialFailure({ error }: { error: unknown }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  if (!error) return null;
  const code = errorCode(error);
  const message: unknown = (error as { response?: { data?: { error?: { message?: unknown } } } }).response?.data?.error?.message;
  const [, name, reason] = (typeof message === 'string' && /^(\w+): ([A-Z_]+)$/.exec(message)) || [];
  const text = codes.includes(code) ? t('error.' + code) : name && i18n.exists('marketing.socialPosts.field.' + name) ?
    t('field.' + name) + ': ' + t('reason.' + reason, { defaultValue: i18n.t('marketing.library.reason.' + reason, { defaultValue: t('reason.INVALID') }) }) : null;
  return text ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{text}</p> : <Failure error={error} />;
}

// Read-only. The server reports only whether a value is present, never the value.
export function SocialStatus(props: Workspace) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const query = useScoped(props, 'social/configuration', socialStatus);
  const data = query.data;
  const line = (key: string, text: string, good = false) => <div key={key} data-config={key} className="flex flex-wrap justify-between gap-2">
    <dt>{t('config.' + key)}</dt><dd className="m-0"><Badge variant={good ? 'info' : 'neutral'}>{text}</Badge></dd></div>;
  return <Card title={t('config.title')}><Loading query={query}>{data && <div className="space-y-3 text-sm">
    <p className="m-0">{t('config.help')}</p>
    <dl className="m-0 grid gap-x-8 gap-y-2 sm:grid-cols-2">
      {(['app','redirect','encryption','webhook'] as const).map(key => line(key, t(data.configured[key] ? 'config.present' : 'config.absent'), data.configured[key]))}
      {line('apiVersion', data.apiVersion)}{line('review', t('config.notChecked'))}
      {line('simulation', t(data.socialRequested && data.dryRun ? 'config.ready' : 'config.disabled'), data.socialRequested && data.dryRun)}
      {line('live', t('pilot.' + (data.liveState === 'READY' && !data.liveAvailable ? 'PERMISSION_DENIED' : data.liveState)), data.liveAvailable)}
    </dl></div>}</Loading></Card>;
}

export function AccountState({ row }: { row: Account }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  return <Badge variant={row.state === 'CONNECTED' ? 'success' : row.state === 'MOCK_CONNECTED' ? 'info' : ['EXPIRED','UNVERIFIED','REVOKED'].includes(row.state) ? 'warning' : 'neutral'}>{t('state.' + row.state)}</Badge>;
}

function Choose({ owner, access, found, close }: Workspace & { found: SignedIn; close: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const refresh = useRefresh(access);
  const [chosen, setChosen] = useState<string[]>([]);
  const save = useMutation({ retry: false, mutationFn: () => write(owner, 'social/accounts', z.object({ items: z.array(account) }), { attemptId: found.attemptId,
    accounts: found.accounts.filter(a => chosen.includes(a.platform + a.providerAccountId)).map(({ platform, providerAccountId }) => ({ platform, providerAccountId })) }),
    onSuccess: async () => { await refresh(); close(); } });
  return <form className="space-y-3 rounded-lg border border-current/20 p-3" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <fieldset className="border-0 p-0 m-0 space-y-2"><legend className="font-semibold">{t('chooseAccounts')}</legend>
      {found.provider === 'MOCK' && <p className="m-0">{t('syntheticHelp')}</p>}
      {!found.accounts.length && <p role="status" className="m-0">{t('noneFound')}</p>}
      {found.accounts.map(a => { const key = a.platform + a.providerAccountId; return <label key={key} data-found={a.platform} className="flex items-start gap-2 min-w-0">
        <input type="checkbox" className="mt-1" disabled={!!a.missing.length} checked={chosen.includes(key)} onChange={e => setChosen(e.target.checked ? [...chosen, key] : chosen.filter(v => v !== key))} />
        <span className="min-w-0 break-words">{platformName[a.platform]} · {a.name}{!!a.missing.length && <small className="block">{t('missingRights')}: {a.missing.join(', ')}</small>}</span></label>; })}</fieldset>
    <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={!chosen.length} loading={save.isPending}>{t('connectChosen')}</Button><Button type="button" onClick={close}>{t('close')}</Button></div>
    <SocialFailure error={save.error} />
  </form>;
}

export function Accounts({ owner, access }: Workspace) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const navigate = useNavigate();
  const location = useLocation();
  const refresh = useRefresh(access);
  const query = useScoped({ owner, access }, 'social/accounts', accountList);
  const status = useScoped({ owner, access }, 'social/configuration', socialStatus).data;
  const [closing, setClosing] = useState<string>();
  const [reason, setReason] = useState('');
  const connect = useMutation({ retry: false, mutationFn: () => write(owner, 'social/accounts/connect', started, {}), onSuccess: ({ provider, authorizationUrl }) => {
    if (provider === 'MOCK') navigate(authorizationUrl);
    else if (authorizationUrl.startsWith('https://www.facebook.com/')) window.location.assign(authorizationUrl);
  } });
  const answer = useMutation({ retry: false, mutationFn: (body: object) => write(owner, 'social/accounts/callback', signedIn, body) });
  const disconnect = useMutation({ retry: false, mutationFn: (id: string) => write(owner, 'social/accounts/' + id + '/disconnect', account, { reason }), onSuccess: async () => { setClosing(undefined); await refresh(); } });
  // The answer works once, so it is taken from the page state before it is sent.
  const incoming = (location.state as { socialSignIn?: object } | null)?.socialSignIn;
  const { mutate } = answer;
  useEffect(() => {
    if (!incoming) return;
    const timer = setTimeout(() => { navigate(location.pathname, { replace: true, state: null }); mutate(incoming); });
    return () => clearTimeout(timer);
  }, [incoming, location.pathname, mutate, navigate]);
  const ready = !!status?.socialRequested && status.dryRun && status.configured.encryption;
  const connectMeta = !!status?.canConnectMeta;
  return <Card title={t('accounts')}><div className="space-y-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="m-0">{t('accountsHelp')}</p>
      <Button variant="primary" disabled={(!ready && !connectMeta) || !!answer.data} loading={connect.isPending || answer.isPending} onClick={() => { answer.reset(); connect.mutate(); }}>{t(connectMeta ? 'pilot.connect' : 'connectMock')}</Button></div>
    {status && !ready && !connectMeta && <p role="note" className="m-0">{t(status.socialRequested && !status.configured.encryption ? 'error.NOT_CONFIGURED' : 'simulationOff')}</p>}
    <SocialFailure error={connect.error ?? answer.error} />
    {answer.data && <Choose owner={owner} access={access} found={answer.data} close={answer.reset} />}
    <Loading query={query} empty={query.data && !query.data.items.length ? t('noAccounts') : undefined}>
      <ul className="m-0 p-0 list-none divide-y divide-current/10">{query.data?.items.map(row => <li key={row.id} data-account={row.platform} className="py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="min-w-0 break-words">{platformName[row.platform]} · {row.displayName}</strong>
          <span className="flex flex-wrap gap-2">{row.synthetic && <Badge variant="warning">{t('synthetic')}</Badge>}<AccountState row={row} /></span></div>
        <dl className="m-0 grid gap-2 sm:grid-cols-3">{([['accountType', row.accountType && t('type.' + row.accountType, { defaultValue: row.accountType })], ['canPost', t(usable(row) ? row.synthetic ? 'simulationOnly' : 'yes' : 'no')],
          ['expires', row.tokenExpiresAt && localTime(row.tokenExpiresAt, i18n.language)]] as const).map(([key, value]) => <div key={key}><dt className="font-semibold">{t(key)}</dt><dd className="m-0">{value || '—'}</dd></div>)}</dl>
        {row.disconnectReason && <p className="m-0 break-words">{t('disconnectReason')}: {t('reason.' + row.disconnectReason, { defaultValue: row.disconnectReason })}</p>}
        {row.state !== 'DISCONNECTED' && (closing === row.id ? <form className="grid gap-2" onSubmit={e => { e.preventDefault(); disconnect.mutate(row.id); }}>
          <label className="grid gap-1">{t('disconnectReason')}<input className={field} required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
          <p className="m-0">{t('disconnectHelp')}</p>
          <div className="flex gap-2"><Button type="submit" variant="destructive" loading={disconnect.isPending}>{t('disconnect')}</Button><Button type="button" onClick={() => setClosing(undefined)}>{t('close')}</Button></div>
          <SocialFailure error={disconnect.error} /></form> :
          <Button size="compact" onClick={() => { disconnect.reset(); setReason(''); setClosing(row.id); }}>{t('disconnect')}</Button>)}
      </li>)}</ul></Loading>
  </div></Card>;
}
