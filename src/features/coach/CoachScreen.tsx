import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { ArrowLeft, Mic, Plus, Send, Sparkles, Trash2, Volume2 } from 'lucide-react-native';
import { ActivityIndicator, Alert, AppState, ScrollView, StyleSheet, TextInput, View, type ScrollViewInstance } from 'react-native';

import { AppText, ScalePressable } from '@/components/ui';
import { Screen } from '@/components/Screen';
import { useAppStore } from '@/state/app-store';
import { getMessages } from '@/i18n/translations';
import { useTheme } from '@/theme/use-theme';
import { palette } from '@/theme/palette';
import { useCoachStore, type CoachUiMessage } from './coach-store';

function formatStamp(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function CoachScreen() {
  const colors = useTheme();
  const language = useAppStore((state) => state.language);
  const onAccent = palette.ink;
  const onAccentMuted = 'rgba(5,5,5,0.62)';
  const t = getMessages(language);

  const conversations = useCoachStore((state) => state.conversations);
  const conversationsLoading = useCoachStore((state) => state.conversationsLoading);
  const activeConversationId = useCoachStore((state) => state.activeConversationId);
  const messages = useCoachStore((state) => state.messages);
  const messagesLoading = useCoachStore((state) => state.messagesLoading);
  const sendError = useCoachStore((state) => state.sendError);
  const loadConversations = useCoachStore((state) => state.loadConversations);
  const startConversation = useCoachStore((state) => state.startConversation);
  const selectConversation = useCoachStore((state) => state.selectConversation);
  const removeConversation = useCoachStore((state) => state.removeConversation);
  const send = useCoachStore((state) => state.send);
  const retry = useCoachStore((state) => state.retry);
  const refreshMessages = useCoachStore((state) => state.refreshMessages);

  const [value, setValue] = useState('');
  const [listening, setListening] = useState(false);
  const [starting, setStarting] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);

  useFocusEffect(
    useCallback(() => {
      void loadConversations();
    }, [loadConversations]),
  );

  // Refresh on foreground: polling timers may be throttled while backgrounded.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refreshMessages();
        void loadConversations();
      }
    });
    return () => subscription.remove();
  }, [refreshMessages, loadConversations]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  const sending = messages.some((message) => message.status === 'pending' || message.status === 'processing');

  async function handleNewChat() {
    if (starting) return;
    setStarting(true);
    await startConversation();
    setStarting(false);
  }

  function confirmDelete(conversationId: string) {
    Alert.alert(t.coachDeleteConversation, t.coachDeleteConfirm, [
      { text: t.coachCancel, style: 'cancel' },
      {
        text: t.coachDelete,
        style: 'destructive',
        onPress: () => void removeConversation(conversationId),
      },
    ]);
  }

  function sendCurrent(text = value) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setValue('');
    setListening(false);
    void send(trimmed, language);
  }

  if (activeConversationId === null) {
    return (
      <Screen>
        <View style={styles.header}>
          <View style={styles.headerIcon}><Sparkles size={18} color={colors.accent} /></View>
          <View style={styles.headerText}>
            <AppText size={21} weight="bold">{t.coachScreenTitle}</AppText>
            <AppText size={13} muted>{t.coachSubtitle}</AppText>
          </View>
          <ScalePressable
            accessibilityRole="button"
            accessibilityLabel={t.coachNewChat}
            disabled={starting}
            onPress={() => void handleNewChat()}
            style={[styles.newChatButton, { backgroundColor: colors.accent }]}
          >
            {starting ? <ActivityIndicator size="small" color={onAccent} /> : <Plus size={18} color={onAccent} />}
          </ScalePressable>
        </View>
        <ScrollView style={styles.conversation} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
          {conversationsLoading ? (
            <ActivityIndicator style={styles.loading} color={colors.accent} />
          ) : conversations.length === 0 ? (
            <View style={styles.emptyState}>
              <Sparkles size={28} color={colors.accent} />
              <AppText size={14} muted style={styles.emptyText}>{t.coachEmptyConversations}</AppText>
            </View>
          ) : (
            conversations.map((conversation) => (
              <ScalePressable
                key={conversation.id}
                accessibilityRole="button"
                onPress={() => void selectConversation(conversation.id)}
                style={[styles.conversationRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <View style={styles.conversationText}>
                  <AppText size={15} weight="medium" numberOfLines={1}>{conversation.title}</AppText>
                  <AppText size={12} muted>
                    {formatStamp(conversation.last_message_at ?? conversation.updated_at)}
                    {conversation.message_count > 0 ? ` · ${conversation.message_count}` : ''}
                  </AppText>
                </View>
                <ScalePressable
                  accessibilityRole="button"
                  accessibilityLabel={t.coachDeleteConversation}
                  onPress={() => confirmDelete(conversation.id)}
                  style={styles.deleteButton}
                >
                  <Trash2 size={16} color={colors.muted} />
                </ScalePressable>
              </ScalePressable>
            ))
          )}
        </ScrollView>
      </Screen>
    );
  }

  const activeTitle = conversations.find((conversation) => conversation.id === activeConversationId)?.title;

  return (
    <Screen scroll={false}>
      <View style={styles.header}>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.coachBack}
          onPress={() => void selectConversation(null)}
          style={[styles.backButton, { borderColor: colors.border }]}
        >
          <ArrowLeft size={17} color={colors.text} />
        </ScalePressable>
        <View style={styles.headerText}>
          <AppText size={17} weight="bold" numberOfLines={1}>{activeTitle ?? t.coachScreenTitle}</AppText>
        </View>
        <ScalePressable
          accessibilityRole="button"
          accessibilityLabel={t.coachDeleteConversation}
          onPress={() => confirmDelete(activeConversationId)}
          style={styles.deleteButton}
        >
          <Trash2 size={17} color={colors.muted} />
        </ScalePressable>
      </View>
      <ScrollView ref={scrollRef} style={styles.conversation} contentContainerStyle={styles.messages} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {messagesLoading ? (
          <ActivityIndicator style={styles.loading} color={colors.accent} />
        ) : messages.length === 0 ? (
          <View style={styles.emptyState}>
            <Sparkles size={28} color={colors.accent} />
            <AppText size={14} muted style={styles.emptyText}>{t.coachEmptyChat}</AppText>
          </View>
        ) : (
          messages.map((message) => (
            <CoachMessageBubble
              key={message.id}
              message={message}
              colors={colors}
              t={t}
              onAccent={onAccent}
              onAccentMuted={onAccentMuted}
              sending={sending}
              onRetry={(clientMessageId) => void retry(clientMessageId, language)}
            />
          ))
        )}
        {sendError ? (
          <View style={[styles.notice, { backgroundColor: colors.accentSoft }]}>
            <AppText size={12} style={{ color: colors.accentText }}>{sendError}</AppText>
          </View>
        ) : null}
        <View style={[styles.notice, { backgroundColor: colors.accentSoft }]}><Volume2 size={14} color={colors.accent} /><AppText size={11} muted>{t.voiceNote}</AppText></View>
      </ScrollView>

      <View style={styles.composerArea}>
        {messages.length < 3 ? (
          <View style={styles.prompts}>
            <AppText size={12} muted>{t.suggestion}</AppText>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.promptList}>
              {t.prompts.map((prompt) => (
                <ScalePressable key={prompt} accessibilityRole="button" disabled={sending} onPress={() => sendCurrent(prompt)} style={[styles.prompt, { borderColor: colors.border, backgroundColor: colors.surface }]}>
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
            onSubmitEditing={() => sendCurrent()}
            returnKeyType="send"
            editable={!sending}
            style={[styles.input, { color: colors.text }]}
          />
          {value.trim() ? (
            <ScalePressable accessibilityRole="button" accessibilityLabel="Send message" disabled={sending} onPress={() => sendCurrent()} style={[styles.sendButton, { backgroundColor: colors.accent }]}><Send size={17} color={onAccent} /></ScalePressable>
          ) : (
            <ScalePressable accessibilityRole="button" accessibilityLabel={listening ? t.listening : 'Preview voice conversation'} onPress={() => setListening((current) => !current)} style={[styles.micButton, { backgroundColor: listening ? colors.secondary : colors.accent }]}><Mic size={18} color={onAccent} /></ScalePressable>
          )}
        </View>
        {listening ? <AppText size={11} style={[styles.listeningText, { color: colors.accentText }]}>{t.listening}</AppText> : null}
      </View>
    </Screen>
  );
}

function CoachMessageBubble({
  message,
  colors,
  t,
  onAccent,
  onAccentMuted,
  sending,
  onRetry,
}: {
  message: CoachUiMessage;
  colors: ReturnType<typeof useTheme>;
  t: ReturnType<typeof getMessages>;
  onAccent: string;
  onAccentMuted: string;
  sending: boolean;
  onRetry: (clientMessageId: string) => void;
}) {
  if (message.role === 'user' && (message.status === 'pending' || message.status === 'processing')) {
    return (
      <View style={[styles.messageRow, styles.userRow]}>
        <View style={[styles.bubble, { backgroundColor: colors.accent, borderColor: colors.accent }]}>
          <AppText style={{ color: onAccent, lineHeight: 22 }}>{message.content}</AppText>
          <AppText size={10} style={{ color: onAccentMuted, fontSize: 10, marginTop: 8, alignSelf: 'flex-end' }}>{t.coachThinking}</AppText>
        </View>
      </View>
    );
  }
  if (message.role === 'user' && message.status === 'failed') {
    return (
      <View style={[styles.messageRow, styles.userRow]}>
        <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppText size={13} style={{ color: colors.accentText }}>{t.coachMessageFailed}</AppText>
          <AppText style={{ color: colors.text, lineHeight: 22, marginTop: 4 }}>{message.content}</AppText>
          {message.clientMessageId ? (
            <ScalePressable
              accessibilityRole="button"
              disabled={sending}
              onPress={() => onRetry(message.clientMessageId as string)}
              style={styles.retryButton}
            >
              <AppText size={12} weight="medium" style={{ color: colors.accent }}>{t.coachRetry}</AppText>
            </ScalePressable>
          ) : null}
        </View>
      </View>
    );
  }
  if (message.role === 'assistant' && (message.status === 'pending' || message.status === 'processing')) {
    return (
      <View style={styles.messageRow}>
        <View style={[styles.coachIcon, { backgroundColor: colors.accentSoft }]}><Sparkles size={14} color={colors.accent} /></View>
        <View style={[styles.bubble, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 8 }]}>
          <ActivityIndicator size="small" color={colors.accent} />
          <AppText size={13} muted>{t.coachThinking}</AppText>
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.messageRow, message.role === 'user' && styles.userRow]}>
      {message.role === 'assistant' ? <View style={[styles.coachIcon, { backgroundColor: colors.accentSoft }]}><Sparkles size={14} color={colors.accent} /></View> : null}
      <View style={[styles.bubble, message.role === 'user' ? { backgroundColor: colors.accent, borderColor: colors.accent } : { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AppText style={message.role === 'user' ? { color: onAccent, lineHeight: 22 } : undefined}>{message.content}</AppText>
        <AppText size={10} muted={message.role === 'assistant'} style={message.role === 'user' ? { color: onAccentMuted, fontSize: 10, marginTop: 8, alignSelf: 'flex-end' } : styles.time}>
          {message.role === 'assistant' ? 'Nutritone' : t.justNow}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8, paddingBottom: 16 },
  headerIcon: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.sage, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, gap: 4 },
  backButton: { width: 36, height: 36, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  newChatButton: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  deleteButton: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  conversation: { flex: 1 },
  listContent: { paddingTop: 8, paddingBottom: 16, gap: 10 },
  conversationRow: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
  conversationText: { flex: 1, gap: 2 },
  messages: { paddingTop: 8, paddingBottom: 16, gap: 16 },
  emptyState: { alignItems: 'center', gap: 10, paddingVertical: 48 },
  emptyText: { textAlign: 'center', maxWidth: 280 },
  loading: { marginTop: 48 },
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
