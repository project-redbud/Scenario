import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as api from './api';

type AuthStatus = 'checking' | 'locked' | 'authed';

interface AuthValue {
  status: AuthStatus;
  login: (key: string) => Promise<string | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('checking');

  useEffect(() => {
    let alive = true;
    api
      .checkSession()
      .then((session) => {
        if (alive) setStatus(session.authed ? 'authed' : 'locked');
      })
      .catch(() => {
        if (alive) setStatus('locked');
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => setStatus('locked');
    window.addEventListener('scenario:unauthorized', onUnauthorized);
    return () => window.removeEventListener('scenario:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (key: string) => {
    try {
      await api.login(key);
      setStatus('authed');
      return null;
    } catch (error) {
      if (error instanceof TypeError) return '无法连接到服务，请确认后端已启动';
      return error instanceof Error ? error.message : '登录失败';
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* 忽略网络错误，本地直接锁定 */
    }
    setStatus('locked');
  }, []);

  const value = useMemo<AuthValue>(
    () => ({ status, login, logout }),
    [status, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth 必须在 AuthProvider 内部使用');
  return value;
}
