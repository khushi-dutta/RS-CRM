import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Input } from 'antd';
import { z } from 'zod';
import { Button, Card } from '../components/ui';
import { EventSelect, type EventChoice } from './EventSelect';
import { type Workspace } from './events';
import { content, type Content, template, audience, pageOf, useScoped, useRefresh, write, channels, templateCategories } from './library-api';
import { mail, errorCode } from './email-api';
import { media, accountList, post, usable, useImage } from './social-api';
import { discount } from './discounts-api';
import { Select, Pager } from './library-ui';
import { studioBrand, studioPreview, studioAi, studioSave, studioGenerated } from './studio-api';
import { frame } from './preview-frame';

type Channel = Content['channel'];
type Revision = { id: string; revision: number; updatedAt: string };
const emptyEvent: EventChoice = { eventId: '', eventOccurrenceOn: null };
const emptyContent = (channel: Channel = 'EMAIL'): Content => ({
  channel, category: 'CUSTOM_CONTENT', language: 'en', subject: channel === 'EMAIL' ? '' : null, body: '',
  textBody: null, ctaText: null, ctaUrl: null, hashtags: [],
});
const tones = ['PROFESSIONAL', 'WARM', 'FESTIVE', 'CONCISE'] as const;
const lengths = ['SHORT', 'MEDIUM', 'LONG'] as const;
const optionsOf = (items: { id: string; name: string }[] | undefined) => items?.map(row => [row.id, row.name] as const) ?? [];
const inputClass = 'w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

export function ContentStudio(props: Workspace) {
  const { owner, access } = props;
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.studio' });
  const navigate = useNavigate();
  const refresh = useRefresh(access);
  const writable = access.me.permissions.includes('MARKETING_MANAGE');
  const [values, setValues] = useState<Content>(emptyContent);
  const [name, setName] = useState('');
  const [event, setEvent] = useState(emptyEvent);
  const [promotionId, setPromotionId] = useState('');
  const [mediaId, setMediaId] = useState('');
  const [audienceId, setAudienceId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [existing, setExisting] = useState<Revision>();
  const [templateId, setTemplateId] = useState('');
  const [pages, setPages] = useState({ template: 1, media: 1, promotion: 1, draft: 1, audience: 1 });
  const [tone, setTone] = useState<typeof tones[number]>('PROFESSIONAL');
  const [length, setLength] = useState<typeof lengths[number]>('MEDIUM');
  const [instructions, setInstructions] = useState('');
  const [preview, setPreview] = useState<z.infer<typeof studioPreview>>();
  const [copyFailed, setCopyFailed] = useState(false);
  const [saved, setSaved] = useState<z.infer<typeof studioSave>>();
  const brand = useScoped(props, 'studio/brand', studioBrand);
  const availability = useScoped(props, 'studio/ai/status', studioAi);
  const templates = useScoped(props, 'templates', pageOf(template), { status: 'ACTIVE', channel: values.channel, page: pages.template });
  const offers = useScoped(props, 'discounts', pageOf(discount), { validity: 'current', page: pages.promotion });
  const images = useScoped(props, 'social/media', pageOf(media), { page: pages.media });
  const accounts = useScoped(props, 'social/accounts', accountList);
  const audiences = useScoped(props, 'audiences', pageOf(audience), { page: pages.audience });
  const emailDrafts = useScoped(props, 'emails', pageOf(mail), { stage: 'DRAFT', page: pages.draft });
  const posts = useScoped(props, 'social/posts', pageOf(post), { stage: 'DRAFT',
    platform: values.channel === 'EMAIL' ? undefined : values.channel, page: pages.draft });
  const picture = useImage(props, preview?.media?.id);
  const page = (key: keyof typeof pages) => (value: number) => setPages(previous => ({ ...previous, [key]: value }));
  const common = { eventId: event.eventId || null, eventOccurrenceOn: event.eventOccurrenceOn, promotionId: promotionId || null };
  const draftFields = { template: { ...values, hashtags: values.hashtags.map(tag => tag.trim()).filter(Boolean) }, ...common, mediaId: mediaId || null };
  const previewRequest = useMutation({
    mutationFn: () => write(owner, 'studio/preview', studioPreview, draftFields), onSuccess: setPreview,
  });
  const generate = useMutation({ mutationFn: () => write(owner, 'studio/ai/generate', studioGenerated, {
    ...common, channel: values.channel, language: values.language, tone, length, instructions, audience: 'GENERAL',
    kind: values.category === 'FESTIVAL_GREETING' ? 'GREETING' : promotionId ? 'PROMOTION' : 'AWARENESS',
  }) });
  const save = useMutation({
    mutationFn: (target: 'campaign' | 'template') => write(owner, 'studio/save', studioSave, {
      ...draftFields, name, target,
      ...(target === 'campaign' ? { existing, audienceId: audienceId || null, accountId: accountId || null } : { mediaId: null }),
    }),
    onSuccess: row => {
      setSaved(row); submit.reset();
      if (row.target === 'campaign' && row.revision !== undefined && row.updatedAt) {
        setExisting({ id: row.id, revision: row.revision, updatedAt: row.updatedAt });
      }
      void refresh();
    },
  });
  const submit = useMutation({
    mutationFn: (revision: Revision) => write(owner, 'studio/' + revision.id + '/submit', z.object({ id: z.string().uuid(), status: z.string() }),
      { channel: values.channel, revision: revision.revision, updatedAt: revision.updatedAt }),
    onSuccess: () => void refresh(),
  });
  function clearPreview() { setPreview(undefined); setSaved(undefined); submit.reset(); }
  function changeContent(update: Partial<Content>) {
    setValues(previous => ({ ...previous, ...update }));
    clearPreview();
  }
  function chooseChannel(channel: Channel) {
    setExisting(undefined); setTemplateId(''); setAccountId(''); setMediaId(''); setAudienceId('');
    setPages(previous => ({ ...previous, template: 1, draft: 1 }));
    setValues(previous => ({ ...emptyContent(channel), category: previous.category, language: previous.language }));
    clearPreview();
  }
  function chooseTemplate(id: string) {
    setTemplateId(id);
    const item = templates.data?.items.find(row => row.id === id);
    if (item) { setValues(content.parse(item)); clearPreview(); }
  }
  function chooseDraft(id: string) {
    const row = values.channel === 'EMAIL' ? emailDrafts.data?.items.find(item => item.id === id) : posts.data?.items.find(item => item.id === id);
    if (!row) { setExisting(undefined); clearPreview(); return; }
    setExisting({ id: row.id, revision: row.revision, updatedAt: row.updatedAt });
    setName(row.name);
    setEvent({ eventId: row.event?.id ?? '', eventOccurrenceOn: row.eventOccurrenceOn });
    setPromotionId(row.promotion?.id ?? '');
    setTemplateId('');
    if ('platform' in row) {
      setAccountId(row.account?.id ?? ''); setMediaId(row.media?.id ?? ''); setAudienceId('');
      setValues({ ...emptyContent(row.platform), body: row.content.caption, hashtags: row.content.hashtags,
        ctaText: row.content.callToAction, language: row.content.language });
    } else {
      setAudienceId(row.audience?.id ?? ''); setMediaId(''); setAccountId('');
      setValues({ ...emptyContent(), subject: row.content.subject, body: row.content.body,
        textBody: row.content.textBody, language: row.content.language });
    }
    clearPreview();
  }

  const isEmail = values.channel === 'EMAIL';
  const drafts = isEmail ? emailDrafts.data : posts.data;
  const draftOptions = optionsOf(drafts?.items);
  const error = submit.error || save.error || generate.error || previewRequest.error;
  const busy = save.isPending || submit.isPending || previewRequest.isPending || generate.isPending;
  const activeOffer = preview?.offer;
  const mark = brand.data;
  return <section className="space-y-4">
    {mark && (mark.companyName || mark.logo) && <Card>
      <div className="flex flex-wrap items-center gap-3">
        {mark.logo && <img alt={t('companyLogo')} src={mark.logo} className="max-h-12 max-w-36 object-contain" />}
        <div><strong>{mark.companyName}</strong>{mark.contactNumber && <div>{mark.contactNumber}</div>}{mark.website && <div className="break-all">{mark.website}</div>}</div>
        {mark.brandColor && <span className="h-5 w-5 rounded border" style={{ backgroundColor: mark.brandColor }} title={mark.brandColor} />}
      </div>
    </Card>}
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Card title={t('editor')}>
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Select label={t('channel')} value={values.channel} disabled={!writable || busy || !!existing}
              options={channels.map(channel => [channel, t('channelNames.' + channel)])} onChange={value => chooseChannel(value as Channel)} />
            <Select label={t('contentType')} value={values.category} disabled={!writable || busy}
              options={templateCategories.map(category => [category, t('categories.' + category)])}
              onChange={value => changeContent({ category: value as Content['category'] })} />
          </div>
          <Select label={t('existingDraft')} value={existing?.id ?? ''} disabled={!writable || busy} all={t('newDraft')}
            options={existing && !draftOptions.some(([id]) => id === existing.id) ? [[existing.id, name], ...draftOptions] : draftOptions} onChange={chooseDraft} />
          <Pager page={pages.draft} total={drafts?.total} setPage={page('draft')} />
          <label className="grid gap-1">{t('name')}<input className={inputClass} value={name} maxLength={120} disabled={!writable || busy}
            onChange={e => { setName(e.target.value); setSaved(undefined); }} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <EventSelect {...props} label={t('event')} none={t('none')} value={event} onChange={value => { setEvent(value); clearPreview(); }} />
            </div>
            <div className="min-w-0">
              <Select label={t('promotion')} value={promotionId} all={t('none')} disabled={!writable || busy}
                options={optionsOf(offers.data?.items.filter(row => row.approval?.status === 'APPROVED'))}
                onChange={value => { setPromotionId(value); clearPreview(); }} />
              <Pager page={pages.promotion} total={offers.data?.total} setPage={page('promotion')} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Select label={t('template')} value={templateId} all={t('none')} disabled={!writable || busy}
                options={optionsOf(templates.data?.items)} onChange={chooseTemplate} />
              <Pager page={pages.template} total={templates.data?.total} setPage={page('template')} />
            </div>
            {isEmail ? <div className="min-w-0"><Select label={t('audience')} value={audienceId} all={t('none')} disabled={!writable || busy}
              options={optionsOf(audiences.data?.items)} onChange={value => { setAudienceId(value); setSaved(undefined); }} />
              <Pager page={pages.audience} total={audiences.data?.total} setPage={page('audience')} /></div> :
              <Select label={t('account')} value={accountId} all={t('none')} disabled={!writable || busy}
                options={(accounts.data?.items ?? []).filter(a => a.platform === values.channel && usable(a)).map(a => [a.id, a.displayName])}
                onChange={value => { setAccountId(value); setSaved(undefined); }} />}
          </div>
          {!isEmail && <div><Select label={t('media')} value={mediaId} all={t('none')} disabled={!writable || busy}
            options={(images.data?.items ?? []).map(image => [image.id, image.filename])}
            onChange={value => { setMediaId(value); clearPreview(); }} />
            <Pager page={pages.media} total={images.data?.total} setPage={page('media')} /></div>}
          <Select label={t('language')} value={values.language} disabled={!writable || busy}
            options={[[ 'en', t('english') ], [ 'hi', t('hindi') ]]} onChange={value => changeContent({ language: value as Content['language'] })} />
          {isEmail && <label className="grid gap-1">{t('subject')}<input className={inputClass} maxLength={240} value={values.subject ?? ''}
            disabled={!writable || busy} onChange={e => changeContent({ subject: e.target.value })} /></label>}
          <label className="grid gap-1">{t(isEmail ? 'body' : 'caption')}
            <Input.TextArea value={values.body} rows={5} maxLength={6000} disabled={!writable || busy}
              onChange={e => changeContent({ body: e.target.value })} /></label>
          {isEmail ? <label className="grid gap-1">{t('plain')}
            <Input.TextArea value={values.textBody ?? ''} rows={2} maxLength={6000} disabled={!writable || busy}
              onChange={e => changeContent({ textBody: e.target.value || null })} /></label> :
            <label className="grid gap-1">{t('hashtags')}<input className={inputClass} value={values.hashtags.join(',')} disabled={!writable || busy}
              onChange={e => changeContent({ hashtags: e.target.value ? e.target.value.split(',') : [] })} /></label>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">{t('cta')}<input className={inputClass} value={values.ctaText ?? ''} disabled={!writable || busy}
              onChange={e => changeContent({ ctaText: e.target.value || null })} /></label>
            <label className="grid gap-1">{t('ctaUrl')}<input className={inputClass} value={values.ctaUrl ?? ''} disabled={!writable || busy}
              onChange={e => changeContent({ ctaUrl: e.target.value || null })} /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => previewRequest.mutate()} disabled={busy || !values.body.trim()}>{t('preview')}</Button>
            <Button variant="primary" onClick={() => save.mutate('campaign')} disabled={!writable || busy || !name.trim()}>{t('saveDraft')}</Button>
            <Button onClick={() => save.mutate('template')} disabled={!writable || busy || !name.trim()}>{t('saveTemplate')}</Button>
            <Button onClick={() => { setCopyFailed(false); void navigator.clipboard.writeText([values.subject, values.textBody || values.body, values.ctaText, values.hashtags.join(' ')].filter(Boolean).join('\n')).catch(() => setCopyFailed(true)); }}
              disabled={!values.body}>{t('copy')}</Button>
          </div>
          {copyFailed && <p role="alert">{t('copyFailed')}</p>}
          {saved && <p role="status">{t(saved.target === 'campaign' ? 'savedDraft' : 'savedTemplate')}</p>}
          {existing && <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate(access.base + (isEmail ? '/emails' : '/social-posts') + '?draft=' + existing.id)}>{t('openComposer')}</Button>
            {saved?.target === 'campaign' && !submit.isSuccess && <Button onClick={() => submit.mutate(existing)} disabled={!writable || busy}>{t('submit')}</Button>}
          </div>}
          {submit.isSuccess && <p role="status">{t('submitted')}</p>}
          {error && <p role="alert">{t('errors.' + errorCode(error), { defaultValue: t('failed') })}</p>}
        </div>
      </Card>
      <div className="min-w-0 space-y-4">
        <Card title={t('assistant')}>
          <div className="grid gap-3">
            <p role="status">{availability.isError ? t('failed') : t('aiStatus.' + (availability.data?.reason ?? 'LOADING'))}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label={t('tone')} value={tone} options={tones.map(item => [item, t('tones.' + item)])} onChange={value => setTone(value as typeof tone)} />
              <Select label={t('length')} value={length} options={lengths.map(item => [item, t('lengths.' + item)])} onChange={value => setLength(value as typeof length)} />
            </div>
            <label className="grid gap-1">{t('instructions')}
              <Input.TextArea value={instructions} maxLength={400} rows={2} onChange={e => setInstructions(e.target.value)} /></label>
            <Button onClick={() => generate.mutate()} disabled={!writable || busy || !availability.data?.available}>{t('generate')}</Button>
            {generate.data?.variations.map((item, index) => <div key={index} className="grid gap-2 rounded border p-3 dark:border-gray-700">
              <strong>{t('variation', { number: index + 1 })}</strong>
              {item.subject && <span>{item.subject}</span>}
              <p className="break-words">{item.textBody || item.body}</p>
              <Button size="compact" disabled={!writable || busy || item.channel !== values.channel}
                onClick={() => { setValues(item); clearPreview(); }}>{t('useVariation')}</Button>
            </div>)}
          </div>
        </Card>
        <Card title={t('preview')}>
          {preview ? <div className="grid gap-3">
            {preview.event && <p>{preview.event.name} · {preview.event.on}</p>}
            {activeOffer?.discount && <p>{activeOffer.discount} · {activeOffer.validUntil}</p>}
            {preview.warnings.map(warning => <p role="status" key={warning}>{t('warnings.' + warning)}</p>)}
            {preview.sampled.length > 0 && <p>{t('sampled')}</p>}
            {preview.missing.length > 0 && <p role="status">{t('missing', { variables: preview.missing.join(', ') })}</p>}
            {preview.subject && <strong>{preview.subject}</strong>}
            {preview.html && <iframe className="h-52 w-full rounded border" title={t('preview')} sandbox="" srcDoc={frame(preview.html)} />}
            {picture.url && <img src={picture.url} alt={preview.media?.altText ?? preview.media?.filename ?? ''} className="max-h-64 max-w-full object-contain" />}
            {picture.isError && <p role="status">{t('mediaUnavailable')}</p>}
            {preview.caption && <p className="whitespace-pre-wrap break-words">{preview.caption}</p>}
            {preview.text && <details><summary>{t('plain')}</summary><p className="whitespace-pre-wrap break-words">{preview.text}</p></details>}
          </div> : <p>{t('noPreview')}</p>}
        </Card>
      </div>
    </div>
  </section>;
}
