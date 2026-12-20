-- Food recognition request lifecycle v2 (additive, review only — do not apply
-- without approval).
--
-- This migration intentionally does NOT modify or drop the legacy
-- claim_food_recognition(uuid) function. The previously deployed Edge Function
-- keeps working unchanged; the new Edge Function uses the v2 contract below.
--
-- Design:
--   * food_recognition_requests tracks per-request lifecycle state.
--   * claim_food_recognition_v2 binds each request ID to a server-computed
--     payload fingerprint (image + language + model + prompt version) so a
--     reused request ID with different input is always a conflict.
--   * complete/release/mark functions are service_role only: authenticated
--     users cannot refund or complete requests directly through PostgREST.
--   * needs_reconciliation records provider-success/persistence-uncertain
--     outcomes. They are never auto-refunded and never auto-deleted.
--   * Retention: completed results are pruned after 7 days (idempotency
--     window); in_progress and needs_reconciliation rows are never pruned here.

create table public.food_recognition_requests (
  request_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_date date not null,
  status text not null check (status in ('in_progress', 'completed', 'needs_reconciliation')),
  payload_fingerprint text not null,
  result jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index food_recognition_requests_user_date_idx
  on public.food_recognition_requests (user_id, usage_date);

create index food_recognition_requests_completed_idx
  on public.food_recognition_requests (completed_at)
  where status = 'completed';

alter table public.food_recognition_requests enable row level security;
revoke all on public.food_recognition_requests from anon, authenticated;

-- Retention policy (C6):
--   Completed results are kept for 7 days so duplicate submissions within a
--   reasonable retry/support window replay the original validated result.
--   The trade-off: longer retention widens the replay window but grows the
--   table; results contain only item JSON (no images), ~a few KB per row, so
--   7 days is comfortably bounded. In-progress and needs_reconciliation rows
--   are excluded from this prune by the status predicate and are handled by
--   the stale-claim path and manual reconciliation respectively.
--   The delete is a single conditional statement keyed on status + completed_at,
--   so it cannot race with completion (a row completing later has completed_at
--   = now(), outside the cutoff) and never touches quota counters, so it cannot
--   refund anything.

-- Returns jsonb:
--   {"status":"accepted"}
--   {"status":"completed","result":{...}}
--   {"status":"duplicate"}
--   {"status":"conflict"}
--   {"status":"reconciliation"}
--   {"status":"limit"}
create function public.claim_food_recognition_v2(
  p_request_id uuid,
  p_payload_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_usage_date date;
  v_count smallint;
  v_request_ids uuid[];
  v_existing public.food_recognition_requests%rowtype;
  v_stale_after constant interval := interval '15 minutes';
  v_retention constant interval := interval '7 days';
begin
  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'A request ID is required'
      using errcode = '22023';
  end if;
  if p_payload_fingerprint is null or pg_catalog.length(p_payload_fingerprint) <> 64 then
    raise exception 'A valid payload fingerprint is required'
      using errcode = '22023';
  end if;

  v_usage_date := (pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || v_usage_date::text, 0)
  );

  delete from public.food_recognition_daily_usage
  where usage_date < v_usage_date - 30;

  -- Bounded retention: only completed results past the idempotency window.
  delete from public.food_recognition_requests
  where status = 'completed'
    and completed_at < pg_catalog.now() - v_retention;

  select * into v_existing
  from public.food_recognition_requests
  where request_id = p_request_id
  for update;

  if found then
    -- Never reveal whether a foreign request ID exists.
    if v_existing.user_id <> v_user_id then
      return '{"status":"duplicate"}'::jsonb;
    end if;
    -- Payload binding is checked before any status handling: a reused request
    -- ID with different input is always a conflict, never a replay, duplicate
    -- or reclaim.
    if v_existing.payload_fingerprint <> p_payload_fingerprint then
      return '{"status":"conflict"}'::jsonb;
    end if;
    if v_existing.status = 'completed' then
      return pg_catalog.jsonb_build_object('status', 'completed', 'result', v_existing.result);
    end if;
    if v_existing.status = 'needs_reconciliation' then
      -- Provider inference may have succeeded but the result was never
      -- persisted. Neither replay nor automatic retry is safe.
      return '{"status":"reconciliation"}'::jsonb;
    end if;
    if v_existing.created_at > pg_catalog.now() - v_stale_after then
      return '{"status":"duplicate"}'::jsonb;
    end if;
    -- Stale in-progress row: the previous attempt died before finishing.
    -- Release its quota against the ORIGINAL usage_date (C3), then fall
    -- through to re-claim below.
    delete from public.food_recognition_requests where request_id = p_request_id;
    update public.food_recognition_daily_usage
    set request_count = greatest(request_count - 1, 0),
        request_ids = pg_catalog.array_remove(request_ids, p_request_id)
    where user_id = v_user_id
      and usage_date = v_existing.usage_date;
  end if;

  select usage.request_count, usage.request_ids
  into v_count, v_request_ids
  from public.food_recognition_daily_usage as usage
  where usage.user_id = v_user_id
    and usage.usage_date = v_usage_date
  for update;

  if not found then
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, array[p_request_id]);
  else
    if v_count >= 2 then
      return '{"status":"limit"}'::jsonb;
    end if;
    update public.food_recognition_daily_usage
    set request_count = v_count + 1,
        request_ids = case
          when p_request_id = any(v_request_ids) then v_request_ids
          else pg_catalog.array_append(v_request_ids, p_request_id)
        end
    where user_id = v_user_id
      and usage_date = v_usage_date;
  end if;

  insert into public.food_recognition_requests (
    request_id,
    user_id,
    usage_date,
    status,
    payload_fingerprint
  )
  values (p_request_id, v_user_id, v_usage_date, 'in_progress', p_payload_fingerprint);

  return '{"status":"accepted"}'::jsonb;
end;
$$;

-- Marks an in-progress request completed and stores the replayable result.
-- Service-role only: the Edge Function passes the user ID it verified from the
-- JWT. Returns 'completed' when the transition happened, 'skipped' otherwise
-- (missing row, wrong owner, or already past in_progress).
create function public.complete_food_recognition(
  p_request_id uuid,
  p_user_id uuid,
  p_result jsonb
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_request_id is null or p_user_id is null then
    raise exception 'Request ID and user ID are required'
      using errcode = '22023';
  end if;
  if p_result is null or pg_catalog.jsonb_typeof(p_result) <> 'object' then
    return 'invalid';
  end if;

  update public.food_recognition_requests
  set status = 'completed',
      result = p_result,
      completed_at = pg_catalog.now()
  where request_id = p_request_id
    and user_id = p_user_id
    and status = 'in_progress';

  if found then
    return 'completed';
  end if;
  return 'skipped';
end;
$$;

-- Releases an in-progress claim so the same request ID can be retried.
-- Service-role only. Refunds quota against the request's ORIGINAL usage_date
-- (C3), so a request claimed before UTC midnight is refunded to the correct
-- day's counter. Returns 'released' or 'noop'.
create function public.release_food_recognition(
  p_request_id uuid,
  p_user_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usage_date date;
begin
  if p_request_id is null or p_user_id is null then
    raise exception 'Request ID and user ID are required'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_user_id::text || ':' || pg_catalog.timezone('UTC', pg_catalog.now())::date::text, 0)
  );

  delete from public.food_recognition_requests
  where request_id = p_request_id
    and user_id = p_user_id
    and status = 'in_progress'
  returning usage_date into v_usage_date;

  if not found then
    return 'noop';
  end if;

  update public.food_recognition_daily_usage
  set request_count = greatest(request_count - 1, 0),
      request_ids = pg_catalog.array_remove(request_ids, p_request_id)
  where user_id = p_user_id
    and usage_date = v_usage_date;

  return 'released';
end;
$$;

-- Marks an in-progress request as needing manual reconciliation. Used when
-- provider inference succeeded (or may have) but the result could not be
-- persisted. The quota claim is deliberately retained: the provider was
-- (probably) invoked, and refunding could be exploited. Such rows are never
-- auto-refunded, never replayed and never pruned; they require operator review.
create function public.mark_food_recognition_needs_reconciliation(
  p_request_id uuid,
  p_user_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_request_id is null or p_user_id is null then
    raise exception 'Request ID and user ID are required'
      using errcode = '22023';
  end if;

  update public.food_recognition_requests
  set status = 'needs_reconciliation'
  where request_id = p_request_id
    and user_id = p_user_id
    and status = 'in_progress';

  if found then
    return 'marked';
  end if;
  return 'skipped';
end;
$$;

revoke all on function public.claim_food_recognition_v2(uuid, text) from public, anon, service_role;
grant execute on function public.claim_food_recognition_v2(uuid, text) to authenticated;

revoke all on function public.complete_food_recognition(uuid, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.release_food_recognition(uuid, uuid) from public, anon, authenticated;
revoke all on function public.mark_food_recognition_needs_reconciliation(uuid, uuid) from public, anon, authenticated;
grant execute on function public.complete_food_recognition(uuid, uuid, jsonb) to service_role;
grant execute on function public.release_food_recognition(uuid, uuid) to service_role;
grant execute on function public.mark_food_recognition_needs_reconciliation(uuid, uuid) to service_role;
