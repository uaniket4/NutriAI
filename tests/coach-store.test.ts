import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useCoachStore } from '@/features/coach/coach-store';
import { resetUserDataStores } from '@/state/user-data-reset';
import { useMealDiaryStore } from '@/features/meals/meal-diary-store';

const {
  listConversationsMock,
  createConversationMock,
  getMessagesMock,
  deleteConversationMock,
  sendMessageMock,
  randomUUIDMock,
} = vi.hoisted(() => ({
  listConversationsMock: vi.fn(),
  createConversationMock: vi.fn(),
  getMessagesMock: vi.fn(),
  deleteConversationMock: vi.fn(),
  sendMessageMock: vi.fn(),
  randomUUIDMock: vi.fn(),
}));

vi.mock('@/features/coach/coach-service', () => ({
  CoachError: class CoachError extends Error {
    constructor(message: string, readonly code: string) {
      super(message);
      this.name = 'CoachError';
    }
  },
  listConversations: listConversationsMock,
  createConversation: createConversationMock,
  getMessages: getMessagesMock,
  deleteConversation: deleteConversationMock,
  sendMessage: sendMessageMock,
}));

vi.mock('@/features/meals/meal-service', () => ({
  getDailyMeals: vi.fn(),
}));

vi.mock('expo-crypto', () => ({
  randomUUID: randomUUIDMock,
}));

const CONVERSATION_ID = '00000000-0000-4000-8000-000000000010';
const CLIENT_MESSAGE_ID = '00000000-0000-4000-8000-000000000011';

function serverUserMessage(overrides: Record<string, unknown> = {}) {
  return {
    id: 'server-msg-1',
    role: 'user',
    content: 'hello coach',
    status: 'processing',
    client_message_id: CLIENT_MESSAGE_ID,
    response_to_message_id: null,
    created_at: '2026-12-20T00:00:00.000Z',
    ...overrides,
  };
}

function assistantReply() {
  return {
    id: 'server-msg-2',
    role: 'assistant',
    content: 'Here is your answer.',
    status: 'completed',
    client_message_id: null,
    response_to_message_id: 'server-msg-1',
    created_at: '2026-12-20T00:00:01.000Z',
  };
}

describe('coach store reliability', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    listConversationsMock.mockReset().mockResolvedValue([]);
    createConversationMock.mockReset();
    getMessagesMock.mockReset().mockResolvedValue([]);
    deleteConversationMock.mockReset();
    sendMessageMock.mockReset();
    randomUUIDMock.mockReset().mockReturnValue(CLIENT_MESSAGE_ID);
    useCoachStore.getState().reset();
    useMealDiaryStore.getState().clear();
  });

  afterEach(() => {
    useCoachStore.getState().reset();
    vi.useRealTimers();
  });

  it('blocks a second send while a user message is still in flight', async () => {
    let resolveSend: (value: unknown) => void = () => undefined;
    sendMessageMock.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve; }));
    useCoachStore.setState({ activeConversationId: CONVERSATION_ID, messages: [] });

    const first = useCoachStore.getState().send('first', 'en');
    const second = useCoachStore.getState().send('second', 'en');

    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(sendMessageMock.mock.calls[0][0].clientMessageId).toBe(CLIENT_MESSAGE_ID);

    resolveSend({ status: 'failed', messageId: 'server-msg-1' });
    await first;
    await second;
    expect(sendMessageMock).toHaveBeenCalledTimes(1);
  });

  it('resolves a processing reply by client_message_id even when the refresh fails', async () => {
    // First getMessages (inside deliver after 'processing') fails, so the
    // optimistic local-* id is never replaced by a server row.
    getMessagesMock
      .mockRejectedValueOnce(new Error('network blip'))
      .mockResolvedValueOnce([serverUserMessage()])
      .mockResolvedValue([serverUserMessage({ status: 'completed' }), assistantReply()]);
    sendMessageMock.mockResolvedValue({ status: 'processing', messageId: 'server-msg-1' });

    useCoachStore.setState({ activeConversationId: CONVERSATION_ID, messages: [] });
    await useCoachStore.getState().send('hello coach', 'en');

    // Poll tick 1: still processing -> schedules next tick.
    await vi.advanceTimersByTimeAsync(3_000);
    // Poll tick 2: completed reply present -> polling stops.
    await vi.advanceTimersByTimeAsync(3_000);

    const messages = useCoachStore.getState().messages;
    expect(messages.some((message) => message.role === 'assistant' && message.content === 'Here is your answer.')).toBe(true);
    expect(messages.find((message) => message.role === 'user')?.status).toBe('completed');
  });

  it('returns the stored reply on a completed replay without new inference', async () => {
    sendMessageMock.mockResolvedValue({ status: 'completed', reply: 'stored reply', messageId: 'server-msg-1' });
    getMessagesMock.mockResolvedValue([serverUserMessage({ status: 'completed' }), assistantReply()]);

    useCoachStore.setState({ activeConversationId: CONVERSATION_ID, messages: [] });
    await useCoachStore.getState().send('hello coach', 'en');

    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(sendMessageMock.mock.calls[0][0].clientMessageId).toBe(CLIENT_MESSAGE_ID);
    expect(useCoachStore.getState().messages.some((message) => message.role === 'assistant')).toBe(true);
  });

  it('marks the message failed on a retryable send error', async () => {
    const { CoachError } = await import('@/features/coach/coach-service');
    sendMessageMock.mockRejectedValue(new CoachError('quota down', 'PROVIDER_UNAVAILABLE'));

    useCoachStore.setState({ activeConversationId: CONVERSATION_ID, messages: [] });
    await useCoachStore.getState().send('hello coach', 'en');

    const userMessage = useCoachStore.getState().messages.find((message) => message.role === 'user');
    expect(userMessage?.status).toBe('failed');
    expect(userMessage?.clientMessageId).toBe(CLIENT_MESSAGE_ID);
  });

  it('reset clears conversations, messages and in-flight polling', async () => {
    getMessagesMock.mockResolvedValue([serverUserMessage()]);
    useCoachStore.setState({
      activeConversationId: CONVERSATION_ID,
      conversations: [{
        id: CONVERSATION_ID,
        title: 'Chat',
        created_at: '2026-12-20T00:00:00.000Z',
        updated_at: '2026-12-20T00:00:00.000Z',
        message_count: 1,
        last_message_at: null,
      }],
      messages: [serverUserMessage()].map((row) => ({
        id: row.id,
        clientMessageId: row.client_message_id,
        role: row.role as 'user',
        content: row.content,
        status: row.status as 'processing',
        createdAt: row.created_at,
      })),
      messagesLoading: false,
    });

    useMealDiaryStore.setState({ meals: [{ id: 'private-meal' } as never] });

    resetUserDataStores();

    expect(useCoachStore.getState()).toMatchObject({
      conversations: [],
      activeConversationId: null,
      messages: [],
      messagesLoading: false,
      sendError: null,
    });
    expect(useMealDiaryStore.getState().meals).toEqual([]);
  });
});
