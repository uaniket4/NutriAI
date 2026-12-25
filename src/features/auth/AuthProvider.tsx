import NetInfo from '@react-native-community/netinfo';
import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { useAppStore } from '@/state/app-store';
import { resetUserDataStores } from '@/state/user-data-reset';
import { fetchProfile, type UserProfile } from '@/features/profile/profile-service';
import { clearCachedProfile, loadCachedProfile, saveCachedProfile } from '@/features/profile/profile-cache';
import { isTransientAuthError, resolveSessionStatus } from '@/features/auth/session-recovery';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { usePremiumStore } from '@/features/premium/premium-store';

type SessionStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'recovering';

type AuthContextValue = {
  session: Session | null;
  sessionStatus: SessionStatus;
  authLoading: boolean;
  /** True when the device reports no network connectivity. */
  isOffline: boolean;
  /** True while a persisted session exists but cannot be verified/refreshed yet. */
  sessionRecovering: boolean;
  profile: UserProfile | null;
  profileLoading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  retrySession: () => void;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const RECOVERY_BASE_DELAY_MS = 2_000;
const RECOVERY_MAX_DELAY_MS = 30_000;

export function AuthProvider({ children }: PropsWithChildren) {
  const preferencesHydrated = useAppStore((state) => state.preferencesHydrated);
  const setPreferencesFromServer = useAppStore((state) => state.setPreferencesFromServer);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>(() =>
    isSupabaseConfigured ? 'loading' : 'unauthenticated',
  );
  const [isOffline, setIsOffline] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [cachedProfile, setCachedProfile] = useState<{ userId: string; profile: UserProfile | null } | null>(null);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const profileRequestId = useRef(0);
  // userId whose profile was fetched fresh this session; used to decide
  // whether the cached profile may stand in until the fetch completes.
  const [freshProfileUserId, setFreshProfileUserId] = useState<string | null>(null);
  const lastUserIdRef = useRef<string | null | undefined>(undefined);
  const recoveryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryAttempt = useRef(0);
  const sessionStatusRef = useRef<SessionStatus>(sessionStatus);
  const attemptRecoveryRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    sessionStatusRef.current = sessionStatus;
  }, [sessionStatus]);

  // A cached profile for the same user stands in until the authoritative
  // fetchProfile completes — the app routes immediately instead of waiting
  // on the splash. freshProfileUserId prevents re-seeding stale data after
  // a successful fetch (including a legitimate null profile).
  const effectiveProfile =
    profile ??
    (sessionStatus === 'authenticated' &&
    session?.user.id &&
    freshProfileUserId !== session.user.id &&
    cachedProfile?.userId === session.user.id
      ? cachedProfile.profile
      : null);

  const authLoading = !preferencesHydrated || (isSupabaseConfigured && sessionStatus === 'loading');
  // A cached profile means we already have something to render — refresh it
  // in the background instead of blocking the whole app on the splash.
  const profileLoading =
    authLoading || (sessionStatus === 'authenticated' && isProfileLoading && !effectiveProfile);
  const sessionRecovering = sessionStatus === 'recovering';

  const clearRecoveryTimer = useCallback(() => {
    if (recoveryTimer.current !== null) {
      clearTimeout(recoveryTimer.current);
      recoveryTimer.current = null;
    }
  }, []);

  const applySession = useCallback((nextSession: Session | null, status: SessionStatus) => {
    setSession(nextSession);
    setSessionStatus(status);
    if (status === 'authenticated') {
      recoveryAttempt.current = 0;
      clearRecoveryTimer();
      setError(null);
    } else if (status === 'unauthenticated') {
      recoveryAttempt.current = 0;
      clearRecoveryTimer();
      setFreshProfileUserId(null);
      setProfile(null);
      setCachedProfile(null);
      setError(null);
      void clearCachedProfile();
      void usePremiumStore.getState().reset();
    }
  }, [clearRecoveryTimer]);

  const scheduleRecoveryCheck = useCallback((delayMs: number) => {
    clearRecoveryTimer();
    recoveryTimer.current = setTimeout(() => {
      recoveryTimer.current = null;
      attemptRecoveryRef.current();
    }, delayMs);
  }, [clearRecoveryTimer]);

  /**
   * Bounded exponential backoff while the session cannot be verified. Polling
   * continues at a capped 30s interval only while a recovery is pending; each
   * attempt is a cheap SecureStore read plus at most one refresh request that
   * auth-js dedupes/cools down internally.
   */
  const attemptSessionRecovery = useCallback(async () => {
    const client = supabase;
    if (!isSupabaseConfigured || !client) return;
    if (sessionStatusRef.current !== 'recovering') return;
    try {
      const { data, error: sessionError } = await client.auth.getSession();
      const resolution = resolveSessionStatus({ session: data.session, error: sessionError });
      if (resolution.status === 'authenticated') {
        applySession(data.session, 'authenticated');
        return;
      }
      if (resolution.status === 'unauthenticated') {
        applySession(null, 'unauthenticated');
        return;
      }
      // Still transiently failing — keep the persisted session untouched and
      // retry with capped backoff.
      const delay = Math.min(RECOVERY_BASE_DELAY_MS * 2 ** recoveryAttempt.current, RECOVERY_MAX_DELAY_MS);
      recoveryAttempt.current += 1;
      scheduleRecoveryCheck(delay);
    } catch {
      const delay = Math.min(RECOVERY_BASE_DELAY_MS * 2 ** recoveryAttempt.current, RECOVERY_MAX_DELAY_MS);
      recoveryAttempt.current += 1;
      scheduleRecoveryCheck(delay);
    }
  }, [applySession, scheduleRecoveryCheck]);

  useEffect(() => {
    attemptRecoveryRef.current = () => {
      void attemptSessionRecovery();
    };
  }, [attemptSessionRecovery]);

  useEffect(() => {
    if (!preferencesHydrated || !isSupabaseConfigured || !supabase) return;
    const client = supabase;

    let active = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      // Whenever the authenticated identity changes — sign-out or a different
      // account signing in — drop all user-scoped in-memory state so the
      // previous user's meals, coach conversations and messages can never be
      // displayed to the next session.
      const nextUserId = nextSession?.user.id ?? null;
      if (lastUserIdRef.current !== undefined && nextUserId !== lastUserIdRef.current) {
        resetUserDataStores();
      }
      lastUserIdRef.current = nextUserId;
      if (event === 'INITIAL_SESSION') return;
      if (event === 'SIGNED_OUT') {
        // auth-js only emits SIGNED_OUT after it has removed the persisted
        // session itself (explicit signOut, rejected refresh token, deleted
        // account) — this is a genuine logout, never a network artefact.
        profileRequestId.current += 1;
        applySession(null, 'unauthenticated');
        return;
      }
      if (event === 'SIGNED_IN') {
        profileRequestId.current += 1;
        setFreshProfileUserId(null);
        setProfile(null);
        setIsProfileLoading(true);
      }
      if (nextSession) {
        applySession(nextSession, 'authenticated');
      }
    });

    void usePremiumStore.getState().initialise();
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      const resolution = resolveSessionStatus({ session: data.session, error: sessionError });
      if (resolution.status === 'recovering') {
        // The stored session could not be verified (e.g. offline with an
        // expired access token). Keep the persisted session and retry instead
        // of dropping the user on the sign-in screen.
        recoveryAttempt.current = 0;
        setSessionStatus('recovering');
        scheduleRecoveryCheck(RECOVERY_BASE_DELAY_MS);
        return;
      }
      applySession(data.session, resolution.status === 'authenticated' ? 'authenticated' : 'unauthenticated');
      if (resolution.status === 'unauthenticated' && sessionError) {
        setError(sessionError instanceof Error ? sessionError.message : 'Unable to restore your session.');
      }
    }).catch((sessionError: unknown) => {
      if (!active) return;
      if (isTransientAuthError(sessionError)) {
        recoveryAttempt.current = 0;
        setSessionStatus('recovering');
        scheduleRecoveryCheck(RECOVERY_BASE_DELAY_MS);
        return;
      }
      setError(sessionError instanceof Error ? sessionError.message : 'Unable to restore your session.');
      applySession(null, 'unauthenticated');
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void client.auth.startAutoRefresh();
        if (sessionStatusRef.current === 'recovering') {
          recoveryAttempt.current = 0;
          attemptRecoveryRef.current();
        }
      } else {
        client.auth.stopAutoRefresh();
        clearRecoveryTimer();
      }
    });
    if (AppState.currentState === 'active') {
      void client.auth.startAutoRefresh();
    }

    return () => {
      active = false;
      subscription.unsubscribe();
      appStateSubscription?.remove();
      client.auth.stopAutoRefresh();
      clearRecoveryTimer();
    };
  }, [preferencesHydrated, retryVersion, applySession, scheduleRecoveryCheck, clearRecoveryTimer]);

  // Track device connectivity so recovery can be attempted immediately when
  // the network returns, and so the UI can show an offline indicator.
  useEffect(() => {
    let mounted = true;
    void NetInfo.fetch().then((state) => {
      if (mounted) setIsOffline(state.isConnected === false);
    });
    const unsubscribe = NetInfo.addEventListener((state) => {
      const offline = state.isConnected === false;
      setIsOffline(offline);
      if (!offline && sessionStatusRef.current === 'recovering') {
        recoveryAttempt.current = 0;
        attemptRecoveryRef.current();
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // Load the cached profile once so a returning user's cold start can route
  // straight to the app instead of waiting on the splash.
  useEffect(() => {
    let mounted = true;
    void loadCachedProfile().then((cached) => {
      if (mounted) setCachedProfile(cached);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    const requestId = ++profileRequestId.current;
    if (!session) return;

    setIsProfileLoading(true);
    setError(null);
    try {
      const { profile: nextProfile, preferences } = await fetchProfile(session.user);
      if (requestId !== profileRequestId.current) return;
      setFreshProfileUserId(session.user.id);
      setProfile(nextProfile);
      void saveCachedProfile(session.user.id, nextProfile);
      setPreferencesFromServer(preferences.language, preferences.theme);
      setIsProfileLoading(false);
    } catch (profileError) {
      if (requestId !== profileRequestId.current) return;
      if (isTransientAuthError(profileError)) {
        // A connectivity failure must not replace the authenticated shell with
        // a full-screen error — keep the last known profile and let the
        // offline indicator communicate the state.
        setIsProfileLoading(false);
        return;
      }
      setError(profileError instanceof Error ? profileError.message : 'Unable to load your profile.');
      setIsProfileLoading(false);
    }
  }, [session, setPreferencesFromServer]);

  useEffect(() => {
    if (authLoading || sessionStatus !== 'authenticated') return;
    if (!session?.user.id) return;
    void usePremiumStore.getState().initialise(session.user.id);
  }, [authLoading, sessionStatus, session?.user.id]);

  useEffect(() => {
    if (authLoading) return;
    if (sessionStatus !== 'authenticated' || !session) return;
    const timer = setTimeout(() => void refreshProfile(), 0);
    return () => clearTimeout(timer);
  }, [authLoading, sessionStatus, session, refreshProfile]);

  const value = useMemo<AuthContextValue>(() => ({
    session,
    sessionStatus,
    authLoading,
    isOffline,
    sessionRecovering,
    profile: effectiveProfile,
    profileLoading,
    error,
    refreshProfile,
    retrySession: () => {
      setError(null);
      setSessionStatus('loading');
      setRetryVersion((version) => version + 1);
    },
    clearError: () => setError(null),
  }), [session, sessionStatus, authLoading, isOffline, sessionRecovering, effectiveProfile, profileLoading, error, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
