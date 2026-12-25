import type { PropsWithChildren } from 'react';
import { Redirect } from 'expo-router';

import { FeedbackState } from '@/components/FeedbackState';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { isProfileComplete } from '@/features/profile/profile-validation';

type Props = PropsWithChildren<{
  allowIncompleteProfile?: boolean;
  redirectCompleteProfile?: boolean;
}>;

export function AuthenticatedGate({
  children,
  allowIncompleteProfile = false,
  redirectCompleteProfile = false,
}: Props) {
  const { session, sessionStatus, authLoading, profile, profileLoading, error, refreshProfile, retrySession } = useAuth();
  const t = getMessages(useAppStore((state) => state.language));

  if (authLoading || (sessionStatus === 'authenticated' && profileLoading)) {
    return <Screen scroll={false}><FeedbackState type="loading" title={t.auth.restoringAccount} description={t.auth.restoreDescription} /></Screen>;
  }
  if (sessionStatus === 'recovering' && !session) {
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
  if (!session) return <Redirect href="/login" />;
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
      </Screen>
    );
  }

  const complete = isProfileComplete(profile);
  if (!complete && !allowIncompleteProfile) return <Redirect href="/onboarding" />;
  if (complete && redirectCompleteProfile) return <Redirect href="/(tabs)/home" />;
  return children;
}
