import { useEffect, useState, type ComponentProps, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text as NativeText, TextInput, View } from 'react-native';
import type { LayoutChangeEvent, StyleProp, TextInputProps, TextProps, ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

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
    <Animated.View entering={FadeInDown.delay(delay).duration(360)} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, styles.cardShadow, style]}>
      {children}
    </Animated.View>
  );
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function ScalePressable({ children, style, onPressIn, onPressOut, ...props }: ComponentProps<typeof Pressable>) {
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...props}
      onPressIn={(event) => {
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
        scale.value = withSpring(0.96, { damping: 18, stiffness: 500 });
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        // eslint-disable-next-line react-hooks/immutability -- Reanimated shared value
        scale.value = withSpring(1, { damping: 14, stiffness: 260 });
        onPressOut?.(event);
      }}
      style={[style, animatedStyle]}
    >
      {children}
    </AnimatedPressable>
  );
}

type ButtonProps = Omit<ComponentProps<typeof Pressable>, 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'quiet';
  icon?: LucideIcon;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({ title, variant = 'primary', icon: Icon, compact = false, style, disabled, ...props }: ButtonProps) {
  const colors = useTheme();
  const background = variant === 'primary' ? colors.accent : variant === 'secondary' ? colors.accentSoft : 'transparent';
  const foreground = variant === 'primary' ? palette.ink : colors.text;
  return (
    <ScalePressable
      accessibilityRole="button"
      disabled={disabled}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        { backgroundColor: background },
        variant === 'primary' && styles.buttonShadow,
        disabled && { opacity: 0.55 },
        style,
      ]}
      {...props}
    >
      {Icon ? <Icon size={18} color={foreground} strokeWidth={2} /> : null}
      <NativeText maxFontSizeMultiplier={1.4} style={[styles.buttonText, { color: foreground }]}>{title}</NativeText>
    </ScalePressable>
  );
}

export function Pill({ children, selected = false }: PropsWithChildren<{ selected?: boolean }>) {
  const colors = useTheme();
  return <View style={[styles.pill, { backgroundColor: selected ? colors.accentSoft : colors.background }]}><AppText size={12} weight="semibold">{children}</AppText></View>;
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const colors = useTheme();
  const [trackWidth, setTrackWidth] = useState(0);
  const progress = useSharedValue(0);
  const clamped = Math.max(0, Math.min(1, value));
  useEffect(() => {
    progress.value = withTiming(clamped, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [clamped, progress]);
  const onLayout = (event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width);
  const fillStyle = useAnimatedStyle(() => ({ width: trackWidth * progress.value }), [trackWidth]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      onLayout={onLayout}
      style={[styles.track, { backgroundColor: colors.track }]}
    >
      <Animated.View style={[styles.fill, { backgroundColor: color ?? colors.accent }, fillStyle]} />
    </View>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useTheme();
  return (
    <View style={styles.sectionHeading}>
      <AppText size={18} weight="bold">{title}</AppText>
      {action ? <Pressable accessibilityRole="button" onPress={onAction}><AppText size={13} weight="semibold" style={{ color: colors.accentText }}>{action}</AppText></Pressable> : null}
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
  card: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  cardShadow: {
    shadowColor: palette.forest,
    shadowOpacity: 0.07,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  button: { minHeight: 56, borderRadius: 999, paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  buttonCompact: { minHeight: 44, borderRadius: 999, paddingHorizontal: 18 },
  buttonShadow: {
    shadowColor: palette.ink,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  buttonText: { fontSize: 15, fontWeight: '700' },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  track: { height: 8, borderRadius: 8, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 8 },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  avatar: { backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  fieldContainer: { gap: 8 },
  input: { minHeight: 52, borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, fontSize: 15 },
});
