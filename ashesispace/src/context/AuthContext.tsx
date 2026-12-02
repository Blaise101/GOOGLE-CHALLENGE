import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { CheckInRecord, PublicUser } from '../../shared/types';
import { api, setAuthToken } from '../lib/api';

interface AuthContextValue {
  user: PublicUser | null;
  activeCheckIn: CheckInRecord | null;
  adminExists: boolean;
  demoMode: boolean;
  refreshSession: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<PublicUser>;
  register: (payload: {
    name: string;
    email: string;
    password: string;
    studentId?: string;
  }) => Promise<PublicUser>;
  claimAdmin: (payload: {
    name: string;
    email: string;
    password: string;
  }) => Promise<PublicUser>;
  logout: () => void;
  setActiveCheckIn: (checkIn: CheckInRecord | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [activeCheckIn, setActiveCheckIn] = useState<CheckInRecord | null>(null);
  const [adminExists, setAdminExists] = useState<boolean>(true);
  const [demoMode, setDemoMode] = useState<boolean>(true);

  const refreshBootstrap = useCallback(async () => {
    try {
      const status = await api.getBootstrapStatus();
      setAdminExists(status.adminExists);
      setDemoMode(status.demoMode);
    } catch {
      // ignore transient startup failures
    }
  }, []);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap]);

  const refreshSession = useCallback(async () => {
    if (!user) return;
    try {
      const data = await api.getMe();
      setUser(data.user);
      setActiveCheckIn(data.activeCheckIn);
    } catch {
      // session expired or invalid
    }
  }, [user]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setAuthToken(res.token);
    setUser(res.user);
    setActiveCheckIn(res.activeCheckIn);
    return res.user;
  }, []);

  const register = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      studentId?: string;
    }) => {
      const res = await api.register(payload);
      setAuthToken(res.token);
      setUser(res.user);
      setActiveCheckIn(null);
      return res.user;
    },
    [],
  );

  const claimAdmin = useCallback(
    async (payload: { name: string; email: string; password: string }) => {
      const res = await api.claimAdmin(payload);
      setAuthToken(res.token);
      setUser(res.user);
      setActiveCheckIn(null);
      setAdminExists(true);
      return res.user;
    },
    [],
  );

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
    setActiveCheckIn(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        activeCheckIn,
        adminExists,
        demoMode,
        refreshSession,
        refreshBootstrap,
        login,
        register,
        claimAdmin,
        logout,
        setActiveCheckIn,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
