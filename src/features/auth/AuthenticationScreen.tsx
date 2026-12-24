import { useState } from 'react';
import { Link, Redirect, router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AppText, Button, Card, FormField } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { useAuth } from '@/features/auth/AuthProvider';
import { signInWithEmail, registerWithEmail } from '@/features/auth/auth-service';
import { validateLogin, validateRegistration, type AuthFormErrors } from '@/features/auth/auth-validation';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { isSupabaseConfigured } from '@/lib/supabase';
import { AlternativeAuthMethods } from '@/features/auth/AlternativeAuthMethods';

type Props = { mode: 'login' | 'register' };

export function AuthenticationScreen({ mode }: Props) {
  const { session, authLoading, profile, profileLoading, error: profileError, refreshProfile } = useAuth();
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const theme = useAppStore((state) => state.theme);
  const t = getMessages(language);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<AuthFormErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmationRequired, setConfirmationRequired] = useState(false);

  if (authLoading || (session && profileLoading)) {
    return <Screen scroll={false}><View style={styles.center}><ActivityIndicator /><AppText muted>{t.auth.restoringAccount}</AppText></View></Screen>;
  }
  if (session && profileError) {
    return <Screen scroll={false}><View style={styles.center}><AppText weight="semibold">{t.auth.profileLoadFailed}</AppText><AppText muted>{profileError}</AppText><Button title={t.auth.tryAgain} onPress={() => void refreshProfile()} /></View></Screen>;
  }
  if (session) return <Redirect href={profile ? '/(tabs)/home' : '/onboarding'} />;

  const isRegister = mode === 'register';
  const fieldError = (key: keyof AuthFormErrors) => {
    const code = errors[key];
    return code ? t.auth.errors[code] : undefined;
  };

  async function submit() {
    setRequestError(null);
    setConfirmationRequired(false);
    const nextErrors = isRegister
      ? validateRegistration(displayName, email, password)
      : validateLogin(email, password);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setBusy(true);
    try {
      if (isRegister) {
        const result = await registerWithEmail({
          displayName,
          email,
          password,
          language,
          theme,
        });
        setConfirmationRequired(result.emailConfirmationRequired);
      } else {
        await signInWithEmail(email, password);
        router.replace('/');
      }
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
          <View style={[styles.brand, { backgroundColor: colors.accentSoft }]}><AppText size={14} weight="bold">Nutritone</AppText></View>
          <AppText size={29} weight="bold">{isRegister ? t.auth.registerTitle : t.auth.loginTitle}</AppText>
          <AppText muted style={styles.subtitle}>{isRegister ? t.auth.registerDescription : t.auth.loginDescription}</AppText>
        </View>

        {!isSupabaseConfigured ? (
          <Card style={styles.notice}><AppText size={13} style={styles.noticeCopy}>{t.auth.configurationMissing}</AppText></Card>
        ) : null}
        {confirmationRequired ? (
          <Card style={styles.notice}><AppText weight="semibold">{t.auth.confirmationTitle}</AppText><AppText size={13} style={styles.noticeCopy}>{t.auth.confirmationBody}</AppText><Link href="/login" asChild><Pressable accessibilityRole="button"><AppText size={13} weight="semibold">{t.auth.loginLink}</AppText></Pressable></Link></Card>
        ) : null}
        {requestError ? <Card style={styles.error}><AppText size={13}>{requestError}</AppText></Card> : null}

        <View style={styles.form}>
          {isRegister ? <FormField label={t.auth.displayName} value={displayName} onChangeText={setDisplayName} autoCapitalize="words" textContentType="name" error={fieldError('displayName')} /> : null}
          <FormField label={t.auth.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={fieldError('email')} />
          <FormField label={t.auth.password} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={isRegister ? 'new-password' : 'password'} textContentType={isRegister ? 'newPassword' : 'password'} error={fieldError('password')} />
          <Button
            title={busy ? t.auth.pleaseWait : isRegister ? t.auth.createAccount : t.auth.signIn}
            onPress={() => void submit()}
            disabled={busy || !isSupabaseConfigured}
            accessibilityState={{ busy, disabled: busy || !isSupabaseConfigured }}
            style={styles.submit}
          />
        </View>
        {!isRegister ? (
          <View style={styles.forgotPassword}>
            <Link href="/forgot-password" asChild>
              <Pressable accessibilityRole="link"><AppText size={13} weight="semibold">{t.auth.forgotPassword}</AppText></Pressable>
            </Link>
          </View>
        ) : null}
        {isSupabaseConfigured ? <AlternativeAuthMethods /> : null}

        <View style={styles.footer}>
          <AppText size={13} muted>{isRegister ? t.auth.existingAccount : t.auth.newHere}</AppText>
          <Link href={isRegister ? '/login' : '/register'} asChild>
            <Pressable accessibilityRole="link"><AppText size={13} weight="semibold">{isRegister ? t.auth.loginLink : t.auth.signUpLink}</AppText></Pressable>
          </Link>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 24 },
  header: { gap: 8, marginBottom: 24 },
  brand: { alignSelf: 'flex-start', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 8 },
  subtitle: { lineHeight: 22 },
  notice: { gap: 8, padding: 16, marginBottom: 16 },
  noticeCopy: { lineHeight: 20 },
  error: { borderColor: '#B84D45', marginBottom: 16 },
  form: { gap: 16 },
  submit: { marginTop: 8 },
  forgotPassword: { alignItems: 'flex-end', marginTop: 16 },
  footer: { marginTop: 24, marginBottom: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 },
});
