import { useSyncExternalStore } from 'react';

const phone = typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)') : null;

const subscribe = (onChange: () => void) => {
  phone?.addEventListener('change', onChange);
  return () => phone?.removeEventListener('change', onChange);
};

/** True below Tailwind's "sm" width, so that a screen can lay itself out differently on a phone. */
export const useIsPhone = () => useSyncExternalStore(subscribe, () => phone?.matches ?? false, () => false);
