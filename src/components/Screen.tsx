import type { PropsWithChildren, ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

type Props = PropsWithChildren<{ header?: ReactNode; scroll?: boolean; bottomInset?: boolean }>;

/**
 * App shell: warm cream ground with two soft spice-tinted arcs in the
 * top corners (turmeric + cardamom) so every screen shares the thali feel.
 */
export function Screen({ children, header, scroll = true, bottomInset = false }: Props) {
  const colors = useTheme();
  return (
    <SafeAreaView edges={bottomInset ? ['top', 'bottom'] : ['top']} style={[styles.safe, { backgroundColor: colors.background }]}>
      <View pointerEvents="none" style={[styles.arc, styles.arcTurmeric, { backgroundColor: palette.turmeric }]} />
      <View pointerEvents="none" style={[styles.arc, styles.arcLeaf, { backgroundColor: palette.cardamom }]} />
      {header}
      {scroll ? (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.inner}>{children}</View>
        </ScrollView>
      ) : (
        <View style={[styles.inner, styles.fill]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, overflow: 'hidden' },
  arc: { position: 'absolute', borderRadius: 999, opacity: 0.13 },
  arcTurmeric: { width: 260, height: 260, top: -150, right: -90 },
  arcLeaf: { width: 190, height: 190, top: -110, left: -80, opacity: 0.1 },
  content: { flexGrow: 1 },
  inner: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 32 },
  fill: { flex: 1 },
});
