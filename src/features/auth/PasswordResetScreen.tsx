import { useEffect, useRef, useState } from 'react';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, FormField } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { completeAuthCallback, updateAccountPassword } from '@/features/auth/auth-service';
import { validatePasswordReset, type AuthFormErrors } from '@/features/auth/auth-validation';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';

type LinkState = 'verifying' | 'ready' | 'failed' | 'updated';

export function PasswordResetScreen() {
  const url = Linking.useURL();
  const t = getMessages(useAppStore((state) => state.language));
  const [linkState, setLinkState] = useState<LinkState>('verifying');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const processedUrl = useRef<string | null>(null);

  useEffect(() => {
    if (!url || processedUrl.current === url) return;
    processedUrl.current = url;
    void completeAuthCallback(url, Linking.createURL('auth/reset-password')).then(
      () => setLinkState('ready'),
      (error: unknown) => {
        setRequestError(error instanceof Error ? error.message : t.auth.errors.requestFailed);
        setLinkState('failed');
      },
    );
  }, [url, t.auth.errors.requestFailed]);

  const fieldError = (key: keyof AuthFormErrors) => {
    const code = errors[key];
    return code ? t.auth.errors[code] : undefined;
  };

  async function submit() {
    setRequestError(null);
    const nextErrors = validatePasswordReset(password, confirmPassword);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      await updateAccountPassword(password);
      setLinkState('updated');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : t.auth.errors.requestFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.page}>
        <View style={styles.header}>
          <AppText size={14} weight="bold">Nutritone</AppText>
          <AppText size={29} weight="bold">
            {linkState === 'updated' ? t.auth.passwordUpdatedTitle : linkState === 'failed' ? t.auth.resetLinkFailed : t.auth.passwordResetTitle}
          </AppText>
          {linkState === 'ready' || linkState === 'verifying' ? (
            <AppText muted style={styles.description}>{t.auth.passwordResetDescription}</AppText>
          ) : null}
        </View>

        {linkState === 'verifying' ? (
          <View style={styles.center}>
            <ActivityIndicator accessibilityLabel={t.auth.verifyingResetLink} />
            <AppText muted>{t.auth.verifyingResetLink}</AppText>
          </View>
        ) : null}

        {linkState === 'failed' ? (
          <Card style={styles.notice}>
            {requestError ? <AppText size={13} muted>{requestError}</AppText> : null}
            <Button title={t.auth.requestAnotherReset} onPress={() => router.replace('/forgot-password')} />
          </Card>
        ) : null}

        {linkState === 'ready' ? (
          <>
            {requestError ? <Card style={styles.error}><AppText size={13}>{requestError}</AppText></Card> : null}
            <View style={styles.form}>
              <FormField
                label={t.auth.newPassword}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                error={fieldError('password')}
              />
              <FormField
                label={t.auth.confirmNewPassword}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete="new-password"
                textContentType="newPassword"
                error={fieldError('confirmPassword')}
              />
              <Button
                title={busy ? t.auth.pleaseWait : t.auth.updatePassword}
                onPress={() => void submit()}
                disabled={busy}
                accessibilityState={{ busy, disabled: busy }}
                style={styles.submit}
              />
            </View>
          </>
        ) : null}

        {linkState === 'updated' ? (
          <Card style={styles.notice}>
            <AppText size={13} muted style={styles.description}>{t.auth.passwordUpdatedBody}</AppText>
            <Button title={t.auth.continueToApp} onPress={() => router.replace('/')} />
          </Card>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 24 },
  header: { gap: 8, marginBottom: 24 },
  description: { lineHeight: 22 },
  center: { alignItems: 'center', gap: 16, paddingVertical: 32 },
  form: { gap: 16 },
  submit: { marginTop: 8 },
  notice: { gap: 12 },
  error: { borderColor: '#B84D45', marginBottom: 16 },
});
