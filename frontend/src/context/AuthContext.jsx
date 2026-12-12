import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AuthError, authApi } from '../api/auth.js';
import { authenticatedSession, checkingSession, failedSession, guestSession } from './session.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(checkingSession);
  const [verifyingSession, setVerifyingSession] = useState(false);
  const pendingCheck = useRef(null);
  const changingSession = useRef(false);
  const explicitlySignedOut = useRef(false);

  const cancelCheck = useCallback(() => {
    pendingCheck.current?.abort();
    pendingCheck.current = null;
  }, []);

  const checkSession = useCallback(async () => {
    if (explicitlySignedOut.current || changingSession.current || pendingCheck.current) return;

    const controller = new AbortController();
    pendingCheck.current = controller;
    setVerifyingSession(true);
    try {
      const user = await authApi.me(controller.signal);
      if (!controller.signal.aborted) setSession(authenticatedSession(user));
    } catch (error) {
      if (!controller.signal.aborted) setSession((previous) => failedSession(previous, error));
    } finally {
      if (pendingCheck.current === controller) {
        pendingCheck.current = null;
        setVerifyingSession(false);
      }
    }
  }, []);

  useEffect(() => {
    checkSession();
    return cancelCheck;
  }, [cancelCheck, checkSession]);

  const monitorSession = session.status === 'authenticated'
    || (session.status === 'unavailable'
      && (session.error.code === 'NETWORK_ERROR' || session.error.status >= 500));

  useEffect(() => {
    if (!monitorSession) return;

    function checkWhenVisible() {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) checkSession();
    }

    const interval = window.setInterval(checkWhenVisible, 60_000);
    document.addEventListener('visibilitychange', checkWhenVisible);
    window.addEventListener('focus', checkWhenVisible);
    window.addEventListener('online', checkWhenVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', checkWhenVisible);
      window.removeEventListener('focus', checkWhenVisible);
      window.removeEventListener('online', checkWhenVisible);
    };
  }, [monitorSession, checkSession]);

  function retrySession() {
    if (explicitlySignedOut.current || changingSession.current) return;
    setSession((previous) => ({ ...previous, status: 'checking' }));
    return checkSession();
  }

  async function changeSession(action) {
    if (changingSession.current) throw new AuthError('SESSION_BUSY');
    changingSession.current = true;
    cancelCheck();
    setVerifyingSession(true);
    try {
      await action();
    } finally {
      changingSession.current = false;
      setVerifyingSession(false);
    }
  }

  function login(credentials) {
    return changeSession(async () => {
      const signedIn = await authApi.login(credentials);
      explicitlySignedOut.current = false;
      let confirmed;
      try {
        confirmed = await authApi.me();
      } catch (error) {
        if (error.status === 401) throw new AuthError('SESSION_UNCONFIRMED');
        setSession((previous) => failedSession(previous, error));
        throw error;
      }

      if (confirmed.id !== signedIn.id) {
        const error = new AuthError('SESSION_UNCONFIRMED');
        setSession((previous) => failedSession(previous, error));
        throw error;
      }
      setSession(authenticatedSession(confirmed));
    });
  }

  function logout() {
    return changeSession(async () => {
      await authApi.logout();
      explicitlySignedOut.current = true;
      setSession(guestSession('signedOut'));
    });
  }

  return (
    <AuthContext.Provider value={{ session, verifyingSession, retrySession, refreshSession: checkSession, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
