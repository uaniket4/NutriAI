import { router } from 'expo-router';
import { Check, Sparkles, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, ScalePressable } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

type Plan = 'monthly' | 'yearly';

export function PaywallScreen() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const t = getMessages(language).paywall;
  const [plan, setPlan] = useState<Plan>('yearly');

  const features = [t.featureTargets, t.featureScan, t.featureCoach, t.featureInsights];

  return (
    <Screen>
      <View style={styles.page}>
        <View style={styles.topRow}>
          <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
            <Sparkles size={13} color={colors.accentText} />
            <AppText size={11} weight="bold" style={{ color: colors.accentText }}>{t.badge}</AppText>
          </View>
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={t.maybeLater}
            onPress={() => router.replace('/(tabs)/home')}
            style={[styles.close, { backgroundColor: colors.accentSoft }]}
          >
            <X size={16} color={colors.text} />
          </ScalePressable>
        </View>

        <View style={styles.hero}>
          <AppText size={32} weight="bold" style={styles.title}>{t.title}</AppText>
          <AppText size={15} muted style={styles.subtitle}>{t.subtitle}</AppText>
        </View>

        <View style={styles.plans}>
          <ScalePressable
            accessibilityRole="radio"
            accessibilityState={{ selected: plan === 'monthly' }}
            onPress={() => setPlan('monthly')}
            style={[styles.plan, { backgroundColor: colors.surface, borderColor: plan === 'monthly' ? colors.accent : colors.border }]}
          >
            <AppText size={14} weight="semibold">{t.monthly}</AppText>
            <AppText size={20} weight="bold">{t.monthlyPerMonth}</AppText>
            <AppText size={11} muted>{t.perMonth}</AppText>
          </ScalePressable>
          <ScalePressable
            accessibilityRole="radio"
            accessibilityState={{ selected: plan === 'yearly' }}
            onPress={() => setPlan('yearly')}
            style={[styles.plan, styles.planPopular, { backgroundColor: colors.accent, borderColor: colors.accent }]}
          >
            <View style={[styles.popularTag, { backgroundColor: palette.ink }]}>
              <AppText size={10} weight="bold" style={{ color: palette.lime }}>{t.popular}</AppText>
            </View>
            <AppText size={14} weight="bold" style={{ color: palette.ink }}>{t.yearly}</AppText>
            <AppText size={20} weight="bold" style={{ color: palette.ink }}>{t.yearlyPerYear}</AppText>
            <AppText size={11} style={{ color: 'rgba(5,5,5,0.62)' }}>{t.billedYearly} · {t.yearlyNote}</AppText>
          </ScalePressable>
        </View>

        <View style={[styles.features, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {features.map((feature) => (
            <View key={feature} style={styles.featureRow}>
              <View style={[styles.check, { backgroundColor: colors.accent }]}>
                <Check size={13} color={palette.ink} strokeWidth={3} />
              </View>
              <AppText size={14} weight="medium" style={styles.featureText}>{feature}</AppText>
            </View>
          ))}
        </View>

        <View style={styles.footer}>
          <Button title={t.cta} onPress={() => router.replace('/(tabs)/home')} />
          <AppText size={11} muted style={styles.finePrint}>{t.finePrint}</AppText>
          <ScalePressable accessibilityRole="button" onPress={() => router.replace('/(tabs)/home')} style={styles.restore}>
            <AppText size={13} weight="semibold" style={{ color: colors.accentText }}>{t.restore}</AppText>
          </ScalePressable>
          <ScalePressable accessibilityRole="button" onPress={() => router.replace('/(tabs)/home')} style={styles.later}>
            <AppText size={13} muted>{t.maybeLater}</AppText>
          </ScalePressable>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 20 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  hero: { gap: 10, marginTop: 8 },
  title: { letterSpacing: -0.8, lineHeight: 40 },
  subtitle: { lineHeight: 22 },
  plans: { flexDirection: 'row', gap: 12 },
  plan: { flex: 1, borderWidth: 1.5, borderRadius: 20, padding: 16, gap: 4 },
  planPopular: { borderWidth: 0 },
  popularTag: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginBottom: 4 },
  features: { borderWidth: 1, borderRadius: 24, padding: 16, gap: 14 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  check: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  featureText: { flex: 1 },
  footer: { marginTop: 'auto', gap: 10, paddingBottom: 8 },
  finePrint: { textAlign: 'center' },
  restore: { alignSelf: 'center', minHeight: 44, justifyContent: 'center' },
  later: { alignSelf: 'center', minHeight: 44, justifyContent: 'center' },
});
