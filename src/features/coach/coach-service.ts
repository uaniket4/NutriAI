import { requireSupabase } from '@/lib/supabase';
import { RequestTimeoutError, withRequestTimeout } from '@/lib/request-timeout';
import type { FoodLanguage } from '@/lib/database.types';

export type CoachErrorCode =
  | 'UNAUTHORIZED'
  | 'INVALID_REQUEST'
  | 'NOT_FOUND'
  | 'PROCESSING'
  | 'PROVIDER_UNAVAILABLE'
  | 'PERSISTENCE_FAILED'
  | 'RATE_LIMITED'
  | 'UNKNOWN';

export class CoachError extends Error {
  constructor(
    message: string,
    readonly code: CoachErrorCode,
  ) {
    super(message);
    this.name = 'CoachError';
  }
}

export type CoachConversationSummary = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  last_message_at: string | null;
};

export type CoachMessageRecord = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  client_message_id: string | null;
  response_to_message_id: string | null;
  created_at: string;
};

export type CoachSendResult =
  | { status: 'completed'; reply: string; messageId: string }
  | { status: 'processing'; messageId: string }
  | { status: 'failed'; messageId: string };

type InvokeError = {
  context?: unknown;
};

// 'send' and legacy 'chat' run a full provider inference server-side (up to
// ~60s) before responding, so they get a longer bound. All other actions are
// quick RPCs. Every call is idempotent via client_message_id / conversation
// semantics, so a client-side timeout is safe to retry.
const DEFAULT_TIMEOUT_MS = 20_000;
const INFERENCE_TIMEOUT_MS = 90_000;

async function invokeCoach<T>(body: Record<string, unknown>, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  let result: { data: unknown; error: unknown };
  try {
    result = await withRequestTimeout(
      requireSupabase().functions.invoke<unknown>('nutrition-coach', { body }),
      timeoutMs,
      'The coach request timed out. Check your connection and try again.',
    );
  } catch (error) {
    if (error instanceof RequestTimeoutError) {
      throw new CoachError(error.message, 'PROVIDER_UNAVAILABLE');
    }
    throw error;
  }
  const { data, error } = result;
  if (error) {
    throw await toCoachError(error as InvokeError);
  }
  return data as T;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

async function toCoachError(error: InvokeError): Promise<CoachError> {
  const context = error.context as { status?: unknown; clone?: unknown } | null;
  const isResponseLike = typeof context === 'object' && context !== null
    && typeof context.status === 'number'
    && typeof context.clone === 'function';
  if (isResponseLike) {
    const response = context as Response;
    const body: unknown = await response.clone().json().catch(() => null);
    if (isRecord(body) && isRecord(body.error) && typeof body.error.code === 'string') {
      return new CoachError(
        typeof body.error.message === 'string' ? body.error.message : 'The coach could not answer right now.',
        parseCoachErrorCode(body.error.code),
      );
    }
    if (response.status === 401) {
      return new CoachError('Sign in before using the coach.', 'UNAUTHORIZED');
    }
    if (response.status === 429) {
      return new CoachError('Daily coach limit reached. Try again tomorrow.', 'RATE_LIMITED');
    }
    if (response.status === 404) {
      return new CoachError('Conversation not found.', 'NOT_FOUND');
    }
  }
  return new CoachError('Could not reach the coach. Check your connection and try again.', 'PROVIDER_UNAVAILABLE');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCoachErrorCode(value: string): CoachErrorCode {
  if (
    value === 'UNAUTHORIZED'
    || value === 'INVALID_REQUEST'
    || value === 'NOT_FOUND'
    || value === 'PROCESSING'
    || value === 'PROVIDER_UNAVAILABLE'
    || value === 'PERSISTENCE_FAILED'
    || value === 'RATE_LIMITED'
  ) {
    return value;
  }
  return 'UNKNOWN';
}

export async function listConversations(): Promise<CoachConversationSummary[]> {
  const data = await invokeCoach<{ conversations?: unknown }>({ action: 'list' });
  return asArray<CoachConversationSummary>(data.conversations);
}

export async function createConversation(title?: string): Promise<string> {
  const data = await invokeCoach<{ conversation_id?: unknown }>({
    action: 'create',
    ...(title ? { title } : {}),
  });
  if (typeof data.conversation_id !== 'string') {
    throw new CoachError('The coach did not create the conversation.', 'UNKNOWN');
  }
  return data.conversation_id;
}

export async function getMessages(conversationId: string): Promise<CoachMessageRecord[]> {
  const data = await invokeCoach<{ messages?: unknown }>({
    action: 'messages',
    conversation_id: conversationId,
  });
  return asArray<CoachMessageRecord>(data.messages);
}

export async function deleteConversation(conversationId: string): Promise<boolean> {
  const data = await invokeCoach<{ deleted?: unknown }>({
    action: 'delete',
    conversation_id: conversationId,
  });
  return data.deleted === true;
}

export async function sendMessage(input: {
  conversationId: string;
  clientMessageId: string;
  message: string;
  language: FoodLanguage;
}): Promise<CoachSendResult> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new CoachError('Ask the coach a question first.', 'INVALID_REQUEST');
  }
  const data = await invokeCoach<{
    status?: unknown;
    reply?: unknown;
    message_id?: unknown;
  }>({
    action: 'send',
    conversation_id: input.conversationId,
    client_message_id: input.clientMessageId,
    message: trimmed,
    language: input.language,
  }, INFERENCE_TIMEOUT_MS);

  const messageId = typeof data.message_id === 'string' ? data.message_id : '';
  if (data.status === 'completed' && typeof data.reply === 'string' && data.reply.trim()) {
    return { status: 'completed', reply: data.reply, messageId };
  }
  if (data.status === 'processing') {
    return { status: 'processing', messageId };
  }
  if (data.status === 'failed') {
    return { status: 'failed', messageId };
  }
  throw new CoachError('The coach returned an unexpected response.', 'UNKNOWN');
}

// Stateless single-shot chat kept for backward compatibility.
export async function askCoach(input: {
  message: string;
  language: FoodLanguage;
}): Promise<string> {
  const data = await invokeCoach<{ reply?: unknown }>({
    message: input.message.trim(),
    language: input.language,
  }, INFERENCE_TIMEOUT_MS);
  if (typeof data.reply !== 'string' || data.reply.trim().length === 0) {
    throw new CoachError('The coach returned no answer.', 'UNKNOWN');
  }
  return data.reply;
}
