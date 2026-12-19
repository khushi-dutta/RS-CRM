import { useAuthStore } from '../store/authStore';

const key = (name: string) => `draft-${useAuthStore.getState().user?.id}-${name}`;

/** Work in progress on a long form, kept on this device until it is sent. */
export const readDraft = <T>(name: string): { savedAt: string; value: T } | null => {
  try {
    return JSON.parse(localStorage.getItem(key(name)) || 'null');
  } catch {
    return null;
  }
};

export const saveDraft = (name: string, value: unknown) => {
  try {
    localStorage.setItem(key(name), JSON.stringify({ savedAt: new Date().toISOString(), value }));
  } catch {
    // The device has no room left; the form itself still works
  }
};

export const clearDraft = (name: string) => localStorage.removeItem(key(name));
