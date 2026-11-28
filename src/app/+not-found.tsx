import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Screen } from '@/components/Screen';
import { AppText, Button } from '@/components/ui';

export default function NotFoundScreen() {
  return (
    <Screen scroll={false}>
      <View style={styles.container}>
        <AppText size={28} weight="bold">This page wandered off.</AppText>
        <AppText muted>Let’s get you back to your wellness space.</AppText>
        <Button title="Go to home" onPress={() => router.replace('/(tabs)/home')} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', gap: 16 },
});
