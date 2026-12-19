import { useContext, useEffect } from 'react';
import { UNSAFE_NavigationContext } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

const QUESTION = 'You have changes that are not saved. Leave without saving them?';

/**
 * Asks before the person leaves a page that has unsaved changes: closing or reloading the tab,
 * and moving to another page of the CRM.
 */
export function useUnsavedChanges(dirty: boolean) {
  const { navigator } = useContext(UNSAFE_NavigationContext);

  useEffect(() => {
    if (!dirty) return;

    const onUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);

    // This router version has no way to hold back a move, so the two ways to make one ask first
    const { push, replace } = navigator;
    const ask = () => !useAuthStore.getState().accessToken || window.confirm(QUESTION);
    navigator.push = (...args) => { if (ask()) push.apply(navigator, args); };
    navigator.replace = (...args) => { if (ask()) replace.apply(navigator, args); };

    return () => {
      window.removeEventListener('beforeunload', onUnload);
      navigator.push = push;
      navigator.replace = replace;
    };
  }, [dirty, navigator]);
}
