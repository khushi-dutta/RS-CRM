import axios from 'axios';
import { useAuthStore } from '../store/authStore';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:4000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Another tab may have renewed the session: take its tokens, so this tab does not use one that was swapped out
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === 'slarcrm-auth') void useAuthStore.persist.rehydrate();
  });
}

/** Thrown when the server refused the session, so the user has to sign in again. */
class SessionEnded extends Error {}

let refreshing: Promise<string> | null = null;

/** Renews the session once, however many requests failed at the same moment. */
function renewSession(): Promise<string> {
  refreshing ??= (async () => {
    const { refreshToken, accessToken } = useAuthStore.getState();
    if (!refreshToken) throw new SessionEnded('No refresh token');
    try {
      const { data } = await axios.post(
        `${api.defaults.baseURL}/auth/refresh`,
        { refreshToken },
        { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined },
      );
      useAuthStore.getState().setTokens(data.accessToken, data.refreshToken, data.user);
      return data.accessToken as string;
    } catch (err: any) {
      const status = err?.response?.status;
      // Only a clear answer from the server ends the session. A dropped connection or a server error does not.
      if (status === 400 || status === 401) throw new SessionEnded('Session ended');
      throw err;
    }
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (!originalRequest) return Promise.reject(error);

    // Do not attempt to refresh if the request was to the auth endpoints themselves
    if (originalRequest.url?.includes('/auth/login') || originalRequest.url?.includes('/auth/refresh')) {
      return Promise.reject(error);
    }

    if (error.response?.status === 403 && error.response?.data?.error?.code === 'PASSWORD_CHANGE_REQUIRED') {
      useAuthStore.getState().setMustChangePassword(true);
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      const sentWith = originalRequest.headers?.Authorization;
      const current = useAuthStore.getState().accessToken;
      try {
        // A request that started before another one renewed the session only needs the new token
        const token = current && sentWith !== `Bearer ${current}` ? current : await renewSession();
        if (originalRequest.headers) originalRequest.headers.Authorization = `Bearer ${token}`;
        return api(originalRequest);
      } catch (refreshError) {
        if (refreshError instanceof SessionEnded) {
          useAuthStore.getState().logout();
          if (window.location.pathname !== '/login') window.location.href = '/login';
        }
        return Promise.reject(refreshError instanceof SessionEnded ? error : refreshError);
      }
    }
    return Promise.reject(error);
  }
);

/** Signs this device out on the server, then here. The other devices stay signed in. */
export async function signOut() {
  const { refreshToken } = useAuthStore.getState();
  try {
    await api.post('/auth/logout', { refreshToken });
  } catch {
    // Signed out here even if the server could not be reached; the token then simply runs out
  }
  useAuthStore.getState().logout();
}

/** Every record of a paged list. Screens that search and count on their own need the whole list. */
export async function getAllPages<T>(url: string): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const { data } = await api.get(url, { params: { page, limit: 1000 } });
    rows.push(...(data.data || []));
    pages = data.pagination?.totalPages ?? 1;
  }
  return rows;
}
