import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dateName, useEvents, type Workspace } from './events';
import { Pager, Select } from './library-ui';

// A yearly event appears once for every year, so the choice is the event together with its date.
export type EventChoice = { eventId: string; eventOccurrenceOn: string | null };
const keyOf = (id: string, on: string | null) => id && id + '|' + (on ?? '');

export function EventSelect({ owner, access, label, none, value, name, onChange }: Workspace & { label: string; none: string; value: EventChoice; name?: string; onChange: (choice: EventChoice) => void }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.sched' });
  const [page, setPage] = useState(1);
  const [chosen, setChosen] = useState<[string, string]>();
  const { data, isError } = useEvents({ owner, access }, 'events/upcoming', { limit: 20, page });
  const options = (data?.items ?? []).map(e => [keyOf(e.id, e.on), e.name + ' · ' + dateName(e.on, i18n.language) + (e.status === 'VERIFIED' ? '' : ' · ' + t('unverified'))] as [string, string]);
  const key = keyOf(value.eventId, value.eventOccurrenceOn);
  // The current choice stays visible on every page of the list. An older record can have no date.
  if (key && !options.some(([k]) => k === key))
    options.unshift(chosen?.[0] === key ? chosen : [key, (name ?? '') + ' · ' + (value.eventOccurrenceOn ? dateName(value.eventOccurrenceOn, i18n.language) : t('noYear'))]);
  return <div className="space-y-2 min-w-0" data-event-select>
    <Select label={label} value={key} all={none} options={options} onChange={v => {
      setChosen(options.find(([k]) => k === v));
      const [id, on] = v.split('|');
      onChange({ eventId: id, eventOccurrenceOn: on || null });
    }} />
    <Pager page={page} total={data?.total} setPage={setPage} />
    {isError && <p role="alert">{t('eventsFailed')}</p>}
  </div>;
}
export function EventDate({ name, on, empty }: { name?: string; on: string | null; empty: string }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'marketing.sched' });
  return <>{name ? name + ' · ' + (on ? dateName(on, i18n.language) : t('noYear')) : empty}</>;
}
