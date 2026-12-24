import { Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';
import { Footprints, House, MessageCircle, TrendingUp, Utensils } from 'lucide-react-native';

import { getMessages } from '@/i18n/translations';
import { useAppStore } from '@/state/app-store';
import { useTheme } from '@/theme/use-theme';
import { AuthenticatedGate } from '@/components/AuthenticatedGate';

export default function TabLayout() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));

  return (
    <AuthenticatedGate>
      <Tabs
        screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.spice,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.tab,
          borderTopColor: colors.border,
          paddingTop: 8,
          paddingBottom: 6,
          borderTopWidth: StyleSheet.hairlineWidth,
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
    </AuthenticatedGate>
  );
}
