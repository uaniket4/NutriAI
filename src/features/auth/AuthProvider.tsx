import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { useAppStore } from '@/state/app-store';
import { resetUserDataStores } from '@/state/user-data-reset';
import { fetchProfile, type UserProfile } from '@/features/profile/profile-service';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { usePremiumStore } from '@/features/premium/premium-store';

type AuthContextValue = {
  session: Session | null;
  authLoading: boolean;
  profile: UserProfile | null;
  profileLoading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  retrySession: () => void;
  clearError: () => void;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const preferencesHydrated = useAppStore((state) => state.preferencesHydrated);
  const setPreferencesFromServer = useAppStore((state) => state.setPreferencesFromServer);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [isProfileLoading, setIsProfileLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const profileRequestId = useRef(0);
  const lastUserIdRef = useRef<string | null | undefined>(undefined);
  const authLoading = !preferencesHydrated || (isSupabaseConfigured && sessionLoading);
  const profileLoading = authLoading || (Boolean(session) && isProfileLoading);

  useEffect(() => {
    if (!preferencesHydrated) return;
    const client = supabase;
    if (!isSupabaseConfigured || !client) return;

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
        profileRequestId.current += 1;
        setProfile(null);
        setError(null);
        void usePremiumStore.getState().reset();
      }
      if (event === 'SIGNED_IN') {
        profileRequestId.current += 1;
        setProfile(null);
      }
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        setIsProfileLoading(Boolean(nextSession));
      }
      if (event === 'SIGNED_IN') setError(null);
      setSession(nextSession);
      setSessionLoading(false);
    });

    void usePremiumStore.getState().initialise();
    void client.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (sessionError) {
        throw sessionError;
      }
      setError(null);
      setSession(data.session);
      setIsProfileLoading(Boolean(data.session));
    }).then(() => {
      if (!active) return;
      setSessionLoading(false);
    }).catch((sessionError: unknown) => {
      if (!active) return;
      setError(sessionError instanceof Error ? sessionError.message : 'Unable to restore your session.');
      setSession(null);
      setIsProfileLoading(false);
      setSessionLoading(false);
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void client.auth.startAutoRefresh();
      else client.auth.stopAutoRefresh();
    });
    if (AppState.currentState === 'active') {
      void client.auth.startAutoRefresh();
    }

    return () => {
      active = false;
      subscription.unsubscribe();
      appStateSubscription?.remove();
      client.auth.stopAutoRefresh();
    };
  }, [preferencesHydrated, retryVersion]);

  const refreshProfile = useCallback(async () => {
    const requestId = ++profileRequestId.current;
    if (!session) return;

    setIsProfileLoading(true);
    setError(null);
    try {
      const { profile: nextProfile, preferences } = await fetchProfile(session.user);
      if (requestId !== profileRequestId.current) return;
      setProfile(nextProfile);
      setPreferencesFromServer(preferences.language, preferences.theme);
      setIsProfileLoading(false);
    } catch (profileError) {
      if (requestId !== profileRequestId.current) return;
      setError(profileError instanceof Error ? profileError.message : 'Unable to load your profile.');
      setIsProfileLoading(false);
    }
  }, [session, setPreferencesFromServer]);

  useEffect(() => {
    if (session?.user.id) void usePremiumStore.getState().initialise(session.user.id);
  }, [session?.user.id]);

  useEffect(() => {
    if (authLoading) return;
    if (!session) return;
    const timer = setTimeout(() => void refreshProfile(), 0);
    return () => clearTimeout(timer);
  }, [authLoading, session, refreshProfile]);

  const value = useMemo<AuthContextValue>(() => ({
    session,
    authLoading,
    profile,
    profileLoading,
    error,
    refreshProfile,
    retrySession: () => {
      setError(null);
      setSessionLoading(true);
      setRetryVersion((version) => version + 1);
    },
    clearError: () => setError(null),
  }), [session, authLoading, profile, profileLoading, error, refreshProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider.');
  return context;
}
