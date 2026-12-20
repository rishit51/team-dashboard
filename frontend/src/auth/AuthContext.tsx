import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { configureApiClient } from '../api/client';
import { authApi } from '../api/endpoints';
import { ApiError } from '../api/errors';
import type { RegisterRequest, UserRead } from '../types/api';

const SESSION_STORAGE_KEY = 'team_dashboard_session';

function isValidUserRead(profile: UserRead | null | undefined): profile is UserRead {
  return Boolean(
    profile &&
      typeof profile.id === 'number' &&
      typeof profile.email === 'string' &&
      typeof profile.name === 'string',
  );
}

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
  const resolvedTokenRef = useRef<string | null>(null);

  const updateSession = useCallback((next: AuthSession | null) => {
    sessionRef.current = next;
    setSession(next);
    writeStoredSession(next);
  }, []);

  const handleUnauthorized = useCallback(() => {
    if (!sessionRef.current) return;
    resolvedTokenRef.current = null;
    updateSession(null);
    setSessionExpired(true);
    queryClient.clear();
  }, [queryClient, updateSession]);

  // Configure synchronously so initial renders on protected routes have the token immediately.
  configureApiClient({
    getToken: () => sessionRef.current?.token ?? null,
    onUnauthorized: handleUnauthorized,
  });

  const applyServerProfile = useCallback(
    (token: string, profile: UserRead) => {
      const current = sessionRef.current;
      if (!current || current.token !== token) return;
      if (
        current.userId === profile.id &&
        current.name === profile.name &&
        current.email === profile.email
      ) {
        return;
      }
      updateSession({
        ...current,
        userId: profile.id,
        name: profile.name,
        email: profile.email,
      });
    },
    [updateSession],
  );

  // Resolve user profile from the server when restoring a stored session.
  useEffect(() => {
    const token = session?.token ?? null;
    if (!token) {
      resolvedTokenRef.current = null;
      return;
    }
    if (resolvedTokenRef.current === token) {
      return;
    }
    resolvedTokenRef.current = token;
    const controller = new AbortController();
    let settled = false;

    authApi
      .me(controller.signal)
      .then((profile) => {
        settled = true;
        if (!controller.signal.aborted && isValidUserRead(profile)) {
          applyServerProfile(token, profile);
        }
      })
      .catch(() => {
        settled = true;
        // 401 is handled by apiRequest's onUnauthorized callback.
      });

    return () => {
      controller.abort();
      if (!settled && resolvedTokenRef.current === token) {
        resolvedTokenRef.current = null;
      }
    };
  }, [session?.token, applyServerProfile]);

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
      resolvedTokenRef.current = res.access_token;
      updateSession({
        token: res.access_token,
        email: normalizedEmail,
        userId: sameUser ? prev.userId : undefined,
        name: sameUser ? prev.name : undefined,
      });
      try {
        const profile = await authApi.me();
        if (isValidUserRead(profile)) {
          applyServerProfile(res.access_token, profile);
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          throw err;
        }
      }
    },
    [applyServerProfile, queryClient, updateSession],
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
        resolvedTokenRef.current = loginRes.access_token;
        updateSession({
          token: loginRes.access_token,
          email: user.email,
          userId: user.id,
          name: user.name,
        });
        try {
          const profile = await authApi.me();
          if (isValidUserRead(profile)) {
            applyServerProfile(loginRes.access_token, profile);
          }
        } catch {
          // Profile is already populated from registration response.
        }
        return { autoLoggedIn: true };
      } catch {
        return { autoLoggedIn: false };
      }
    },
    [applyServerProfile, queryClient, updateSession],
  );

  const logout = useCallback(async () => {
    try {
      if (sessionRef.current?.token) {
        await authApi.logout();
      }
    } catch {
      // Clear local session regardless of server logout errors (e.g. already expired token)
    } finally {
      resolvedTokenRef.current = null;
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
