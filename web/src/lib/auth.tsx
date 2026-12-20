import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, setUnauthorizedHandler, type User } from './api';

interface AppStatus {
  setupRequired: boolean;
  user: User | null;
  lidarrReady: boolean;
}

interface AuthContextValue extends AppStatus {
  loading: boolean;
  refresh: () => Promise<void>;
  setUser: (user: User | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus>({ setupRequired: false, user: null, lidarrReady: false });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setStatus(await api<AppStatus>('/status'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    setUnauthorizedHandler(() => setStatus((s) => ({ ...s, user: null })));
  }, [refresh]);

  const value: AuthContextValue = {
    ...status,
    loading,
    refresh,
    setUser: (user) => setStatus((s) => ({ ...s, user, setupRequired: false })),
    logout: async () => {
      await api('/auth/logout', { method: 'POST' });
      setStatus((s) => ({ ...s, user: null }));
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
