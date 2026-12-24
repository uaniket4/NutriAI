import { useState } from 'react';
import { Mic, Send, Sparkles, Volume2 } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { AppText, Pill } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';

type Message = { id: number; text: string; from: 'user' | 'coach' };

export function CoachScreen() {
  const colors = useTheme();
  const t = getMessages(useAppStore((state) => state.language));
  const [value, setValue] = useState('');
  const [listening, setListening] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{ id: 1, text: t.coachGreeting, from: 'coach' }]);

  function sendMessage(text = value) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setMessages((items) => [...items, { id: Date.now(), text: trimmed, from: 'user' }]);
    setValue('');
    setListening(false);
  }

  return (
    <Screen scroll={false}>
      <View style={styles.header}>
        <View style={styles.headerIcon}><Sparkles size={19} color={palette.leafDeep} /></View>
        <View style={styles.headerText}><AppText size={21} weight="bold">{t.coachScreenTitle}</AppText><AppText size={13} muted>{t.coachSubtitle}</AppText></View>
        <Pill>{t.previewTag}</Pill>
      </View>
      <ScrollView style={styles.conversation} contentContainerStyle={styles.messages} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.date}><View style={[styles.dateLine, { backgroundColor: colors.border }]} /><AppText size={11} muted>{t.todayDivider}</AppText><View style={[styles.dateLine, { backgroundColor: colors.border }]} /></View>
        {messages.map((message) => (
          <View key={message.id} style={[styles.messageRow, message.from === 'user' && styles.userRow]}>
            {message.from === 'coach' ? <View style={[styles.coachIcon, { backgroundColor: colors.accentSoft }]}><Sparkles size={14} color={colors.accent} /></View> : null}
            <View style={[styles.bubble, message.from === 'coach' ? { backgroundColor: colors.surface, borderColor: colors.border } : { backgroundColor: colors.accent, borderColor: colors.accent }]}>
              <AppText style={message.from === 'user' ? styles.userMessage : undefined}>{message.text}</AppText>
              <AppText size={10} muted={message.from === 'coach'} style={message.from === 'user' ? styles.userTime : styles.time}>{message.from === 'coach' ? 'NutriAI · 9:41 AM' : t.justNow}</AppText>
            </View>
          </View>
        ))}
        <View style={[styles.notice, { backgroundColor: colors.accentSoft }]}><Volume2 size={14} color={colors.accent} /><AppText size={11} muted>{t.voiceNote}</AppText></View>
      </ScrollView>

      <View style={styles.composerArea}>
        {messages.length < 3 ? (
          <View style={styles.prompts}>
            <AppText size={12} muted>{t.suggestion}</AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promptList}>
              {t.prompts.map((prompt) => (
                <Pressable key={prompt} accessibilityRole="button" onPress={() => sendMessage(prompt)} style={[styles.prompt, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                  <AppText size={12} weight="medium">{prompt}</AppText>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
        <View style={[styles.composer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <TextInput
            accessibilityLabel="Message your coach"
            placeholder={t.coachPlaceholder}
            placeholderTextColor={colors.muted}
            value={value}
            onChangeText={setValue}
            onSubmitEditing={() => sendMessage()}
            returnKeyType="send"
            style={[styles.input, { color: colors.text }]}
          />
          {value.trim() ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Send message" onPress={() => sendMessage()} style={[styles.sendButton, { backgroundColor: colors.spice }]}><Send size={17} color={palette.white} /></Pressable>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel={listening ? t.listening : 'Preview voice conversation'} onPress={() => setListening((current) => !current)} style={[styles.micButton, { backgroundColor: listening ? colors.secondary : colors.accent }]}><Mic size={18} color={palette.white} /></Pressable>
          )}
        </View>
        {listening ? <AppText size={11} style={styles.listeningText}>{t.listening}</AppText> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingTop: 5, paddingBottom: 14 },
  headerIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: palette.turmeric, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 2 },
  conversation: { flex: 1 },
  messages: { paddingBottom: 12, gap: 15 },
  date: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginVertical: 13 },
  dateLine: { width: 34, height: StyleSheet.hairlineWidth },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '90%' },
  userRow: { alignSelf: 'flex-end' },
  coachIcon: { width: 27, height: 27, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bubble: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 9, borderRadius: 21, borderBottomLeftRadius: 7, maxWidth: '94%' },
  userMessage: { color: palette.white, lineHeight: 22 },
  time: { marginTop: 8, alignSelf: 'flex-end' },
  userTime: { marginTop: 8, alignSelf: 'flex-end', color: '#D5E4D2', fontSize: 10 },
  notice: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginTop: 2 },
  composerArea: { paddingTop: 10, paddingBottom: 4 },
  prompts: { marginBottom: 12, gap: 9 },
  promptList: { gap: 8, paddingRight: 10 },
  prompt: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, maxWidth: 230 },
  composer: { minHeight: 58, borderWidth: 1, borderRadius: 21, flexDirection: 'row', alignItems: 'center', paddingLeft: 15, paddingRight: 6 },
  input: { flex: 1, fontSize: 14, minHeight: 48, paddingVertical: 10 },
  micButton: { width: 43, height: 43, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  sendButton: { width: 43, height: 43, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  listeningText: { marginTop: 8, textAlign: 'center', color: palette.forest },
});
