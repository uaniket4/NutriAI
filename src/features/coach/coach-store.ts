import { create } from 'zustand';
import * as Crypto from 'expo-crypto';

import type { FoodLanguage } from '@/lib/database.types';
import { getMessages as getCoachMessages } from '@/i18n/translations';
import {
  CoachError,
  createConversation,
  deleteConversation,
  getMessages,
  listConversations,
  sendMessage,
  type CoachConversationSummary,
  type CoachMessageRecord,
} from './coach-service';

export type CoachUiMessage = {
  id: string;
  clientMessageId: string | null;
  role: 'user' | 'assistant';
  content: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  createdAt: string;
};

type CoachState = {
  conversations: CoachConversationSummary[];
  conversationsLoading: boolean;
  activeConversationId: string | null;
  messages: CoachUiMessage[];
  messagesLoading: boolean;
  sendError: string | null;

  loadConversations: () => Promise<void>;
  startConversation: () => Promise<string | null>;
  selectConversation: (conversationId: string | null) => Promise<void>;
  removeConversation: (conversationId: string) => Promise<void>;
  send: (content: string, language: FoodLanguage) => Promise<void>;
  retry: (clientMessageId: string, language: FoodLanguage) => Promise<void>;
  refreshMessages: () => Promise<void>;
  reset: () => void;
};

const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 90_000;

function toUiMessage(row: CoachMessageRecord): CoachUiMessage {
  return {
    id: row.id,
    clientMessageId: row.client_message_id,
    role: row.role,
    content: row.content,
    status: row.status,
    createdAt: row.created_at,
  };
}

export const useCoachStore = create<CoachState>()((set, get) => {
  // Monotonic token so stale async results never overwrite a newer selection.
  let selectionToken = 0;
  let pollTimer: ReturnType<typeof setTimeout> | null = null;

  function stopPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function refreshMessagesFor(conversationId: string, token: number) {
    try {
      const rows = await getMessages(conversationId);
      if (token !== selectionToken || get().activeConversationId !== conversationId) return;
      set({ messages: rows.map(toUiMessage), messagesLoading: false });
    } catch {
      if (token === selectionToken) set({ messagesLoading: false });
    }
  }

  // After loading messages, resume polling if the latest user message is
  // still in flight (e.g. app restarted or re-opened mid-inference).
  function resumePollingIfNeeded(conversationId: string, token: number) {
    const inFlight = [...get().messages].reverse().find(
      (message) => message.role === 'user'
        && (message.status === 'pending' || message.status === 'processing')
        && !message.id.startsWith('local-'),
    );
    if (inFlight) {
      pollForReply(conversationId, inFlight.clientMessageId ?? inFlight.id, token, Date.now() + POLL_TIMEOUT_MS);
    }
  }

  // Resolves the persisted user row by its client_message_id so polling keeps
  // working even when the optimistic local row was never replaced by a server
  // row (e.g. the post-'processing' refresh failed transiently).
  function findUserRow(rows: CoachMessageRecord[], key: string) {
    return rows.find((row) => row.client_message_id === key || row.id === key);
  }

  function pollForReply(conversationId: string, messageKey: string, token: number, deadline: number) {
    stopPolling();
    const tick = async () => {
      if (token !== selectionToken || get().activeConversationId !== conversationId) return;
      try {
        const rows = await getMessages(conversationId);
        if (token !== selectionToken || get().activeConversationId !== conversationId) return;
        const ui = rows.map(toUiMessage);
        set({ messages: ui });
        const userRow = findUserRow(rows, messageKey);
        const userMessageId = userRow?.id;
        const replied = Boolean(userMessageId) && rows.some(
          (row) => row.role === 'assistant'
            && row.status === 'completed'
            && row.response_to_message_id === userMessageId,
        );
        if (replied || userRow?.status === 'failed' || userRow?.status === 'completed') {
          if (!replied && userRow?.status === 'failed') {
            set({ messages: ui.map((message) => (
              message.id === userMessageId || message.clientMessageId === userRow.client_message_id
                ? { ...message, status: 'failed' as const }
                : message
            )) });
          }
          return;
        }
      } catch {
        // transient poll failure: keep polling until deadline
      }
      if (Date.now() > deadline) {
        // Final settle: if the message is still in flight, surface it as
        // failed so the composer unblocks and the user can retry (the retry
        // reuses the same client_message_id and is idempotent server-side).
        try {
          const rows = await getMessages(conversationId);
          if (token !== selectionToken || get().activeConversationId !== conversationId) return;
          const ui = rows.map(toUiMessage);
          const userRow = findUserRow(rows, messageKey);
          const userMessageId = userRow?.id;
          const replied = Boolean(userMessageId) && rows.some(
            (row) => row.role === 'assistant'
              && row.status === 'completed'
              && row.response_to_message_id === userMessageId,
          );
          const stuck = !replied && userRow
            && (userRow.status === 'pending' || userRow.status === 'processing');
          set({
            messages: stuck && userMessageId
              ? ui.map((message) => (message.id === userMessageId ? { ...message, status: 'failed' as const } : message))
              : ui,
          });
        } catch {
          // keep current state; user can still retry manually
        }
        return;
      }
      pollTimer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
    };
    pollTimer = setTimeout(() => void tick(), POLL_INTERVAL_MS);
  }

  async function deliver(
    conversationId: string,
    clientMessageId: string,
    content: string,
    language: FoodLanguage,
    token: number,
  ) {
    // Store-level guard: while any user message is in flight, additional
    // sends would mint new client_message_ids and trigger duplicate inference
    // and quota consumption. The composer is disabled in this state too.
    const busy = get().messages.some(
      (message) => message.role === 'user'
        && (message.status === 'pending' || message.status === 'processing'),
    );
    if (busy) return;

    const optimistic: CoachUiMessage = {
      id: `local-${clientMessageId}`,
      clientMessageId,
      role: 'user',
      content,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      messages: state.messages.some((message) => message.clientMessageId === clientMessageId)
        ? state.messages.map((message) => (
          message.clientMessageId === clientMessageId ? { ...message, status: 'pending' as const } : message
        ))
        : [...state.messages, optimistic],
      sendError: null,
    }));

    try {
      const result = await sendMessage({ conversationId, clientMessageId, message: content, language });
      if (token !== selectionToken || get().activeConversationId !== conversationId) return;

      if (result.status === 'completed') {
        await refreshMessagesFor(conversationId, token);
        void get().loadConversations();
        return;
      }
      if (result.status === 'failed') {
        set((state) => ({
          messages: state.messages.map((message) => (
            message.clientMessageId === clientMessageId ? { ...message, status: 'failed' as const } : message
          )),
        }));
        return;
      }
      // processing: refresh server rows, then poll by client_message_id so a
      // transient refresh failure cannot strand the reply lookup.
      await refreshMessagesFor(conversationId, token);
      pollForReply(conversationId, clientMessageId, token, Date.now() + POLL_TIMEOUT_MS);
    } catch (error) {
      if (token !== selectionToken || get().activeConversationId !== conversationId) return;
      set((state) => ({
        messages: state.messages.map((message) => (
          message.clientMessageId === clientMessageId ? { ...message, status: 'failed' as const } : message
        )),
        sendError: error instanceof CoachError
          ? (error.code === 'RATE_LIMITED' ? getCoachMessages(language).coachRateLimited : error.message)
          : 'The coach could not answer right now.',
      }));
    }
  }

  return {
    conversations: [],
    conversationsLoading: false,
    activeConversationId: null,
    messages: [],
    messagesLoading: false,
    sendError: null,

    loadConversations: async () => {
      set({ conversationsLoading: true });
      try {
        const conversations = await listConversations();
        set({ conversations, conversationsLoading: false });
      } catch {
        set({ conversationsLoading: false });
      }
    },

    startConversation: async () => {
      try {
        const id = await createConversation();
        await get().loadConversations();
        await get().selectConversation(id);
        return id;
      } catch {
        return null;
      }
    },

    selectConversation: async (conversationId) => {
      selectionToken += 1;
      stopPolling();
      const token = selectionToken;
      set({ activeConversationId: conversationId, messages: [], messagesLoading: conversationId !== null, sendError: null });
      if (conversationId) {
        await refreshMessagesFor(conversationId, token);
        resumePollingIfNeeded(conversationId, token);
      }
    },

    removeConversation: async (conversationId) => {
      try {
        await deleteConversation(conversationId);
      } finally {
        const wasActive = get().activeConversationId === conversationId;
        set((state) => ({
          conversations: state.conversations.filter((conversation) => conversation.id !== conversationId),
          ...(wasActive ? { activeConversationId: null, messages: [], messagesLoading: false } : {}),
        }));
      }
    },

    send: async (content, language) => {
      const conversationId = get().activeConversationId;
      if (!conversationId) return;
      const clientMessageId = Crypto.randomUUID();
      await deliver(conversationId, clientMessageId, content, language, selectionToken);
    },

    retry: async (clientMessageId, language) => {
      const message = get().messages.find((item) => item.clientMessageId === clientMessageId);
      const conversationId = get().activeConversationId;
      if (!message || !conversationId) return;
      await deliver(conversationId, clientMessageId, message.content, language, selectionToken);
    },

    refreshMessages: async () => {
      const conversationId = get().activeConversationId;
      if (!conversationId) return;
      const token = selectionToken;
      await refreshMessagesFor(conversationId, token);
      resumePollingIfNeeded(conversationId, token);
    },

    reset: () => {
      selectionToken += 1;
      stopPolling();
      set({
        conversations: [],
        conversationsLoading: false,
        activeConversationId: null,
        messages: [],
        messagesLoading: false,
        sendError: null,
      });
    },
  };
});
