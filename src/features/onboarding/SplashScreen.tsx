import { Link } from 'expo-router';
import { Leaf, Sparkles } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { AppText, Button } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { palette } from '@/theme/palette';

export function SplashScreen() {
  return (
    <Screen scroll={false}>
      <View style={styles.container}>
        <View style={styles.brand}>
          <View style={styles.logo}><Leaf color={palette.forest} size={28} strokeWidth={2.2} /><View style={styles.logoSparkle}><Sparkles size={12} color={palette.forest} /></View></View>
          <AppText size={28} weight="bold" style={styles.brandName}>NutriAI</AppText>
          <AppText size={11} weight="bold" style={{ color: palette.chilli, letterSpacing: 1.6 }}>YOUR THALI. FINALLY UNDERSTOOD.</AppText>
        </View>
        <View style={styles.art}>
          <View style={styles.orbitOne} />
          <View style={styles.orbitTwo} />
          <View style={styles.plate}><View style={styles.plateInner}><View style={styles.foodLeaf}><Leaf size={52} color={palette.forest} strokeWidth={1.5} /></View><View style={styles.plateAccent} /></View></View>
          <View style={styles.floating}><Sparkles size={17} color={palette.forest} /></View>
        </View>
        <View style={styles.bottom}>
          <AppText size={13} muted style={styles.tagline}>A little more balance, a lot more you.</AppText>
          <Link href="/welcome" asChild><Button title="Begin your journey" /></Link>
          <AppText size={11} muted style={styles.footer}>Made with care for everyday wellbeing</AppText>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16 },
  brand: { alignItems: 'center', gap: 7, marginTop: 18 },
  logo: { width: 58, height: 58, borderRadius: 20, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center' },
  logoSparkle: { position: 'absolute', right: 8, top: 7 },
  brandName: { letterSpacing: -0.8 },
  art: { width: 250, height: 250, alignItems: 'center', justifyContent: 'center' },
  orbitOne: { position: 'absolute', width: 238, height: 238, borderRadius: 120, borderWidth: 1, borderColor: palette.line },
  orbitTwo: { position: 'absolute', width: 192, height: 192, borderRadius: 100, borderWidth: 1, borderColor: palette.paleAmber },
  plate: { width: 164, height: 164, borderRadius: 90, backgroundColor: palette.white, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowColor: palette.forest, shadowOpacity: 0.1, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  plateInner: { width: 134, height: 134, borderRadius: 70, backgroundColor: palette.paleSage, alignItems: 'center', justifyContent: 'center' },
  foodLeaf: { transform: [{ rotate: '-22deg' }] },
  plateAccent: { width: 25, height: 25, borderRadius: 15, backgroundColor: palette.amber, position: 'absolute', right: 19, bottom: 22 },
  floating: { position: 'absolute', top: 34, right: 27, width: 38, height: 38, borderRadius: 14, backgroundColor: palette.amber, alignItems: 'center', justifyContent: 'center' },
  bottom: { width: '100%', gap: 13, paddingBottom: 9 },
  tagline: { textAlign: 'center', marginBottom: 5 },
  footer: { textAlign: 'center', marginTop: 4 },
});
