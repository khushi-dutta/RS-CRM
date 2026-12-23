import { useState } from 'react';
import axios from 'axios';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import '../i18n/config';
import { api } from '../lib/api';

// Public page. It uses no session, and opening it changes nothing: only the button sends the request.
function Request({ token }: { token: string }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.optOut' });
  const valid = /^[\w-]{64}$/.test(token);
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'invalid' | 'failed'>(valid ? 'ask' : 'invalid');
  const confirm = async () => {
    setState('busy');
    try {
      const { data } = await axios.post(api.defaults.baseURL + '/marketing/public/unsubscribe', { token }, { timeout: 15000 });
      setState(data?.success === true && data?.data?.status === 'UNSUBSCRIBED' ? 'done' : 'failed');
    } catch (error) { setState(axios.isAxiosError(error) && error.response?.status === 400 ? 'invalid' : 'failed'); }
  };
  return <main className="min-h-screen flex items-center justify-center p-4 bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
    <section className="w-full max-w-md space-y-4 rounded-2xl border border-current/10 bg-white p-6 dark:bg-gray-900">
      <div className="flex justify-end gap-3 text-sm">{([['en','English'],['hi','हिन्दी']] as const).map(([key, label]) =>
        <button key={key} type="button" lang={key} aria-pressed={i18n.language.startsWith(key)} className="bg-transparent border-0 p-1 cursor-pointer underline text-inherit"
          onClick={() => void i18n.changeLanguage(key)}>{label}</button>)}</div>
      <h1 className="text-xl font-semibold m-0">{t('title')}</h1>
      {state === 'done' ? <p role="status">{t('done')}</p> : state === 'invalid' ? <p role="alert">{t('invalid')}</p> : <>
        <p>{t('ask')}</p>
        {state === 'failed' && <p role="alert">{t('failed')}</p>}
        <button type="button" disabled={state === 'busy'} onClick={() => void confirm()}
          className="w-full rounded-lg border-0 bg-blue-700 px-4 py-3 font-semibold text-white cursor-pointer disabled:opacity-60">{t(state === 'busy' ? 'busy' : 'confirm')}</button></>}
    </section>
  </main>;
}

// The token is in the fragment, which browsers never send to a server. Another link in the same tab starts again.
export default function Unsubscribe() {
  const token = useLocation().hash.slice(1);
  return <Request key={token} token={token} />;
}
