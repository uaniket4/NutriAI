import type { ComponentProps, PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text as NativeText, TextInput, View } from 'react-native';
import type { StyleProp, TextInputProps, TextProps, ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { useAppStore } from '@/state/app-store';

type TypeProps = TextProps & { size?: number; weight?: 'regular' | 'medium' | 'semibold' | 'bold'; muted?: boolean };
export function AppText({ size = 15, weight = 'regular', muted = false, style, ...props }: TypeProps) {
  const colors = useTheme();
  return (
    <NativeText
      maxFontSizeMultiplier={1.5}
      style={[{ color: muted ? colors.muted : colors.text, fontSize: size, fontWeight: weight === 'regular' ? '400' : weight === 'medium' ? '500' : weight === 'semibold' ? '600' : '700' }, style]}
      {...props}
    />
  );
}

export function Card({ children, style, delay = 0 }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; delay?: number }>) {
  const colors = useTheme();
  return (
    <Animated.View entering={FadeInDown.delay(delay).duration(360)} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>
      {children}
    </Animated.View>
  );
}

type ButtonProps = Omit<ComponentProps<typeof Pressable>, 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'quiet';
  icon?: LucideIcon;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({ title, variant = 'primary', icon: Icon, compact = false, style, ...props }: ButtonProps) {
  const colors = useTheme();
  const isDark = useAppStore((state) => state.theme === 'dark');
  const background = variant === 'primary' ? colors.accent : variant === 'secondary' ? colors.accentSoft : 'transparent';
  const foreground = variant === 'primary' ? (isDark ? palette.forest : palette.white) : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, compact && styles.buttonCompact, { backgroundColor: background, opacity: pressed ? 0.78 : 1 }, style]}
      {...props}
    >
      {Icon ? <Icon size={18} color={foreground} strokeWidth={2} /> : null}
      <NativeText maxFontSizeMultiplier={1.4} style={[styles.buttonText, { color: foreground }]}>{title}</NativeText>
    </Pressable>
  );
}

export function Pill({ children, selected = false }: PropsWithChildren<{ selected?: boolean }>) {
  const colors = useTheme();
  return <View style={[styles.pill, { backgroundColor: selected ? colors.accentSoft : colors.background }]}><AppText size={12} weight="semibold">{children}</AppText></View>;
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const colors = useTheme();
  const width = `${Math.max(0, Math.min(1, value)) * 100}%` as `${number}%`;
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={[styles.track, { backgroundColor: colors.track }]}>
      <View style={[styles.fill, { width, backgroundColor: color ?? colors.accent }]} />
    </View>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useTheme();
  return (
    <View style={styles.sectionHeading}>
      <AppText size={18} weight="bold">{title}</AppText>
      {action ? <Pressable accessibilityRole="button" onPress={onAction}><AppText size={13} weight="semibold" style={{ color: colors.accent }}>{action}</AppText></Pressable> : null}
    </View>
  );
}

export function Avatar({ size = 46 }: { size?: number }) {
  return <View accessibilityLabel="Aanya's profile" style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}><AppText size={size * 0.33} weight="bold" style={{ color: palette.forest }}>A</AppText></View>;
}

export function Divider() {
  const colors = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

type FieldProps = TextInputProps & {
  label: string;
  error?: string;
  containerStyle?: StyleProp<ViewStyle>;
};

export function FormField({ label, error, style, containerStyle, ...props }: FieldProps) {
  const colors = useTheme();
  return (
    <View style={[styles.fieldContainer, containerStyle]}>
      <AppText size={13} weight="semibold">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
        style={[styles.input, { backgroundColor: colors.surface, borderColor: error ? palette.danger : colors.border, color: colors.text }, style]}
        {...props}
      />
      {error ? <AppText size={12} style={{ color: palette.danger }}>{error}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  button: { minHeight: 54, borderRadius: 17, paddingHorizontal: 20, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  buttonCompact: { minHeight: 43, borderRadius: 14, paddingHorizontal: 15 },
  buttonText: { fontSize: 15, fontWeight: '700' },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  track: { height: 8, borderRadius: 8, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 8 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 13 },
  avatar: { backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  fieldContainer: { gap: 7 },
  input: { minHeight: 50, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, fontSize: 15 },
});
