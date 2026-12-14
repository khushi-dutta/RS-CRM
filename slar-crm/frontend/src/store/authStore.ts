import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { UserRole } from '@slar-crm/shared';

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
  dealerId: string | null;
  zoneId: string | null;
  mustChangePassword?: boolean;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  login: (accessToken: string, refreshToken: string, user: AuthUser) => void;
  setTokens: (accessToken: string, refreshToken: string, user?: AuthUser) => void;
  setMustChangePassword: (mustChangePassword: boolean) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      login: (accessToken, refreshToken, user) => set({ accessToken, refreshToken, user }),
      setTokens: (accessToken, refreshToken, user) =>
        set((state) => ({ accessToken, refreshToken, user: user ?? state.user })),
      setMustChangePassword: (mustChangePassword) =>
        set((state) => ({
          user: state.user ? { ...state.user, mustChangePassword } : null,
        })),
      logout: () => set({ accessToken: null, refreshToken: null, user: null }),
    }),
    { name: 'slarcrm-auth' }
  )
);
