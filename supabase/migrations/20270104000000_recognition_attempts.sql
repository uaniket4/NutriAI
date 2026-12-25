-- Food-recognition attempt cap: every accepted claim represents a model
-- call, including failed ones, and is NEVER refunded. Scans (request_count)
-- are still refunded for provider errors, catalogue failures and
-- no-food-found outcomes via release_food_recognition — that function is
-- deliberately left untouched so it cannot refund attempts.
--
--   * plan_limits.daily_attempt_limit = 3x the plan's scan limit
--     (free 6, premium 30), independently tunable.
--   * food_recognition_daily_usage.attempt_count increments on every
--     accepted claim in both claim functions and is never decremented —
--     not by release, not by stale-claim reclaim.
--   * claim_food_recognition_v2 returns {"status":"attempt_limit"} when the
--     attempt cap is hit while scans remain; {"status":"limit"} still means
--     the scan quota itself is exhausted.
--   * claim_food_recognition (legacy fallback) returns 'attempt_limit'.

alter table public.plan_limits
  add column daily_attempt_limit integer;

update public.plan_limits
set daily_attempt_limit = daily_scan_limit * 3;

alter table public.plan_limits
  alter column daily_attempt_limit set not null,
  add constraint plan_limits_daily_attempt_limit_check
    check (daily_attempt_limit between 1 and 300);

alter table public.food_recognition_daily_usage
  add column attempt_count smallint not null default 0;

alter table public.food_recognition_daily_usage
  add constraint food_recognition_daily_usage_attempt_count_check
    check (attempt_count between 0 and 1000);

-- Legacy claim path: identical contract plus the attempt cap.
create or replace function public.claim_food_recognition(p_request_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_usage_date date;
  v_count smallint;
  v_attempts smallint;
  v_request_ids uuid[];
  v_scan_limit integer;
  v_attempt_limit integer;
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

  -- Resolve plan limits BEFORE the usage SELECT: a SELECT INTO here would
  -- overwrite FOUND and corrupt the not-found branch below.
  select l.daily_scan_limit, l.daily_attempt_limit
  into v_scan_limit, v_attempt_limit
  from public.plan_limits as l
  where l.plan = case
    when public.is_premium(v_user_id) then 'premium'
    else 'free'
  end;

  v_usage_date := (pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || v_usage_date::text, 0)
  );

  delete from public.food_recognition_daily_usage
  where usage_date < v_usage_date - 30;

  select usage.request_count, usage.attempt_count, usage.request_ids
  into v_count, v_attempts, v_request_ids
  from public.food_recognition_daily_usage as usage
  where usage.user_id = v_user_id
    and usage.usage_date = v_usage_date
  for update;

  if found and p_request_id = any(v_request_ids) then
    return 'duplicate';
  end if;

  if not found then
    if v_scan_limit is null or v_attempt_limit is null or v_attempt_limit < 1 then
      return 'limit';
    end if;
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      attempt_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, 1, array[p_request_id]);
    return 'accepted';
  end if;

  if v_scan_limit is null or v_count >= v_scan_limit then
    return 'limit';
  end if;
  if v_attempt_limit is null or v_attempts >= v_attempt_limit then
    return 'attempt_limit';
  end if;

  update public.food_recognition_daily_usage
  set request_count = v_count + 1,
      attempt_count = v_attempts + 1,
      request_ids = pg_catalog.array_append(v_request_ids, p_request_id)
  where user_id = v_user_id
    and usage_date = v_usage_date;

  return 'accepted';
end;
$$;

revoke all on function public.claim_food_recognition(uuid) from public, anon;
grant execute on function public.claim_food_recognition(uuid) to authenticated;

-- v2 claim path: same lifecycle contract, scan cap + attempt cap.
create or replace function public.claim_food_recognition_v2(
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
  v_attempts smallint;
  v_request_ids uuid[];
  v_scan_limit integer;
  v_attempt_limit integer;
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

  -- Resolve plan limits up front: a SELECT INTO between the usage SELECT
  -- and the FOUND check would overwrite FOUND and corrupt the not-found
  -- branch below.
  select l.daily_scan_limit, l.daily_attempt_limit
  into v_scan_limit, v_attempt_limit
  from public.plan_limits as l
  where l.plan = case
    when public.is_premium(v_user_id) then 'premium'
    else 'free'
  end;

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
    -- Release its SCAN quota against the ORIGINAL usage_date (C3), then
    -- fall through to re-claim below. attempt_count is deliberately NOT
    -- refunded: the previous claim may already have reached the model.
    delete from public.food_recognition_requests where request_id = p_request_id;
    update public.food_recognition_daily_usage
    set request_count = greatest(request_count - 1, 0),
        request_ids = pg_catalog.array_remove(request_ids, p_request_id)
    where user_id = v_user_id
      and usage_date = v_existing.usage_date;
  end if;

  select usage.request_count, usage.attempt_count, usage.request_ids
  into v_count, v_attempts, v_request_ids
  from public.food_recognition_daily_usage as usage
  where usage.user_id = v_user_id
    and usage.usage_date = v_usage_date
  for update;

  if not found then
    if v_scan_limit is null or v_attempt_limit is null or v_attempt_limit < 1 then
      return '{"status":"limit"}'::jsonb;
    end if;
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      attempt_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, 1, array[p_request_id]);
  else
    if v_scan_limit is null or v_count >= v_scan_limit then
      return '{"status":"limit"}'::jsonb;
    end if;
    if v_attempt_limit is null or v_attempts >= v_attempt_limit then
      return '{"status":"attempt_limit"}'::jsonb;
    end if;
    update public.food_recognition_daily_usage
    set request_count = v_count + 1,
        attempt_count = v_attempts + 1,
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

revoke all on function public.claim_food_recognition_v2(uuid, text) from public, anon, service_role;
grant execute on function public.claim_food_recognition_v2(uuid, text) to authenticated;

-- release_food_recognition gains a legacy-claim fallback: the legacy
-- claim_food_recognition path records request_ids but creates no
-- food_recognition_requests row, so the original function returned 'noop'
-- and the scan was never refunded. The fallback refunds request_count only;
-- attempt_count is never decremented on any path.
create or replace function public.release_food_recognition(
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

  if found then
    update public.food_recognition_daily_usage
    set request_count = greatest(request_count - 1, 0),
        request_ids = pg_catalog.array_remove(request_ids, p_request_id)
    where user_id = p_user_id
      and usage_date = v_usage_date;
    return 'released';
  end if;

  -- Legacy fallback: no request row exists at all (the legacy claim path
  -- records request_ids but creates no food_recognition_requests row).
  -- Guarded on row absence so a completed v2 request — which also keeps its
  -- id in request_ids — can never be refunded here. Idempotent: a second
  -- call finds the id already removed.
  if not exists (
    select 1 from public.food_recognition_requests
    where request_id = p_request_id
  ) then
    update public.food_recognition_daily_usage
    set request_count = greatest(request_count - 1, 0),
        request_ids = pg_catalog.array_remove(request_ids, p_request_id)
    where user_id = p_user_id
      and usage_date = (pg_catalog.timezone('UTC', pg_catalog.now()))::date
      and p_request_id = any(request_ids);
  end if;

  return 'released';
end;
$$;

revoke all on function public.release_food_recognition(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_food_recognition(uuid, uuid) to service_role;
