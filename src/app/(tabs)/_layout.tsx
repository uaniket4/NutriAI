import { Tabs } from 'expo-router';
import { Footprints, House, MessageCircle, TrendingUp, Utensils, WifiOff } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui';
import { useAuth } from '@/features/auth/AuthProvider';
import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { AuthenticatedGate } from '@/components/AuthenticatedGate';

export default function TabLayout() {
  const colors = useTheme();
  const insets = useSafeAreaInsets();
  const t = getMessages(useAppStore((state) => state.language));
  const { isOffline, sessionRecovering } = useAuth();
  const showOfflineBanner = isOffline || sessionRecovering;

  return (
    <AuthenticatedGate>
      <View style={styles.container}>
        {showOfflineBanner ? (
          <View
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.banner, { backgroundColor: colors.accentSoft, paddingTop: insets.top + 6 }]}
          >
            <WifiOff size={14} color={colors.accentText} />
            <AppText size={12} weight="semibold" style={{ color: colors.accentText, flex: 1 }}>
              {t.auth.offlineBanner}
            </AppText>
          </View>
        ) : null}
        <Tabs
          screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.accentText,
          tabBarInactiveTintColor: colors.muted,
          tabBarStyle: {
            backgroundColor: colors.tab,
            borderTopColor: colors.border,
            borderTopWidth: StyleSheet.hairlineWidth,
            paddingTop: 8,
            paddingBottom: 8,
          },
          tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
          }}
        >
        <Tabs.Screen name="home" options={{ title: t.tabs.home, tabBarAccessibilityLabel: t.tabs.home, tabBarIcon: ({ color, size }) => <House color={color} size={size} /> }} />
        <Tabs.Screen name="food" options={{ title: t.tabs.food, tabBarAccessibilityLabel: t.tabs.food, tabBarIcon: ({ color, size }) => <Utensils color={color} size={size} /> }} />
        <Tabs.Screen name="coach" options={{ title: t.tabs.coach, tabBarAccessibilityLabel: t.tabs.coach, tabBarIcon: ({ color, size }) => <MessageCircle color={color} size={size} /> }} />
        <Tabs.Screen name="activity" options={{ title: t.tabs.activity, tabBarAccessibilityLabel: t.tabs.activity, tabBarIcon: ({ color, size }) => <Footprints color={color} size={size} /> }} />
        <Tabs.Screen name="progress" options={{ title: t.tabs.progress, tabBarAccessibilityLabel: t.tabs.progress, tabBarIcon: ({ color, size }) => <TrendingUp color={color} size={size} /> }} />
        </Tabs>
      </View>
    </AuthenticatedGate>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
});
