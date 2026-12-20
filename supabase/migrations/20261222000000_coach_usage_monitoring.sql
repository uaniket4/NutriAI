-- Sprint 6.1 Phase 3: AI usage monitoring and server-side daily limits.
-- Additive only. Telemetry stores no prompts, message content, or secrets.

create table public.coach_usage_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_date date not null,
  inference_count integer not null default 0 check (inference_count >= 0),
  primary key (user_id, usage_date)
);

create table public.coach_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid references public.coach_conversations (id) on delete set null,
  message_id uuid references public.coach_messages (id) on delete set null,
  model text not null,
  status text not null check (status in (
    'completed',
    'provider_timeout',
    'provider_error',
    'persist_failed',
    'rate_limited',
    'duplicate_processing',
    'replay'
  )),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  error_category text,
  usage_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index coach_usage_events_user_date_idx
  on public.coach_usage_events (user_id, usage_date);
create index coach_usage_events_status_idx
  on public.coach_usage_events (status, usage_date);

alter table public.coach_usage_counters enable row level security;
alter table public.coach_usage_events enable row level security;

-- No policies: authenticated/anon have no access at all. Counters and events
-- are written only inside security-definer RPCs called by the Edge Function.
revoke all on public.coach_usage_counters from public, anon, authenticated;
revoke all on public.coach_usage_events from public, anon, authenticated;

-- Atomically reserves one daily inference slot. Returns 'reserved' or 'limit'.
-- Counts every accepted inference attempt (including ones that later fail):
-- a provider call was genuinely made, so quota is consumed conservatively.
create function public.reserve_coach_inference(
  p_user_id uuid,
  p_limit integer
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'Invalid usage limit' using errcode = '22023';
  end if;

  insert into public.coach_usage_counters (user_id, usage_date, inference_count)
  values (p_user_id, current_date, 1)
  on conflict (user_id, usage_date) do update
    set inference_count = public.coach_usage_counters.inference_count + 1
    where public.coach_usage_counters.inference_count < p_limit
  returning inference_count into v_count;

  if v_count is null then
    return 'limit';
  end if;
  return 'reserved';
end;
$$;

-- Appends one telemetry event. Called by the Edge Function after each outcome;
-- never stores prompts, message content, or credentials.
create function public.record_coach_usage(
  p_user_id uuid,
  p_conversation_id uuid,
  p_message_id uuid,
  p_model text,
  p_status text,
  p_latency_ms integer,
  p_error_category text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user_id is null or p_model is null or p_status is null then
    raise exception 'Missing usage event fields' using errcode = '22023';
  end if;

  insert into public.coach_usage_events
    (user_id, conversation_id, message_id, model, status, latency_ms, error_category)
  values
    (p_user_id, p_conversation_id, p_message_id, left(p_model, 120), p_status,
     p_latency_ms, left(coalesce(p_error_category, ''), 80));
end;
$$;

revoke all on function public.reserve_coach_inference(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_coach_inference(uuid, integer) to service_role;

revoke all on function public.record_coach_usage(uuid, uuid, uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_coach_usage(uuid, uuid, uuid, text, text, integer, text) to service_role;
