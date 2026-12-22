import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { apiService } from '../services/api';

export const AUTH_TOKEN_KEY = 'zktrust_auth_token';

export const ROLE_DASHBOARD_MAP = Object.freeze({
  ISSUER: '/issuer/dashboard',
  HOLDER: '/holder/dashboard',
  VERIFIER: '/verifier/dashboard',
  ADMIN: '/admin/dashboard',
});

export function getDashboardPathForRole(role) {
  return ROLE_DASHBOARD_MAP[String(role || '').toUpperCase()] || '/login';
}

function decodeJwtExpiryMs(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return payload.exp ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => {
    try {
      return window.localStorage.getItem(AUTH_TOKEN_KEY) || null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState(null);

  const clearSession = useCallback((notice = null) => {
    try {
      window.localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    if (notice) setAuthNotice(notice);
  }, []);

  // Restore session from backend GET /api/auth/me (backend is always source of truth)
  const refreshUser = useCallback(async () => {
    const stored = (() => {
      try {
        return window.localStorage.getItem(AUTH_TOKEN_KEY);
      } catch {
        return null;
      }
    })();

    if (!stored) {
      setUser(null);
      setToken(null);
      setLoading(false);
      return null;
    }

    const expMs = decodeJwtExpiryMs(stored);
    if (expMs && Date.now() >= expMs) {
      clearSession('Your session has expired. Please sign in again.');
      setLoading(false);
      return null;
    }

    try {
      const res = await apiService.getCurrentUser();
      if (res?.user) {
        setToken(stored);
        setUser(res.user);
        setLoading(false);
        return res.user;
      }
      clearSession();
      setLoading(false);
      return null;
    } catch {
      clearSession('Session expired or invalid. Please sign in again.');
      setLoading(false);
      return null;
    }
  }, [clearSession]);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Listen for HTTP 401 expiry events from axios interceptor
  useEffect(() => {
    const handleExpired = () => {
      clearSession('Your authentication token expired. Please sign in again.');
    };
    window.addEventListener('zktrust:auth-expired', handleExpired);
    return () => window.removeEventListener('zktrust:auth-expired', handleExpired);
  }, [clearSession]);

  // Auto-logout timer based on JWT exp claim
  useEffect(() => {
    if (!token) return undefined;
    const expMs = decodeJwtExpiryMs(token);
    if (!expMs) return undefined;
    const msRemaining = expMs - Date.now();
    if (msRemaining <= 0) {
      clearSession('Your session has expired. Please sign in again.');
      return undefined;
    }
    // Cap timeout to 24h to stay within JS setTimeout max int safety
    const timer = setTimeout(() => {
      clearSession('Your session has expired. Please sign in again.');
    }, Math.min(msRemaining, 24 * 60 * 60 * 1000));
    return () => clearTimeout(timer);
  }, [token, clearSession]);

  const login = useCallback(async ({ email, password }) => {
    const res = await apiService.loginUser({ email, password });
    try {
      window.localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    } catch {
      // ignore
    }
    setToken(res.token);
    setUser(res.user);
    setAuthNotice(null);
    return res;
  }, []);

  const register = useCallback(async ({ username, email, password, role }) => {
    const res = await apiService.registerUser({ username, email, password, role });
    try {
      window.localStorage.setItem(AUTH_TOKEN_KEY, res.token);
    } catch {
      // ignore
    }
    setToken(res.token);
    setUser(res.user);
    setAuthNotice(null);
    return res;
  }, []);

  const logout = useCallback(async () => {
    try {
      if (token) await apiService.logoutUser();
    } catch {
      // Ignore network/expiry errors on logout
    }
    clearSession(null);
  }, [token, clearSession]);

  const hasRole = useCallback(
    (...allowedRoles) => {
      if (!user?.role) return false;
      const upper = String(user.role).toUpperCase();
      return allowedRoles.map((r) => String(r).toUpperCase()).includes(upper);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        role: user?.role || null,
        isAuthenticated: Boolean(user && token),
        loading,
        authNotice,
        setAuthNotice,
        login,
        register,
        logout,
        refreshUser,
        hasRole,
        getDashboardPath: () => getDashboardPathForRole(user?.role),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
