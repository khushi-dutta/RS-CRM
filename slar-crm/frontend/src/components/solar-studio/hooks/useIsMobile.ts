// =============================================================================
// useIsMobile — reactive viewport-width breakpoint hook
// -----------------------------------------------------------------------------
// Returns true when the viewport is at or below `breakpoint` px (default 768).
// Used by components that build their layout with inline styles (and therefore
// can't rely on CSS media queries) so they can adapt on phones/tablets.
// =============================================================================

import { useEffect, useState } from 'react';

export function useIsMobile(breakpoint = 768): boolean {
  const query = `(max-width: ${breakpoint}px)`;

  const getMatch = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false;

  const [isMobile, setIsMobile] = useState<boolean>(getMatch);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(query);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    // Sync immediately in case it changed between render and effect
    setIsMobile(mql.matches);
    // Safari < 14 uses addListener/removeListener
    if (mql.addEventListener) {
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
    mql.addListener(handler);
    return () => mql.removeListener(handler);
  }, [query]);

  return isMobile;
}
