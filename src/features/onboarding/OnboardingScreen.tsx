import { router } from 'expo-router';
import { Check, Compass, Heart, Leaf, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card } from '@/components/ui';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { palette } from '@/theme/palette';
import { useTheme } from '@/theme/use-theme';

export function OnboardingScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));

  return (
    <Screen scroll={false}>
      <View style={styles.page}>
        <View style={styles.art}>
          <View style={styles.artCircle}><Leaf color={palette.leafDeep} size={54} strokeWidth={1.6} /><View style={styles.sparkle}><Sparkles size={18} color={palette.forest} /></View></View>
          <View style={styles.artTag}><Heart size={14} color={palette.forest} /><AppText size={11} weight="semibold">Rooted in your routine</AppText></View>
        </View>
        <View style={styles.copy}>
          <View style={[styles.step, { backgroundColor: colors.accentSoft }]}><AppText size={11} weight="bold">A GENTLER WAY TO BEGIN</AppText></View>
          <AppText size={32} weight="bold" style={styles.title}>{t.onboardingTitle}</AppText>
          <AppText size={15} muted style={styles.description}>{t.onboardingDescription}</AppText>
          {[
            { icon: Compass, label: t.onboardingBenefits[0] },
            { icon: Leaf, label: t.onboardingBenefits[1] },
            { icon: Check, label: t.onboardingBenefits[2] },
          ].map(({ icon: Icon, label }) => <Card key={label} style={styles.point}><View style={[styles.pointIcon, { backgroundColor: colors.accentSoft }]}><Icon size={16} color={colors.accent} /></View><AppText size={13} weight="medium" style={styles.pointText}>{label}</AppText></Card>)}
        </View>
        <Button title={t.beginJourney} onPress={() => router.replace('/(tabs)/home')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'space-between', paddingVertical: 10 },
  art: { height: '35%', minHeight: 215, maxHeight: 280, backgroundColor: palette.paleAmber, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginTop: 5 },
  artCircle: { width: 142, height: 142, borderRadius: 72, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center' },
  sparkle: { position: 'absolute', top: 18, right: 20 },
  artTag: { position: 'absolute', bottom: 17, right: 17, flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: palette.white, padding: 10, borderRadius: 13 },
  copy: { gap: 12, paddingVertical: 12 },
  step: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7 },
  title: { fontSize: 31, lineHeight: 38, letterSpacing: -0.6 },
  description: { lineHeight: 22, marginBottom: 2 },
  point: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 11, borderRadius: 15 },
  pointIcon: { width: 31, height: 31, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  pointText: { flex: 1 },
});
