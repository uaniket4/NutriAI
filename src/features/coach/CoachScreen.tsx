import { useEffect, useRef, useState } from 'react';
import { Mic, Send, Sparkles, Volume2 } from 'lucide-react-native';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';

import { AppText, Pill, ScalePressable } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { askCoach, CoachError, type CoachErrorCode } from './coach-service';

type Message =
  | { id: number; kind: 'text'; text: string; from: 'user' | 'coach' }
  | { id: number; kind: 'thinking' }
  | { id: number; kind: 'error'; text: string };

export function CoachScreen() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const onAccent = palette.ink;
  const onAccentMuted = 'rgba(5,5,5,0.62)';
  const t = getMessages(language);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const nextId = useRef(2);
  const [value, setValue] = useState('');
  const [listening, setListening] = useState(false);
  const [pending, setPending] = useState(false);
  const [messages, setMessages] = useState<Message[]>([{ id: 1, kind: 'text', text: t.coachGreeting, from: 'coach' }]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  function appendCoachReply(id: number, text: string) {
    setMessages((items) => items.map((item) => (item.id === id ? { id, kind: 'text', text, from: 'coach' as const } : item)));
  }

  function appendCoachError(id: number, code: CoachErrorCode) {
    const text = code === 'UNAUTHORIZED' ? t.coachSignIn : t.coachError;
    setMessages((items) => items.map((item) => (item.id === id ? { id, kind: 'error', text } : item)));
  }

  async function sendMessage(text = value) {
    const trimmed = text.trim();
    if (!trimmed || pending) return;
    const userId = nextId.current;
    const thinkingId = nextId.current + 1;
    nextId.current += 2;
    setMessages((items) => [
      ...items,
      { id: userId, kind: 'text', text: trimmed, from: 'user' },
      { id: thinkingId, kind: 'thinking' },
    ]);
    setValue('');
    setListening(false);
    setPending(true);
    try {
      const reply = await askCoach({ message: trimmed, language });
      appendCoachReply(thinkingId, reply);
    } catch (error) {
      appendCoachError(thinkingId, error instanceof CoachError ? error.code : 'UNKNOWN');
    } finally {
      setPending(false);
    }
  }

  return (
    <Screen scroll={false}>
      <View style={styles.header}>
        <View style={styles.headerIcon}><Sparkles size={18} color={colors.accent} /></View>
        <View style={styles.headerText}><AppText size={21} weight="bold">{t.coachScreenTitle}</AppText><AppText size={13} muted>{t.coachSubtitle}</AppText></View>
        <Pill>{t.previewTag}</Pill>
      </View>
      <ScrollView ref={scrollRef} style={styles.conversation} contentContainerStyle={styles.messages} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <View style={styles.date}><View style={[styles.dateLine, { backgroundColor: colors.border }]} /><AppText size={11} muted>{t.todayDivider}</AppText><View style={[styles.dateLine, { backgroundColor: colors.border }]} /></View>
        {messages.map((message) => {
          if (message.kind === 'thinking') {
            return (
              <View key={message.id} style={styles.messageRow}>
                <View style={[styles.coachIcon, { backgroundColor: colors.accentSoft }]}><Sparkles size={14} color={colors.accent} /></View>
                <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
                  <ActivityIndicator size="small" color={colors.accent} />
                  <AppText size={13} muted>{t.coachThinking}</AppText>
                </View>
              </View>
            );
          }
          if (message.kind === 'error') {
            return (
              <View key={message.id} style={[styles.messageRow, { maxWidth: '90%' }]}>
                <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <AppText size={13} style={{ color: colors.accentText }}>{message.text}</AppText>
                  <ScalePressable accessibilityRole="button" onPress={() => { void sendMessage(lastUserText(messages)); }} style={styles.retryButton} disabled={pending}>
                    <AppText size={12} weight="medium" style={{ color: colors.accent }}>{t.coachRetry}</AppText>
                  </ScalePressable>
                </View>
              </View>
            );
          }
          return (
            <View key={message.id} style={[styles.messageRow, message.from === 'user' && styles.userRow]}>
              {message.from === 'coach' ? <View style={[styles.coachIcon, { backgroundColor: colors.accentSoft }]}><Sparkles size={14} color={colors.accent} /></View> : null}
              <View style={[styles.bubble, message.from === 'coach' ? { backgroundColor: colors.surface, borderColor: colors.border } : { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                <AppText style={message.from === 'user' ? { color: onAccent, lineHeight: 22 } : undefined}>{message.text}</AppText>
                <AppText size={10} muted={message.from === 'coach'} style={message.from === 'user' ? { color: onAccentMuted, fontSize: 10, marginTop: 8, alignSelf: 'flex-end' } : styles.time}>{message.from === 'coach' ? 'Nutritone' : t.justNow}</AppText>
              </View>
            </View>
          );
        })}
        <View style={[styles.notice, { backgroundColor: colors.accentSoft }]}><Volume2 size={14} color={colors.accent} /><AppText size={11} muted>{t.voiceNote}</AppText></View>
      </ScrollView>

      <View style={styles.composerArea}>
        {messages.length < 3 ? (
          <View style={styles.prompts}>
            <AppText size={12} muted>{t.suggestion}</AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promptList}>
              {t.prompts.map((prompt) => (
                <ScalePressable key={prompt} accessibilityRole="button" disabled={pending} onPress={() => sendMessage(prompt)} style={[styles.prompt, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                  <AppText size={12} weight="medium">{prompt}</AppText>
                </ScalePressable>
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
            editable={!pending}
            style={[styles.input, { color: colors.text }]}
          />
          {value.trim() ? (
            <ScalePressable accessibilityRole="button" accessibilityLabel="Send message" disabled={pending} onPress={() => sendMessage()} style={[styles.sendButton, { backgroundColor: colors.accent }]}><Send size={17} color={onAccent} /></ScalePressable>
          ) : (
            <ScalePressable accessibilityRole="button" accessibilityLabel={listening ? t.listening : 'Preview voice conversation'} onPress={() => setListening((current) => !current)} style={[styles.micButton, { backgroundColor: listening ? colors.secondary : colors.accent }]}><Mic size={18} color={onAccent} /></ScalePressable>
          )}
        </View>
        {listening ? <AppText size={11} style={[styles.listeningText, { color: colors.accentText }]}>{t.listening}</AppText> : null}
      </View>
    </Screen>
  );
}

function lastUserText(messages: Message[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.kind === 'text' && message.from === 'user') return message.text;
  }
  return '';
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8, paddingBottom: 16 },
  headerIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 4 },
  conversation: { flex: 1 },
  messages: { paddingTop: 8, paddingBottom: 16, gap: 16 },
  date: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, marginVertical: 16 },
  dateLine: { width: 32, height: StyleSheet.hairlineWidth },
  messageRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, maxWidth: '90%' },
  userRow: { alignSelf: 'flex-end' },
  coachIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  bubble: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, borderRadius: 20, maxWidth: '94%' },
  retryButton: { marginTop: 8, alignSelf: 'flex-end' },
  time: { marginTop: 8, alignSelf: 'flex-end' },
  notice: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, marginTop: 4 },
  composerArea: { paddingTop: 12, paddingBottom: 8 },
  prompts: { marginBottom: 12, gap: 8 },
  promptList: { gap: 8, paddingRight: 8 },
  prompt: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, maxWidth: 230 },
  composer: { minHeight: 56, borderWidth: 1, borderRadius: 20, flexDirection: 'row', alignItems: 'center', paddingLeft: 16, paddingRight: 6 },
  input: { flex: 1, fontSize: 14, minHeight: 48, paddingVertical: 12 },
  micButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  sendButton: { width: 44, height: 44, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  listeningText: { marginTop: 8, textAlign: 'center' },
});
