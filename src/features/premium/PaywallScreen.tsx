import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Check, Crown, Sparkles, X } from 'lucide-react-native';
import type { PurchasesPackage } from 'react-native-purchases';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card, Eyebrow, Pill } from '@/components/ui';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { palette } from '@/theme/palette';
import { useTheme } from '@/theme/use-theme';
import { annualSavingsPercent, plansFromPackages, TRIAL_OFFER, type Plan, type PlanPeriod } from './purchases-core';
import { fetchPlans, isUserCancelledPurchase, purchasePlan, restorePurchases } from './purchases-service';
import { usePremium, usePremiumStore } from './premium-store';

// TODO(Aniket): replace with real Terms/Privacy URLs before store submission.
const TERMS_URL = 'https://getnutritone.netlify.app/terms';
const PRIVACY_URL = 'https://getnutritone.netlify.app/privacy';

export function PaywallScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language)).premium;
  const { isPremium, purchasesAvailable } = usePremium();
  const setPremiumState = usePremiumStore((state) => state.setPremiumState);
  const [plans, setPlans] = useState<Plan[]>(() => plansFromPackages(null));
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [selected, setSelected] = useState<PlanPeriod>('annual');
  const [loadingPlans, setLoadingPlans] = useState(true);
  const [busy, setBusy] = useState<'purchase' | 'restore' | null>(null);
  const [message, setMessage] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const savings = annualSavingsPercent(plans);

  useEffect(() => {
    let active = true;
    void fetchPlans()
      .then(({ plans: nextPlans, packages: nextPackages }) => {
        if (!active) return;
        setPlans(nextPlans);
        setPackages(nextPackages);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingPlans(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedPlan = plans.find((plan) => plan.period === selected) ?? plans[0];
  const selectedPackage = packages.find((pkg) => pkg.product.identifier === selectedPlan?.productId);

  const subscribe = useCallback(async () => {
    setMessage(null);
    if (!purchasesAvailable || !selectedPackage) {
      setMessage({ kind: 'info', text: t.devMode });
      return;
    }
    setBusy('purchase');
    try {
      const state = await purchasePlan(selectedPackage);
      setPremiumState(state);
      setMessage({ kind: 'success', text: t.purchaseSuccess });
    } catch (error) {
      if (!isUserCancelledPurchase(error)) setMessage({ kind: 'error', text: t.purchaseFailed });
    } finally {
      setBusy(null);
    }
  }, [purchasesAvailable, selectedPackage, setPremiumState, t]);

  const restore = useCallback(async () => {
    setMessage(null);
    if (!purchasesAvailable) {
      setMessage({ kind: 'info', text: t.devMode });
      return;
    }
    setBusy('restore');
    try {
      const state = await restorePurchases();
      setPremiumState(state);
      setMessage(state.isPremium ? { kind: 'success', text: t.restoreSuccess } : { kind: 'info', text: t.restoreNone });
    } catch {
      setMessage({ kind: 'error', text: t.purchaseFailed });
    } finally {
      setBusy(null);
    }
  }, [purchasesAvailable, setPremiumState, t]);

  return (
    <Screen bottomInset>
      <View style={styles.topRow}>
        <Pill tone="turmeric">{t.eyebrow}</Pill>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={() => router.back()} hitSlop={10} style={[styles.close, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <X size={18} color={colors.text} />
        </Pressable>
      </View>

      <View style={[styles.hero, { backgroundColor: palette.leaf }]}>
        <View style={styles.heroIcon}><Crown size={22} color={palette.leafDeep} /></View>
        <AppText variant="display" weight="bold" style={styles.heroTitle}>{t.title}</AppText>
        <AppText size={14} style={styles.heroSubtitle}>{t.subtitle}</AppText>
      </View>

      <Card style={styles.benefits}>
        {t.benefits.map((benefit) => (
          <View key={benefit} style={styles.benefitRow}>
            <View style={[styles.check, { backgroundColor: colors.accentSoft }]}><Check size={13} color={colors.accent} strokeWidth={3} /></View>
            <AppText size={14} style={styles.benefitText}>{benefit}</AppText>
          </View>
        ))}
      </Card>

      {isPremium ? (
        <Card style={[styles.activeCard, { backgroundColor: colors.accentSoft }]}>
          <Sparkles size={20} color={colors.accent} />
          <View style={styles.activeText}>
            <AppText weight="bold">{t.premiumActive}</AppText>
            <AppText size={12.5} muted>{t.premiumActiveSubtitle}</AppText>
          </View>
        </Card>
      ) : (
        <>
          <Card style={[styles.trialCard, { backgroundColor: colors.accentSoft, borderColor: colors.accent }]}>
            <View style={styles.trialRow}>
              <View style={styles.trialText}>
                <Eyebrow>{t.trialBadge}</Eyebrow>
                <AppText size={20} weight="bold">{TRIAL_OFFER.priceString} · {t.trialDuration}</AppText>
                <AppText size={12} muted>{t.trialCaption}</AppText>
              </View>
              <Sparkles size={22} color={colors.accent} />
            </View>
          </Card>
          <View style={styles.plans}>
            {plans.map((plan) => {
              const isSelected = plan.period === selected;
              return (
                <Pressable
                  key={plan.period}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setSelected(plan.period)}
                  style={[
                    styles.plan,
                    { backgroundColor: colors.surface, borderColor: isSelected ? colors.secondary : colors.border, borderWidth: isSelected ? 2 : 1 },
                  ]}
                >
                  {plan.period === 'annual' ? (
                    <View style={[styles.planBadge, { backgroundColor: palette.turmeric }]}>
                      <AppText size={10.5} weight="bold" style={{ color: palette.leafDeep }}>
                        {savings ? t.save.replace('{percent}', String(savings)) : t.bestValue}
                      </AppText>
                    </View>
                  ) : null}
                  <Eyebrow>{plan.period === 'monthly' ? t.monthly : t.annual}</Eyebrow>
                  <View style={styles.priceRow}>
                    <AppText size={27} weight="bold">{plan.priceString}</AppText>
                    <AppText size={12.5} muted>{plan.period === 'monthly' ? t.perMonth : t.perYear}</AppText>
                  </View>
                  <View style={[styles.radio, { borderColor: isSelected ? colors.secondary : colors.border, backgroundColor: isSelected ? colors.secondary : 'transparent' }]}>
                    {isSelected ? <Check size={12} color={palette.white} strokeWidth={3.5} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
          {loadingPlans ? <ActivityIndicator color={colors.secondary} style={styles.loader} /> : null}
          {!purchasesAvailable ? <AppText size={12} muted style={styles.devNote}>{t.devMode}</AppText> : null}
          <Button
            title={busy === 'purchase' ? t.processing : `${t.subscribe} · ${selectedPlan?.priceString ?? ''}${selected === 'monthly' ? t.perMonth : t.perYear}`}
            variant="spice"
            icon={Crown}
            disabled={busy !== null}
            onPress={() => void subscribe()}
            style={styles.subscribe}
          />
          <Button title={busy === 'restore' ? t.restoring : t.restore} variant="quiet" disabled={busy !== null} onPress={() => void restore()} />
        </>
      )}

      {message ? (
        <Card style={[styles.message, { borderColor: message.kind === 'error' ? palette.danger : colors.border, backgroundColor: message.kind === 'success' ? colors.accentSoft : colors.surface }]}>
          <AppText size={13.5} weight="semibold">{message.text}</AppText>
        </Card>
      ) : null}

      <AppText size={11.5} muted style={styles.legal}>{t.autoRenew}</AppText>
      <View style={styles.links}>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(TERMS_URL)} hitSlop={8}><AppText size={12.5} weight="semibold" muted>{t.terms}</AppText></Pressable>
        <AppText size={12.5} muted>·</AppText>
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(PRIVACY_URL)} hitSlop={8}><AppText size={12.5} weight="semibold" muted>{t.privacy}</AppText></Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  close: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: 28, padding: 24, marginBottom: 16, overflow: 'hidden' },
  heroIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  heroTitle: { color: palette.cream, marginBottom: 8 },
  heroSubtitle: { color: '#D9E4CF', lineHeight: 20 },
  benefits: { gap: 13, marginBottom: 16, padding: 20 },
  benefitRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  check: { width: 24, height: 24, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  benefitText: { flex: 1, lineHeight: 19 },
  activeCard: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 16 },
  activeText: { flex: 1, gap: 3 },
  trialCard: { borderWidth: 1, marginBottom: 14, padding: 16 },
  trialRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  trialText: { flex: 1, gap: 4 },
  plans: { flexDirection: 'row', gap: 12, marginBottom: 14 },
  plan: { flex: 1, borderRadius: 22, padding: 17, gap: 8, minHeight: 128 },
  planBadge: { position: 'absolute', top: -10, right: 12, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 'auto' },
  loader: { marginBottom: 10 },
  devNote: { textAlign: 'center', marginBottom: 12, lineHeight: 17 },
  subscribe: { marginBottom: 6 },
  message: { marginTop: 12 },
  legal: { textAlign: 'center', lineHeight: 16, marginTop: 14 },
  links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, marginTop: 10 },
});
