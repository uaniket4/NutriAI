import type { ComponentProps, PropsWithChildren, ReactNode } from 'react';
import { Pressable, StyleSheet, Text as NativeText, TextInput, View } from 'react-native';
import type { StyleProp, TextInputProps, TextProps, ViewStyle } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

import { useTheme } from '@/theme/use-theme';
import { cardShadow, palette, radius, typeScale } from '@/theme/palette';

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

type TypeProps = TextProps & {
  size?: number;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold';
  muted?: boolean;
  variant?: keyof typeof typeScale;
};
export function AppText({ size, weight = 'regular', muted = false, variant, style, ...props }: TypeProps) {
  const colors = useTheme();
  const scale = variant ? typeScale[variant] : undefined;
  return (
    <NativeText
      maxFontSizeMultiplier={1.5}
      style={[
        scale,
        {
          color: muted ? colors.muted : colors.text,
          fontSize: size ?? scale?.fontSize ?? 15,
          lineHeight: scale?.lineHeight,
          fontWeight: weight === 'regular' ? '400' : weight === 'medium' ? '500' : weight === 'semibold' ? '600' : '700',
        },
        style,
      ]}
      {...props}
    />
  );
}

/** Small tracked-out label above headings, e.g. "TODAY · YOUR THALI". */
export function Eyebrow({ children, color }: PropsWithChildren<{ color?: string }>) {
  const colors = useTheme();
  return (
    <AppText variant="eyebrow" weight="bold" style={{ color: color ?? colors.spice, textTransform: 'uppercase' }}>
      {children}
    </AppText>
  );
}

export function Card({ children, style, delay = 0 }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; delay?: number }>) {
  const colors = useTheme();
  return (
    <Animated.View
      entering={FadeInDown.delay(delay).duration(360)}
      style={[styles.card, cardShadow, { backgroundColor: colors.surface, borderColor: colors.border, shadowColor: colors.shadow }, style]}
    >
      {children}
    </Animated.View>
  );
}

type ButtonProps = Omit<ComponentProps<typeof Pressable>, 'style'> & {
  title: string;
  variant?: 'primary' | 'secondary' | 'spice' | 'quiet';
  icon?: LucideIcon;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({ title, variant = 'primary', icon: Icon, compact = false, style, disabled, ...props }: ButtonProps) {
  const colors = useTheme();
  const background =
    variant === 'primary' ? colors.accent : variant === 'spice' ? colors.spice : variant === 'secondary' ? colors.secondarySoft : 'transparent';
  const foreground = variant === 'primary' ? colors.onAccent : variant === 'spice' ? palette.white : colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      style={({ pressed }) => [styles.button, compact && styles.buttonCompact, { backgroundColor: background, opacity: disabled ? 0.45 : pressed ? 0.82 : 1 }, style]}
      {...props}
    >
      {Icon ? <Icon size={18} color={foreground} strokeWidth={2.2} /> : null}
      <NativeText maxFontSizeMultiplier={1.4} style={[styles.buttonText, { color: foreground }]}>{title}</NativeText>
    </Pressable>
  );
}

export function Pill({ children, selected = false, tone = 'sage' }: PropsWithChildren<{ selected?: boolean; tone?: 'sage' | 'turmeric' | 'chilli' }>) {
  const colors = useTheme();
  const bg = tone === 'turmeric' ? colors.secondarySoft : tone === 'chilli' ? colors.spiceSoft : selected ? colors.accentSoft : colors.background;
  return (
    <View style={[styles.pill, { backgroundColor: bg }]}>
      <AppText size={11.5} weight="bold" style={{ letterSpacing: 0.4 }}>{children}</AppText>
    </View>
  );
}

export function ProgressBar({ value, color, height = 9 }: { value: number; color?: string; height?: number }) {
  const colors = useTheme();
  const width = `${Math.max(0, Math.min(1, value)) * 100}%` as `${number}%`;
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={[styles.track, { height, backgroundColor: colors.track }]}>
      <View style={[styles.fill, { width, backgroundColor: color ?? colors.secondary }]} />
    </View>
  );
}

export function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const colors = useTheme();
  return (
    <View style={styles.sectionHeading}>
      <AppText variant="heading" weight="bold">{title}</AppText>
      {action ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8}>
          <AppText size={13} weight="bold" style={{ color: colors.spice }}>{action}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Rounded-square icon chip used across screens. */
export function IconBadge({ icon: Icon, tone = 'sage', size = 42 }: { icon: LucideIcon; tone?: 'sage' | 'turmeric' | 'chilli' | 'leaf'; size?: number }) {
  const colors = useTheme();
  const bg = tone === 'turmeric' ? colors.secondarySoft : tone === 'chilli' ? colors.spiceSoft : tone === 'leaf' ? colors.accent : colors.accentSoft;
  const fg = tone === 'turmeric' ? palette.turmeric : tone === 'chilli' ? colors.spice : tone === 'leaf' ? colors.onAccent : colors.accent;
  return (
    <View style={[styles.iconBadge, { width: size, height: size, borderRadius: size * 0.36, backgroundColor: bg }]}>
      <Icon size={size * 0.46} color={fg} strokeWidth={2.1} />
    </View>
  );
}

/** Settings-style row: icon chip, title/subtitle, trailing node. */
export function ListRow({
  icon, title, subtitle, trailing, onPress, tone,
}: {
  icon: LucideIcon; title: string; subtitle?: string; trailing?: ReactNode; onPress?: () => void; tone?: 'sage' | 'turmeric' | 'chilli' | 'leaf';
}) {
  const content = (
    <>
      <IconBadge icon={icon} tone={tone} size={40} />
      <View style={styles.rowText}>
        <AppText weight="semibold">{title}</AppText>
        {subtitle ? <AppText size={12.5} muted>{subtitle}</AppText> : null}
      </View>
      {trailing}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.75 : 1 }]}>
      {content}
    </Pressable>
  );
}

export function Avatar({ size = 46, label = 'A' }: { size?: number; label?: string }) {
  return (
    <View accessibilityLabel="Profile" style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <AppText size={size * 0.36} weight="bold" style={{ color: palette.cream }}>{label}</AppText>
    </View>
  );
}

export function Divider() {
  const colors = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 52 }} />;
}

type FieldProps = TextInputProps & { label: string; error?: string; containerStyle?: StyleProp<ViewStyle> };
export function FormField({ label, error, style, containerStyle, ...props }: FieldProps) {
  const colors = useTheme();
  return (
    <View style={[styles.fieldContainer, containerStyle]}>
      <AppText size={13} weight="semibold">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error}
        placeholderTextColor={colors.muted}
        selectionColor={colors.secondary}
        style={[styles.input, { backgroundColor: colors.surfaceWarm, borderColor: error ? palette.danger : colors.border, color: colors.text }, style]}
        {...props}
      />
      {error ? <AppText size={12} style={{ color: palette.danger }}>{error}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  button: { minHeight: 56, borderRadius: radius.md, paddingHorizontal: 22, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10 },
  buttonCompact: { minHeight: 44, borderRadius: radius.sm, paddingHorizontal: 16 },
  buttonText: { fontSize: 15, fontWeight: '700', letterSpacing: 0.2 },
  pill: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 11, paddingVertical: 6 },
  track: { borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: radius.pill },
  sectionHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 13, marginTop: 4 },
  iconBadge: { alignItems: 'center', justifyContent: 'center' },
  row: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 13 },
  rowText: { flex: 1, gap: 3 },
  avatar: { backgroundColor: palette.leaf, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.turmeric },
  fieldContainer: { gap: 7 },
  input: { minHeight: 54, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 15, fontSize: 15 },
});
