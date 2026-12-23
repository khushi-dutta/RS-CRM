import { useTranslation } from 'react-i18next';
import { Badge, Card } from '../components/ui';
import type { Workspace } from './events';
import { useScoped } from './library-api';
import { Loading } from './library-ui';
import { platformName, preview, useImage } from './social-api';

export function Picture({ owner, access, id, alt, className }: Workspace & { id: string; alt: string; className?: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const { url, isError } = useImage({ owner, access }, id);
  if (isError) return <p role="alert" className="m-0 p-3">{t('imageError')}</p>;
  return url ? <img src={url} alt={alt} className={className ?? 'block w-full h-auto'} /> : <div role="status" className="p-3">{t('loadingImage')}</div>;
}

// An approximate layout. Text is shown as text only, exactly as it would be handed to the platform.
export function PostPreview({ owner, access, id }: Workspace & { id: string }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing.socialPosts' });
  const { t: l } = useTranslation(undefined, { keyPrefix: 'marketing.library' });
  const query = useScoped({ owner, access }, 'social/posts/' + id + '/preview', preview);
  const out = query.data;
  if (!out) return <Card title={l('safePreview')}><Loading query={query} /></Card>;
  const picture = out.media && <Picture owner={owner} access={access} id={out.media.id} alt={out.media.altText ?? t('noAlt')} />;
  const words = <p className="m-0 px-3 py-2 whitespace-pre-wrap break-words">{out.caption}</p>;
  const problems = (['account','image','caption'] as const).flatMap(part => out.problems[part].map(code => t('part.' + part) + ': ' + t('reason.' + code, { defaultValue: code })));
  return <Card title={l('safePreview')}><div role="region" aria-label={l('safePreview')} className="space-y-3 text-sm">
    {!!out.sampled.length && <p role="alert" className="m-0">{l('missingValues')}: {out.sampled.map(v => l('variable.' + v)).join(', ')}. {t('sampledHelp')}</p>}
    {out.warnings.map(w => <p key={w} role="alert" className="m-0">{l('warning.' + w)}</p>)}
    {!!problems.length && <ul role="alert" className="m-0 pl-5" data-problems>{problems.map(v => <li key={v}>{v}</li>)}</ul>}
    <article data-preview={out.platform} className="mx-auto max-w-md overflow-hidden rounded-xl border border-current/20 bg-white text-gray-900">
      <header className="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-2"><strong className="min-w-0 break-words">{out.account?.displayName ?? t('noAccount')}</strong>
        <span className="text-xs">{platformName[out.platform]}</span>{out.account?.synthetic && <Badge variant="warning">{t('synthetic')}</Badge>}</header>
      {out.platform === 'INSTAGRAM' ? <>{picture ?? <p className="m-0 p-6 text-center bg-gray-100">{t('noImage')}</p>}{words}</> : <>{words}{picture}</>}
    </article>
    <p className="m-0">{t('previewHelp')}</p>
  </div></Card>;
}
