import { Redirect, router } from 'expo-router';

import { FeedbackState } from '@/components/FeedbackState';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { decideEntryRoute } from '@/features/auth/route-decision';
import { Button } from '@/components/ui';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';

export default function IndexRoute() {
  const { session, sessionStatus, authLoading, profile, profileLoading, error, refreshProfile, retrySession } = useAuth();
  const t = getMessages(useAppStore((state) => state.language));
  if (authLoading) {
    return <Screen scroll={false}><FeedbackState type="loading" title={t.auth.restoringAccount} description={t.auth.restoreDescription} /></Screen>;
  }
  if (sessionStatus === 'recovering') {
    return (
      <Screen scroll={false}>
        <FeedbackState
          type="loading"
          title={t.auth.connectionInterrupted}
          description={t.auth.connectionInterruptedDescription}
          actionLabel={t.auth.tryAgain}
          onAction={retrySession}
        />
      </Screen>
    );
  }
  if (error) {
    return (
      <Screen scroll={false}>
        <FeedbackState
          type="error"
          title={t.auth.accountRestoreFailed}
          description={error}
          actionLabel={t.auth.tryAgain}
          onAction={() => {
            if (session) void refreshProfile();
            else retrySession();
          }}
        />
        {!session ? <Button title={t.auth.signIn} variant="secondary" onPress={() => router.replace('/login')} /> : null}
      </Screen>
    );
  }
  const route = decideEntryRoute({
    loading: profileLoading,
    hasSession: Boolean(session),
    profile,
  });
  if (!route) {
    return <Screen scroll={false}><FeedbackState type="loading" title={t.auth.restoringAccount} description={t.auth.restoreDescription} /></Screen>;
  }
  return <Redirect href={route} />;
}
