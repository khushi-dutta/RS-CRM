// Lead has no map link column, so a link is kept at the end of the address as "(Map: ...)".
const MAP_SUFFIX = /\s*\(Map: ([^)]*)\)\s*$/;

export const splitAddress = (stored?: string | null) => ({
  address: stored ? stored.replace(MAP_SUFFIX, '').trim() || null : null,
  mapLink: stored?.match(MAP_SUFFIX)?.[1] || null,
});

export const joinAddress = (address?: string | null, mapLink?: string | null) =>
  [address?.trim(), mapLink?.trim() && `(Map: ${mapLink.trim()})`].filter(Boolean).join(' ') || null;

// Lead has no follow-up column either: the date lives in the metadata of its latest follow-up event.
export const followUpEvent = (followUpAt: Date) => ({
  eventType: 'FOLLOW_UP_SCHEDULED',
  description: `Follow-up scheduled for ${followUpAt.toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
  })}`,
  metadata: { followUpAt: followUpAt.toISOString() },
});
