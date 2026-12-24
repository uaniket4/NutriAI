-- Sprint 7 Phase 6: AI usage monitoring, reporting and cost visibility.
-- Additive only. No existing quota, claim or inference semantics change.
--
-- Design:
--   * food_recognition_usage_events mirrors coach_usage_events for the second
--     AI feature so both are measurable with one reporting model.
--   * Provider usage columns (prompt/completion tokens, neurons) are nullable:
--     Workers AI only returns usage metadata for some models/response shapes.
--     NULL means "provider did not report it" — never fabricated.
--   * All telemetry writes happen inside security-definer RPCs called by the
--     Edge Functions with the service role. Authenticated/anon have no access.
--   * Reporting and alert functions are service_role only: per-user and
--     platform usage must never be readable by app users.
--   * Retention: raw events are pruned after 400 days inside the record RPCs
--     (bounded, indexed deletes). Counters older than 400 days are pruned too.

create table public.food_recognition_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  request_id uuid,
  model text not null,
  status text not null check (status in (
    'completed',
    'provider_timeout',
    'provider_error',
    'persist_failed',
    'rate_limited',
    'duplicate_processing',
    'replay',
    'quota_unavailable',
    'conflict',
    'reconciliation',
    'invalid_request',
    'unauthorized'
  )),
  latency_ms integer check (latency_ms is null or latency_ms >= 0),
  error_category text,
  provider_prompt_tokens numeric,
  provider_completion_tokens numeric,
  provider_neurons numeric,
  usage_date date not null default current_date,
  created_at timestamptz not null default now()
);

create index food_recognition_usage_events_user_date_idx
  on public.food_recognition_usage_events (user_id, usage_date);
create index food_recognition_usage_events_status_idx
  on public.food_recognition_usage_events (status, usage_date);
create index food_recognition_usage_events_created_idx
  on public.food_recognition_usage_events (created_at);

alter table public.food_recognition_usage_events enable row level security;
revoke all on public.food_recognition_usage_events from public, anon, authenticated;

-- Coach events gain the same nullable provider-usage columns. NULL = the
-- provider did not report usage for that request.
alter table public.coach_usage_events
  add column provider_prompt_tokens numeric,
  add column provider_completion_tokens numeric,
  add column provider_neurons numeric;

create index coach_usage_events_created_idx
  on public.coach_usage_events (created_at);

-- ---------------------------------------------------------------------------
-- Telemetry write RPCs (service_role only, called by Edge Functions).
-- ---------------------------------------------------------------------------

create function public.record_food_recognition_usage(
  p_user_id uuid,
  p_request_id uuid,
  p_model text,
  p_status text,
  p_latency_ms integer,
  p_error_category text,
  p_provider_prompt_tokens numeric default null,
  p_provider_completion_tokens numeric default null,
  p_provider_neurons numeric default null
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

  insert into public.food_recognition_usage_events
    (user_id, request_id, model, status, latency_ms, error_category,
     provider_prompt_tokens, provider_completion_tokens, provider_neurons)
  values
    (p_user_id, p_request_id, left(p_model, 120), p_status,
     p_latency_ms, left(coalesce(p_error_category, ''), 80),
     p_provider_prompt_tokens, p_provider_completion_tokens, p_provider_neurons);

  -- Bounded retention: raw events older than 400 days are pruned on write.
  -- Both deletes are index-driven and touch at most the expired tail.
  delete from public.food_recognition_usage_events
  where created_at < pg_catalog.now() - interval '400 days';
  delete from public.coach_usage_events
  where created_at < pg_catalog.now() - interval '400 days';
  delete from public.coach_usage_counters
  where usage_date < current_date - 400;
end;
$$;

-- Replaces record_coach_usage with provider-usage columns and the same
-- bounded retention prune. Old signature is dropped so PostgREST sees a
-- single unambiguous function; the Edge Function passes all parameters.
drop function public.record_coach_usage(uuid, uuid, uuid, text, text, integer, text);

create function public.record_coach_usage(
  p_user_id uuid,
  p_conversation_id uuid,
  p_message_id uuid,
  p_model text,
  p_status text,
  p_latency_ms integer,
  p_error_category text,
  p_provider_prompt_tokens numeric default null,
  p_provider_completion_tokens numeric default null,
  p_provider_neurons numeric default null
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
    (user_id, conversation_id, message_id, model, status, latency_ms,
     error_category, provider_prompt_tokens, provider_completion_tokens,
     provider_neurons)
  values
    (p_user_id, p_conversation_id, p_message_id, left(p_model, 120), p_status,
     p_latency_ms, left(coalesce(p_error_category, ''), 80),
     p_provider_prompt_tokens, p_provider_completion_tokens, p_provider_neurons);

  delete from public.food_recognition_usage_events
  where created_at < pg_catalog.now() - interval '400 days';
  delete from public.coach_usage_events
  where created_at < pg_catalog.now() - interval '400 days';
  delete from public.coach_usage_counters
  where usage_date < current_date - 400;
end;
$$;

revoke all on function public.record_food_recognition_usage(uuid, uuid, text, text, integer, text, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.record_food_recognition_usage(uuid, uuid, text, text, integer, text, numeric, numeric, numeric) to service_role;

revoke all on function public.record_coach_usage(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric) from public, anon, authenticated;
grant execute on function public.record_coach_usage(uuid, uuid, uuid, text, text, integer, text, numeric, numeric, numeric) to service_role;

-- ---------------------------------------------------------------------------
-- Reporting RPCs (service_role only — operational data is never user-facing).
-- ---------------------------------------------------------------------------

-- Platform-wide usage report for a trailing window in days (1, 7 or 30 are
-- the supported product windows; the function accepts 1..90 for ops use).
-- Percentiles use percentile_cont over non-null latency samples only.
create function public.get_ai_usage_report(p_days integer default 7)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_since timestamptz;
  v_result jsonb;
begin
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'Invalid reporting window' using errcode = '22023';
  end if;
  v_since := pg_catalog.now() - pg_catalog.make_interval(days => p_days);

  with coach_events as (
    select status, latency_ms
    from public.coach_usage_events
    where created_at >= v_since
  ),
  recognition_events as (
    select status, latency_ms
    from public.food_recognition_usage_events
    where created_at >= v_since
  ),
  coach_agg as (
    select
      count(*) as total,
      avg(latency_ms) as avg_latency_ms,
      count(*) filter (where status = 'replay') as replays,
      count(*) filter (where status = 'duplicate_processing') as duplicates,
      count(*) filter (where status = 'provider_timeout') as provider_timeouts,
      count(*) filter (where status = 'quota_unavailable') as quota_failures,
      count(*) filter (where status in ('rate_limited')) as rate_limited,
      count(*) filter (where status = 'completed') as completed,
      count(*) filter (where status in ('provider_error', 'provider_timeout', 'persist_failed')) as failures
    from coach_events
  ),
  recognition_agg as (
    select
      count(*) as total,
      avg(latency_ms) as avg_latency_ms,
      count(*) filter (where status = 'replay') as replays,
      count(*) filter (where status = 'duplicate_processing') as duplicates,
      count(*) filter (where status = 'provider_timeout') as provider_timeouts,
      count(*) filter (where status = 'quota_unavailable') as quota_failures,
      count(*) filter (where status in ('rate_limited')) as rate_limited,
      count(*) filter (where status = 'completed') as completed,
      count(*) filter (where status in ('provider_error', 'provider_timeout', 'persist_failed')) as failures
    from recognition_events
  ),
  coach_lat as (
    select latency_ms from coach_events where latency_ms is not null
  ),
  recognition_lat as (
    select latency_ms from recognition_events where latency_ms is not null
  ),
  coach_status as (
    select status, count(*) as n from coach_events group by status
  ),
  recognition_status as (
    select status, count(*) as n from recognition_events group by status
  )
  select jsonb_build_object(
    'window_days', p_days,
    'window_start_utc', v_since,
    'generated_at', pg_catalog.now(),
    'coach', jsonb_build_object(
      'total', (select total from coach_agg),
      'completed', (select completed from coach_agg),
      'failures', (select failures from coach_agg),
      'replays', (select replays from coach_agg),
      'duplicates', (select duplicates from coach_agg),
      'provider_timeouts', (select provider_timeouts from coach_agg),
      'quota_failures', (select quota_failures from coach_agg),
      'rate_limited', (select rate_limited from coach_agg),
      'avg_latency_ms', (select avg_latency_ms from coach_agg),
      'p50_latency_ms', (select percentile_cont(0.5) within group (order by latency_ms) from coach_lat),
      'p95_latency_ms', (select percentile_cont(0.95) within group (order by latency_ms) from coach_lat),
      'p99_latency_ms', (select percentile_cont(0.99) within group (order by latency_ms) from coach_lat),
      'by_status', coalesce((select jsonb_object_agg(status, n) from coach_status), '{}'::jsonb),
      'measured_provider_usage_rows', (
        select count(*) from public.coach_usage_events
        where created_at >= v_since and provider_neurons is not null
      )
    ),
    'recognition', jsonb_build_object(
      'total', (select total from recognition_agg),
      'completed', (select completed from recognition_agg),
      'failures', (select failures from recognition_agg),
      'replays', (select replays from recognition_agg),
      'duplicates', (select duplicates from recognition_agg),
      'provider_timeouts', (select provider_timeouts from recognition_agg),
      'quota_failures', (select quota_failures from recognition_agg),
      'rate_limited', (select rate_limited from recognition_agg),
      'avg_latency_ms', (select avg_latency_ms from recognition_agg),
      'p50_latency_ms', (select percentile_cont(0.5) within group (order by latency_ms) from recognition_lat),
      'p95_latency_ms', (select percentile_cont(0.95) within group (order by latency_ms) from recognition_lat),
      'p99_latency_ms', (select percentile_cont(0.99) within group (order by latency_ms) from recognition_lat),
      'by_status', coalesce((select jsonb_object_agg(status, n) from recognition_status), '{}'::jsonb),
      'measured_provider_usage_rows', (
        select count(*) from public.food_recognition_usage_events
        where created_at >= v_since and provider_neurons is not null
      )
    )
  ) into v_result;

  return v_result;
end;
$$;

-- Per-user usage for a trailing window. service_role only: this is the
-- cross-user isolation boundary — app users can never call it.
create function public.get_user_ai_usage(p_user_id uuid, p_days integer default 30)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_since timestamptz;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;
  if p_days is null or p_days < 1 or p_days > 90 then
    raise exception 'Invalid reporting window' using errcode = '22023';
  end if;
  v_since := pg_catalog.now() - pg_catalog.make_interval(days => p_days);

  return jsonb_build_object(
    'user_id', p_user_id,
    'window_days', p_days,
    'window_start_utc', v_since,
    'generated_at', pg_catalog.now(),
    'coach', (
      select jsonb_build_object(
        'total', count(*),
        'completed', count(*) filter (where status = 'completed'),
        'failures', count(*) filter (where status in ('provider_error', 'provider_timeout', 'persist_failed')),
        'replays', count(*) filter (where status = 'replay'),
        'duplicates', count(*) filter (where status = 'duplicate_processing'),
        'rate_limited', count(*) filter (where status = 'rate_limited'),
        'quota_failures', count(*) filter (where status = 'quota_unavailable'),
        'avg_latency_ms', avg(latency_ms),
        'provider_neurons_total', sum(provider_neurons),
        'last_event_at', max(created_at)
      )
      from public.coach_usage_events
      where user_id = p_user_id and created_at >= v_since
    ),
    'recognition', (
      select jsonb_build_object(
        'total', count(*),
        'completed', count(*) filter (where status = 'completed'),
        'failures', count(*) filter (where status in ('provider_error', 'provider_timeout', 'persist_failed')),
        'replays', count(*) filter (where status = 'replay'),
        'duplicates', count(*) filter (where status = 'duplicate_processing'),
        'rate_limited', count(*) filter (where status = 'rate_limited'),
        'quota_failures', count(*) filter (where status = 'quota_unavailable'),
        'avg_latency_ms', avg(latency_ms),
        'provider_neurons_total', sum(provider_neurons),
        'last_event_at', max(created_at)
      )
      from public.food_recognition_usage_events
      where user_id = p_user_id and created_at >= v_since
    )
  );
end;
$$;

-- Alert-condition evaluation over the last 24 hours. Returns only breached
-- conditions so an external poller (cron, log drain, dashboard) can act on
-- them. Thresholds are conservative and documented in
-- docs/usage-monitoring-cost-model.md.
create function public.evaluate_usage_alerts()
returns table (
  alert text,
  severity text,
  observed numeric,
  threshold numeric,
  detail text
)
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_since timestamptz := pg_catalog.now() - interval '24 hours';
  v_coach_inferences bigint;
  v_rec_inferences bigint;
  v_coach_failures bigint;
  v_rec_failures bigint;
  v_quota_failures bigint;
  v_timeouts bigint;
  v_p95_latency double precision;
  v_today bigint;
  v_daily_avg numeric;
begin
  -- Inference attempts = events that represent a real provider call outcome.
  -- Replays, duplicates, quota denials and validation failures are excluded:
  -- they must never inflate the denominator of failure rates.
  select
    (select count(*) from public.coach_usage_events
      where created_at >= v_since
        and status in ('completed', 'provider_error', 'provider_timeout', 'persist_failed')),
    (select count(*) from public.food_recognition_usage_events
      where created_at >= v_since
        and status in ('completed', 'provider_error', 'provider_timeout', 'persist_failed')),
    (select count(*) from public.coach_usage_events
      where created_at >= v_since
        and status in ('provider_error', 'provider_timeout', 'persist_failed')),
    (select count(*) from public.food_recognition_usage_events
      where created_at >= v_since
        and status in ('provider_error', 'provider_timeout', 'persist_failed')),
    (select count(*) from (
      select status from public.coach_usage_events where created_at >= v_since
      union all
      select status from public.food_recognition_usage_events where created_at >= v_since
    ) events where status = 'quota_unavailable'),
    (select count(*) from (
      select status from public.coach_usage_events where created_at >= v_since
      union all
      select status from public.food_recognition_usage_events where created_at >= v_since
    ) events where status = 'provider_timeout')
  into v_coach_inferences, v_rec_inferences, v_coach_failures, v_rec_failures,
       v_quota_failures, v_timeouts;

  select percentile_cont(0.95) within group (order by latency_ms)
  into v_p95_latency
  from (
    select latency_ms from public.coach_usage_events
    where created_at >= v_since and latency_ms is not null
    union all
    select latency_ms from public.food_recognition_usage_events
    where created_at >= v_since and latency_ms is not null
  ) latencies;

  select count(*) into v_today
  from (
    select 1 from public.coach_usage_events
    where created_at >= pg_catalog.date_trunc('day', pg_catalog.now())
    union all
    select 1 from public.food_recognition_usage_events
    where created_at >= pg_catalog.date_trunc('day', pg_catalog.now())
  ) today_events;

  -- Trailing 7-day daily average INCLUDING zero-activity days: averaging only
  -- days that have events would hide a spike from a quiet baseline.
  select coalesce(avg(daily), 0) into v_daily_avg
  from (
    select coalesce(c.daily, 0) as daily
    from pg_catalog.generate_series(
      pg_catalog.date_trunc('day', pg_catalog.now()) - interval '7 days',
      pg_catalog.date_trunc('day', pg_catalog.now()) - interval '1 day',
      interval '1 day'
    ) as days(day)
    left join (
      select pg_catalog.date_trunc('day', created_at) as day, count(*) as daily
      from (
        select created_at from public.coach_usage_events
        where created_at >= pg_catalog.now() - interval '8 days'
          and created_at < pg_catalog.date_trunc('day', pg_catalog.now())
        union all
        select created_at from public.food_recognition_usage_events
        where created_at >= pg_catalog.now() - interval '8 days'
          and created_at < pg_catalog.date_trunc('day', pg_catalog.now())
      ) events
      group by 1
    ) c on c.day = days.day
  ) daily_counts;

  if v_quota_failures > 5 then
    alert := 'quota_infrastructure_failures'; severity := 'warning';
    observed := v_quota_failures; threshold := 5;
    detail := 'Quota reservation RPC failures in the last 24h — fail-closed quota may be denying legitimate users.';
    return next;
  end if;

  if (v_coach_inferences + v_rec_inferences) >= 20
     and (v_coach_failures + v_rec_failures)::numeric
         / greatest(v_coach_inferences + v_rec_inferences, 1) > 0.20 then
    alert := 'provider_error_rate'; severity := 'critical';
    observed := (v_coach_failures + v_rec_failures)::numeric
      / greatest(v_coach_inferences + v_rec_inferences, 1);
    threshold := 0.20;
    detail := 'Provider error+timeout rate exceeded 20% of inference attempts in 24h.';
    return next;
  end if;

  if v_rec_inferences >= 10
     and v_rec_failures::numeric / v_rec_inferences > 0.30 then
    alert := 'recognition_failure_spike'; severity := 'warning';
    observed := v_rec_failures::numeric / v_rec_inferences;
    threshold := 0.30;
    detail := 'Food recognition failure rate exceeded 30% of attempts in 24h.';
    return next;
  end if;

  if v_timeouts > 10 then
    alert := 'provider_timeout_spike'; severity := 'warning';
    observed := v_timeouts; threshold := 10;
    detail := 'More than 10 provider timeouts in the last 24h.';
    return next;
  end if;

  if v_p95_latency is not null and v_p95_latency > 30000
     and (select count(*) from (
       select latency_ms from public.coach_usage_events
       where created_at >= v_since and latency_ms is not null
       union all
       select latency_ms from public.food_recognition_usage_events
       where created_at >= v_since and latency_ms is not null
     ) lats) >= 30 then
    alert := 'excessive_latency'; severity := 'warning';
    observed := v_p95_latency; threshold := 30000;
    detail := 'p95 inference latency exceeded 30s across at least 30 samples in 24h.';
    return next;
  end if;

  -- A zero baseline is itself a spike condition: >50 events today with no
  -- recent history is anomalous and must not be silenced by avg = 0.
  if v_today > 50 and (v_daily_avg = 0 or v_today::numeric > v_daily_avg * 3) then
    alert := 'usage_spike'; severity := 'warning';
    observed := v_today; threshold := v_daily_avg * 3;
    detail := 'Today''s AI request volume is more than 3x the trailing 7-day daily average.';
    return next;
  end if;

  return;
end;
$$;

revoke all on function public.get_ai_usage_report(integer) from public, anon, authenticated;
grant execute on function public.get_ai_usage_report(integer) to service_role;

revoke all on function public.get_user_ai_usage(uuid, integer) from public, anon, authenticated;
grant execute on function public.get_user_ai_usage(uuid, integer) to service_role;

revoke all on function public.evaluate_usage_alerts() from public, anon, authenticated;
grant execute on function public.evaluate_usage_alerts() to service_role;
