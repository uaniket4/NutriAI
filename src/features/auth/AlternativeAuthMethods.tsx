import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, Card, FormField, ScalePressable } from '@/components/ui';
import { sendPhoneOtp, signInWithOAuth, verifyPhoneOtp } from '@/features/auth/auth-service';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';

export function AlternativeAuthMethods() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const t = getMessages(language);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function runAuth(operation: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await operation();
    } catch (authError) {
      const message = authError instanceof Error ? authError.message : '';
      setError(
        message === 'PHONE_FORMAT_INVALID'
          ? t.auth.errors.phoneFormat
          : message === 'PHONE_OTP_INVALID'
            ? t.auth.errors.phoneOtp
            : message || t.auth.errors.requestFailed,
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.socialButtons}>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.auth.continueWithGoogle}
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={() => void runAuth(() => signInWithOAuth('google'))}
          style={[styles.socialButton, { backgroundColor: colors.surface, borderColor: colors.border, opacity: busy ? 0.7 : 1 }]}
        >
          <AppText size={16} weight="bold">G</AppText>
          <AppText size={13} weight="semibold">{t.auth.google}</AppText>
        </ScalePressable>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.auth.continueWithFacebook}
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={() => void runAuth(() => signInWithOAuth('facebook'))}
          style={[styles.socialButton, { backgroundColor: colors.surface, borderColor: colors.border, opacity: busy ? 0.7 : 1 }]}
        >
          <AppText size={16} weight="bold">f</AppText>
          <AppText size={13} weight="semibold">{t.auth.facebook}</AppText>
        </ScalePressable>
      </View>

      <View style={styles.separator}>
        <View style={[styles.separatorLine, { backgroundColor: colors.border }]} />
        <AppText size={11} muted>{t.auth.orContinueWithPhone}</AppText>
        <View style={[styles.separatorLine, { backgroundColor: colors.border }]} />
      </View>

      {error ? <Card style={styles.error}><AppText size={12}>{error}</AppText></Card> : null}
      <FormField
        label={t.auth.phoneNumber}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        placeholder="+919876543210"
        editable={!busy}
      />
      <AppText size={11} muted>{t.auth.phoneHint}</AppText>
      {codeSent ? (
        <FormField
          label={t.auth.verificationCode}
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          maxLength={6}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          editable={!busy}
        />
      ) : null}
      <Button
        title={busy ? t.auth.pleaseWait : codeSent ? t.auth.verifyCode : t.auth.sendCode}
        disabled={busy}
        accessibilityState={{ busy, disabled: busy }}
        onPress={() => void runAuth(async () => {
          if (codeSent) await verifyPhoneOtp(phone, code);
          else {
            await sendPhoneOtp(phone);
            setCodeSent(true);
          }
        })}
      />
      {codeSent ? (
        <View style={styles.phoneActions}>
          <ScalePressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void runAuth(() => sendPhoneOtp(phone))}
            style={styles.changeNumber}
          >
            <AppText size={12} weight="semibold" style={{ color: colors.accentText }}>{t.auth.resendCode}</AppText>
          </ScalePressable>
          <ScalePressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => {
              setCodeSent(false);
              setCode('');
              setError(null);
            }}
            style={styles.changeNumber}
          >
            <AppText size={12} weight="semibold" style={{ color: colors.accentText }}>{t.auth.changePhoneNumber}</AppText>
          </ScalePressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16, marginTop: 24 },
  socialButtons: { flexDirection: 'row', gap: 12 },
  socialButton: { flex: 1, minHeight: 52, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  separator: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 8 },
  separatorLine: { flex: 1, height: StyleSheet.hairlineWidth },
  error: { borderColor: '#B84D45', padding: 16 },
  phoneActions: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8 },
  changeNumber: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 },
});
