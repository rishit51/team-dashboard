import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { configureApiClient } from '../api/client';
import { authApi } from '../api/endpoints';
import type { RegisterRequest } from '../types/api';

const SESSION_STORAGE_KEY = 'team_dashboard_session';

export interface AuthSession {
  token: string;
  email: string;
  userId?: number;
  name?: string;
}

interface AuthContextValue {
  session: AuthSession | null;
  isAuthenticated: boolean;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  login: (email: string, password: string) => Promise<void>;
  registerAndLogin: (payload: RegisterRequest) => Promise<{ autoLoggedIn: boolean }>;
  logout: () => Promise<void>;
  enrichIdentity: (identity: { userId: number; name: string; email: string }) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (typeof parsed.token === 'string' && parsed.token && typeof parsed.email === 'string') {
      return {
        token: parsed.token,
        email: parsed.email,
        userId: typeof parsed.userId === 'number' ? parsed.userId : undefined,
        name: typeof parsed.name === 'string' ? parsed.name : undefined,
      };
    }
  } catch {
    // Ignore invalid stored session
  }
  return null;
}

function writeStoredSession(session: AuthSession | null) {
  try {
    if (session) {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<AuthSession | null>(readStoredSession);
  const [sessionExpired, setSessionExpired] = useState(false);

  const sessionRef = useRef<AuthSession | null>(session);
  sessionRef.current = session;

  const updateSession = useCallback((next: AuthSession | null) => {
    sessionRef.current = next;
    setSession(next);
    writeStoredSession(next);
  }, []);

  const handleUnauthorized = useCallback(() => {
    if (!sessionRef.current) return;
    updateSession(null);
    setSessionExpired(true);
    queryClient.clear();
  }, [queryClient, updateSession]);

  // Configure synchronously so initial renders on protected routes have the token immediately.
  configureApiClient({
    getToken: () => sessionRef.current?.token ?? null,
    onUnauthorized: handleUnauthorized,
  });

  const clearSessionExpired = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const normalizedEmail = email.trim();
      const res = await authApi.login(normalizedEmail, password);
      const prev = sessionRef.current;
      const sameUser = prev && prev.email.toLowerCase() === normalizedEmail.toLowerCase();
      queryClient.clear();
      setSessionExpired(false);
      updateSession({
        token: res.access_token,
        email: normalizedEmail,
        userId: sameUser ? prev.userId : undefined,
        name: sameUser ? prev.name : undefined,
      });
    },
    [queryClient, updateSession],
  );

  const registerAndLogin = useCallback(
    async (payload: RegisterRequest) => {
      const user = await authApi.register({
        name: payload.name.trim(),
        email: payload.email.trim(),
        password: payload.password,
      });
      try {
        const loginRes = await authApi.login(user.email, payload.password);
        queryClient.clear();
        setSessionExpired(false);
        updateSession({
          token: loginRes.access_token,
          email: user.email,
          userId: user.id,
          name: user.name,
        });
        return { autoLoggedIn: true };
      } catch {
        return { autoLoggedIn: false };
      }
    },
    [queryClient, updateSession],
  );

  const logout = useCallback(async () => {
    try {
      if (sessionRef.current?.token) {
        await authApi.logout();
      }
    } catch {
      // Clear local session regardless of server logout errors (e.g. already expired token)
    } finally {
      updateSession(null);
      setSessionExpired(false);
      queryClient.clear();
    }
  }, [queryClient, updateSession]);

  const enrichIdentity = useCallback(
    (identity: { userId: number; name: string; email: string }) => {
      const current = sessionRef.current;
      if (!current) return;
      if (
        current.userId === identity.userId &&
        current.name === identity.name &&
        current.email === identity.email
      ) {
        return;
      }
      updateSession({
        ...current,
        userId: identity.userId,
        name: identity.name,
        email: identity.email,
      });
    },
    [updateSession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAuthenticated: Boolean(session?.token),
      sessionExpired,
      clearSessionExpired,
      login,
      registerAndLogin,
      logout,
      enrichIdentity,
    }),
    [
      session,
      sessionExpired,
      clearSessionExpired,
      login,
      registerAndLogin,
      logout,
      enrichIdentity,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
