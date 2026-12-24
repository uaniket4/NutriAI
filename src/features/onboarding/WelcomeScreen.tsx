import { Link } from 'expo-router';
import { ArrowRight, Heart, Leaf, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button, Card } from '@/components/ui';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

export function WelcomeScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  return (
    <Screen scroll={false}>
      <View style={styles.page}>
        <View style={styles.illustration}>
          <View style={styles.sun} />
          <View style={styles.bowl}><View style={styles.bowlLip} /><View style={styles.food}><Leaf color={palette.forest} size={46} /><View style={styles.foodDot} /></View></View>
          <View style={[styles.floatCard, styles.floatOne]}><Heart size={16} color={palette.forest} /><AppText size={11} weight="semibold" style={{ color: palette.forest }}>Feel your best</AppText></View>
          <View style={[styles.floatCard, styles.floatTwo]}><Sparkles size={15} color={palette.forest} /></View>
        </View>
        <View style={styles.copy}>
          <View style={[styles.eyebrow]}><View style={styles.eyebrowDot} /><AppText size={11} weight="bold" style={[styles.eyebrowText, { color: colors.accentText }]}>YOUR EVERYDAY WELLNESS</AppText></View>
          <AppText size={35} weight="bold" style={styles.title}>{t.welcomeTitle}</AppText>
          <AppText size={16} muted style={styles.description}>{t.welcomeDescription}</AppText>
          <Card style={styles.promise}><Sparkles size={18} color={palette.forest} /><AppText size={13} style={styles.promiseText}>Thoughtful guidance. Familiar foods. Your pace.</AppText></Card>
        </View>
        <Link href="/language" asChild><Button title={t.getStarted} icon={ArrowRight} /></Link>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'space-between', paddingTop: 8, paddingBottom: 16 },
  illustration: { height: '42%', minHeight: 240, maxHeight: 330, borderRadius: 30, backgroundColor: palette.limePale, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginTop: 16 },
  sun: { width: 160, height: 160, borderRadius: 100, backgroundColor: '#F6DCC1', position: 'absolute', top: 28, right: 18 },
  bowl: { width: 190, height: 135, borderBottomLeftRadius: 100, borderBottomRightRadius: 100, backgroundColor: palette.white, alignItems: 'center', justifyContent: 'center', marginTop: 39 },
  bowlLip: { position: 'absolute', top: -12, width: 206, height: 32, borderRadius: 20, borderWidth: 8, borderColor: palette.white, backgroundColor: palette.sage },
  food: { flexDirection: 'row', alignItems: 'center', marginTop: 13 },
  foodDot: { width: 22, height: 22, borderRadius: 12, backgroundColor: palette.amber, marginLeft: -4, marginTop: -19 },
  floatCard: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 7, padding: 11, borderRadius: 14, backgroundColor: palette.white, elevation: 4 },
  floatOne: { left: 13, bottom: 37 },
  floatTwo: { right: 22, top: 34, width: 40, height: 40, justifyContent: 'center' },
  copy: { gap: 16, paddingVertical: 16 },
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eyebrowDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: palette.amber },
  eyebrowText: { letterSpacing: 1.1 },
  title: { letterSpacing: -0.9, lineHeight: 44, maxWidth: 360 },
  description: { lineHeight: 24 },
  promise: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  promiseText: { flex: 1 },
});
