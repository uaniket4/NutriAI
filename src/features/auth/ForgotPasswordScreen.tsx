import { useState } from 'react';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, FormField } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { requestPasswordReset } from '@/features/auth/auth-service';
import { validateEmail } from '@/features/auth/auth-validation';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { isSupabaseConfigured } from '@/lib/supabase';

export function ForgotPasswordScreen() {
  const t = getMessages(useAppStore((state) => state.language));
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setEmailError(null);
    setRequestError(null);
    setSent(false);
    if (!validateEmail(email)) {
      setEmailError(t.auth.errors.invalidEmail);
      return;
    }

    setBusy(true);
    try {
      await requestPasswordReset(email);
      setSent(true);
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
          <AppText size={29} weight="bold">{t.auth.forgotPasswordTitle}</AppText>
          <AppText muted style={styles.description}>{t.auth.forgotPasswordDescription}</AppText>
        </View>

        {sent ? (
          <Card style={styles.notice}>
            <AppText weight="semibold">{t.auth.resetEmailSentTitle}</AppText>
            <AppText size={13} muted style={styles.description}>{t.auth.resetEmailSentBody}</AppText>
          </Card>
        ) : null}
        {requestError ? <Card style={styles.error}><AppText size={13}>{requestError}</AppText></Card> : null}

        <FormField
          label={t.auth.email}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          error={emailError ?? undefined}
        />
        <Button
          title={busy ? t.auth.pleaseWait : t.auth.sendResetLink}
          onPress={() => void submit()}
          disabled={busy || !isSupabaseConfigured}
          accessibilityState={{ busy, disabled: busy || !isSupabaseConfigured }}
          style={styles.submit}
        />
        <Link href="/login" asChild>
          <Pressable accessibilityRole="link" style={styles.backLink}>
            <AppText size={13} weight="semibold">{t.auth.loginLink}</AppText>
          </Pressable>
        </Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 24 },
  header: { gap: 8, marginBottom: 24 },
  description: { lineHeight: 22 },
  notice: { gap: 8, padding: 16, marginBottom: 16 },
  error: { borderColor: '#B84D45', marginBottom: 16 },
  submit: { marginTop: 16 },
  backLink: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', marginTop: 24 },
});
