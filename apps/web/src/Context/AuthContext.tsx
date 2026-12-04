import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  type ReactNode,
} from 'react';
import { APIManager } from '../API/ApiManager';
import { APIMethods } from '../API/ApiMethods';
import type { User, UserProfile, SessionResponseDto } from '../API/responses.interfaces';
import type { LoginParams, CreateUserParams, UpdateUserParams } from '../API/requests.interfaces';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  sessions: SessionResponseDto[];
  login: (credentials: LoginParams) => Promise<{ success: boolean; message?: string }>;
  signup: (params: CreateUserParams) => Promise<{ success: boolean; message?: string }>;
  updateUserProfile: (params: UpdateUserParams) => Promise<{ success: boolean; message?: string; user?: User }>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  refreshAuth: () => Promise<boolean>;
  fetchSessions: () => Promise<void>;
  revokeSession: (sid: string) => Promise<boolean>;
  revokeOtherSessions: () => Promise<boolean>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [sessions, setSessions] = useState<SessionResponseDto[]>([]);

  const initialized = useRef(false);
  const isAuthenticatedRef = useRef(isAuthenticated);
  let refreshPromise: Promise<boolean> | null = null;

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  const clearAuthState = () => {
    setUser(null);
    setIsAuthenticated(false);
    setSessions([]);
  };

  const refreshAuth = async (): Promise<boolean> => {
    try {
      const response = await APIManager.refresh(true);
      if (response.ok) {
        const profileResponse = await APIManager.getProfile(true);
        if (profileResponse.ok) {
          const data = (await profileResponse.json()) as UserProfile;
          setUser(data.user);
          setIsAuthenticated(true);
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  const logout = async (): Promise<void> => {
    try {
      await APIManager.logout(true);
    } catch {
      // Ignore network errors on logout
    } finally {
      clearAuthState();
    }
  };

  useEffect(() => {
    APIMethods.errorHandler = async (status: number) => {
      if (status === 403) {
        if (!refreshPromise) {
          refreshPromise = refreshAuth();
        }
        const refreshed = await refreshPromise;
        refreshPromise = null;
        if (!refreshed) {
          await logout();
        }
        return refreshed;
      }
      if (status === 401) {
        if (isAuthenticatedRef.current) {
          await logout();
        }
        return false;
      }
      return false;
    };

    return () => {
      APIMethods.errorHandler = null;
    };
  }, []);

  const checkAuth = async (): Promise<void> => {
    setLoading(true);
    try {
      const response = await APIManager.getProfile(true);
      if (response.ok) {
        const data = (await response.json()) as UserProfile;
        setUser(data.user);
        setIsAuthenticated(true);
        return;
      }

      if (response.status === 403) {
        const refreshed = await refreshAuth();
        if (refreshed) return;
      }

      clearAuthState();
    } catch {
      clearAuthState();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!initialized.current) {
      initialized.current = true;
      checkAuth();
    }
  }, []);

  const login = async (credentials: LoginParams): Promise<{ success: boolean; message?: string }> => {
    try {
      const response = await APIManager.login(credentials, true);
      if (response.ok) {
        const profileResponse = await APIManager.getProfile();
        if (profileResponse.ok) {
          const profileData = (await profileResponse.json()) as UserProfile;
          setUser(profileData.user);
          setIsAuthenticated(true);
          return { success: true };
        } else {
          return { success: false, message: 'Failed to load user profile' };
        }
      }

      const errorData = (await response.json().catch(() => ({}))) as { message?: string | string[] };
      const message = Array.isArray(errorData.message)
        ? errorData.message.join(', ')
        : errorData.message || 'Login failed';
      return { success: false, message };
    } catch {
      return { success: false, message: 'Network connection failed' };
    }
  };

  const signup = async (params: CreateUserParams): Promise<{ success: boolean; message?: string }> => {
    try {
      const response = await APIManager.signup(params, true);
      if (response.ok) {
        return { success: true };
      }

      const errorData = (await response.json().catch(() => ({}))) as { message?: string | string[] };
      const message = Array.isArray(errorData.message)
        ? errorData.message.join(', ')
        : errorData.message || 'Signup failed';
      return { success: false, message };
    } catch {
      return { success: false, message: 'Network connection failed' };
    }
  };

  const updateUserProfile = async (
    params: UpdateUserParams,
  ): Promise<{ success: boolean; message?: string; user?: User }> => {
    if (!user?.id) {
      return { success: false, message: 'User not logged in' };
    }
    try {
      const response = await APIManager.updateUser(user.id, params, false);
      if (response.ok) {
        const updated = (await response.json()) as User;
        setUser((prev) => (prev ? { ...prev, ...updated } : updated));
        return { success: true, user: updated };
      }

      const errorData = (await response.json().catch(() => ({}))) as { message?: string | string[] };
      const message = Array.isArray(errorData.message)
        ? errorData.message.join(', ')
        : errorData.message || 'Profile update failed';
      return { success: false, message };
    } catch {
      return { success: false, message: 'Network connection failed' };
    }
  };

  const fetchSessions = async (): Promise<void> => {
    try {
      const response = await APIManager.getSessions(false);
      if (response.ok) {
        const data = (await response.json()) as SessionResponseDto[];
        setSessions(data);
      }
    } catch {
      // Keep existing sessions if fetch fails
    }
  };

  const revokeSession = async (sid: string): Promise<boolean> => {
    try {
      const response = await APIManager.revokeSession(sid, false);
      if (response.ok) {
        setSessions((prev) => prev.filter((s) => s.sid !== sid));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const revokeOtherSessions = async (): Promise<boolean> => {
    try {
      const response = await APIManager.revokeOtherSessions(false);
      if (response.ok) {
        setSessions((prev) => prev.filter((s) => s.isCurrent));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        loading,
        sessions,
        login,
        signup,
        updateUserProfile,
        logout,
        checkAuth,
        refreshAuth,
        fetchSessions,
        revokeSession,
        revokeOtherSessions,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
