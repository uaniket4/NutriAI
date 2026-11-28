import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { CircleAlert, Leaf, type LucideIcon } from 'lucide-react-native';

import { AppText, Button, Card } from '@/components/ui';
import { useTheme } from '@/theme/use-theme';

type Props = {
  type: 'empty' | 'loading' | 'error';
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
};

const stateIcons: Record<'empty' | 'error', LucideIcon> = {
  empty: Leaf,
  error: CircleAlert,
};

export function FeedbackState({ type, title, description, actionLabel, onAction }: Props) {
  const colors = useTheme();
  const Icon = type === 'loading' ? null : stateIcons[type];

  return (
    <Card style={styles.card}>
      <View
        accessibilityLabel={type === 'loading' ? title : undefined}
        accessibilityRole={type === 'loading' ? 'progressbar' : undefined}
        accessibilityLiveRegion={type === 'error' ? 'assertive' : 'polite'}
        style={[styles.icon, { backgroundColor: colors.accentSoft }]}
      >
        {Icon ? <Icon size={21} color={type === 'error' ? colors.secondary : colors.accent} /> : <ActivityIndicator color={colors.accent} />}
      </View>
      <AppText size={17} weight="semibold">{title}</AppText>
      <AppText size={13} muted style={styles.description}>{description}</AppText>
      {actionLabel && onAction ? <Button title={actionLabel} onPress={onAction} compact variant="secondary" style={styles.button} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 20 },
  icon: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginBottom: 13 },
  description: { textAlign: 'center', lineHeight: 19, marginTop: 6 },
  button: { marginTop: 14 },
});
