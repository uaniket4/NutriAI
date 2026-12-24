import { useEffect, useRef, useState } from 'react';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card } from '@/components/ui';
import { completeAuthCallback } from '@/features/auth/auth-service';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';

export function OAuthCallbackScreen() {
  const url = Linking.useURL();
  const language = useAppStore((state) => state.language);
  const t = getMessages(language);
  const [error, setError] = useState<string | null>(null);
  const processedUrl = useRef<string | null>(null);

  useEffect(() => {
    if (!url || processedUrl.current === url) return;
    processedUrl.current = url;
    void completeAuthCallback(url, Linking.createURL('auth/callback')).then(
      () => router.replace('/'),
      (callbackError: unknown) => setError(
        callbackError instanceof Error ? callbackError.message : t.auth.errors.requestFailed,
      ),
    );
  }, [url, t.auth.errors.requestFailed]);

  return (
    <Screen scroll={false}>
      <View style={styles.center}>
        {error ? (
          <Card style={styles.message}>
            <AppText weight="semibold">{t.auth.oauthFailed}</AppText>
            <AppText size={13} muted>{error}</AppText>
            <Button title={t.auth.loginLink} onPress={() => router.replace('/login')} />
          </Card>
        ) : (
          <>
            <ActivityIndicator accessibilityLabel={t.auth.completingSignIn} />
            <AppText muted>{t.auth.completingSignIn}</AppText>
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
  message: { width: '100%', gap: 12 },
});
