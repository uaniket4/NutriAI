-- Premium enforcement: server-side entitlement checks and per-plan daily
-- limits. Additive plus function replacements only; no prior migration is
-- modified and nothing here is applied to production by this change.
--
-- Design:
--   * public.subscriptions (RevenueCat mirror, written only by the webhook /
--     sync-entitlement functions) is the single source of truth for premium.
--     is_premium() never trusts a client flag.
--   * plan_limits holds the configurable Free/Premium daily caps. Rows are
--     managed by operators via the service role; end users have no access.
--   * claim_food_recognition / claim_food_recognition_v2 resolve the caller's
--     plan inside the database, so the Edge Function cannot be bypassed by a
--     tampered client.
--   * reserve_coach_inference keeps its (p_user_id, p_limit) signature: the
--     caller-supplied p_limit remains a global ceiling while the effective
--     limit is the lower of p_limit and the caller's plan limit, so existing
--     deployments keep working unchanged.

create table public.plan_limits (
  plan text primary key check (plan in ('free', 'premium')),
  daily_scan_limit integer not null check (daily_scan_limit between 1 and 100),
  daily_coach_limit integer not null check (daily_coach_limit between 1 and 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.plan_limits enable row level security;

-- No policies: plan_limits is read only inside security-definer functions.
revoke all on public.plan_limits from public, anon, authenticated;

create trigger plan_limits_set_updated_at
  before update on public.plan_limits
  for each row execute function public.set_updated_at();

insert into public.plan_limits (plan, daily_scan_limit, daily_coach_limit) values
  ('free', 2, 5),
  ('premium', 10, 50);

-- Premium = an unexpired subscriptions row in a granting status. Client
-- flags and RevenueCat CustomerInfo are never consulted here.
create function public.is_premium(p_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    return false;
  end if;
  -- Authenticated callers may only resolve their own entitlement; the
  -- service role (auth.uid() is null) may resolve any user.
  if (select auth.uid()) is not null and (select auth.uid()) <> p_user_id then
    return false;
  end if;
  return exists (
    select 1
    from public.subscriptions as s
    where s.user_id = p_user_id
      and s.expires_at is not null
      and s.expires_at > pg_catalog.now()
      and s.status in ('active', 'cancelled', 'billing_issue')
  );
end;
$$;

revoke all on function public.is_premium(uuid) from public, anon;
grant execute on function public.is_premium(uuid) to authenticated, service_role;

-- The legacy 0..2 check would reject premium usage (up to 10/day). The real
-- per-plan cap is enforced inside the claim functions; this bound only keeps
-- the counter column sane.
alter table public.food_recognition_daily_usage
  drop constraint food_recognition_daily_usage_request_count_check;
alter table public.food_recognition_daily_usage
  add constraint food_recognition_daily_usage_request_count_check
  check (request_count between 0 and 1000);

-- Legacy claim path (pre-v2 fallback). Identical contract; only the daily cap
-- is now resolved per plan instead of a hardcoded 2.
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
  v_request_ids uuid[];
  v_limit integer;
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

  -- Resolve the plan limit BEFORE the usage SELECT: a SELECT INTO here would
  -- overwrite FOUND and corrupt the not-found branch below.
  select l.daily_scan_limit into v_limit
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

  select usage.request_count, usage.request_ids
  into v_count, v_request_ids
  from public.food_recognition_daily_usage as usage
  where usage.user_id = v_user_id
    and usage.usage_date = v_usage_date
  for update;

  if found and p_request_id = any(v_request_ids) then
    return 'duplicate';
  end if;

  if not found then
    if v_limit is null then
      return 'limit';
    end if;
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, array[p_request_id]);
    return 'accepted';
  end if;

  if v_limit is null or v_count >= v_limit then
    return 'limit';
  end if;

  update public.food_recognition_daily_usage
  set request_count = v_count + 1,
      request_ids = pg_catalog.array_append(v_request_ids, p_request_id)
  where user_id = v_user_id
    and usage_date = v_usage_date;

  return 'accepted';
end;
$$;

revoke all on function public.claim_food_recognition(uuid) from public, anon;
grant execute on function public.claim_food_recognition(uuid) to authenticated;

-- v2 claim path: same lifecycle contract, per-plan daily scan cap.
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
  v_request_ids uuid[];
  v_limit integer;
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

  -- Resolve the plan limit up front: a SELECT INTO between the usage
  -- SELECT and the FOUND check would overwrite FOUND and corrupt the
  -- not-found branch below.
  select l.daily_scan_limit into v_limit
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
    if v_limit is null then
      return '{"status":"limit"}'::jsonb;
    end if;
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, array[p_request_id]);
  else
    if v_limit is null or v_count >= v_limit then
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

revoke all on function public.claim_food_recognition_v2(uuid, text) from public, anon, service_role;
grant execute on function public.claim_food_recognition_v2(uuid, text) to authenticated;

-- Coach inference quota: the effective daily limit is the lower of the
-- caller-supplied ceiling (p_limit, e.g. the COACH_DAILY_LIMIT env cap) and
-- the caller's plan limit from plan_limits. A missing plan_limits row fails
-- closed (effective limit 0 -> 'limit').
create or replace function public.reserve_coach_inference(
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
  v_tier_limit integer;
  v_effective_limit integer;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 10000 then
    raise exception 'Invalid usage limit' using errcode = '22023';
  end if;

  select l.daily_coach_limit into v_tier_limit
  from public.plan_limits as l
  where l.plan = case
    when public.is_premium(p_user_id) then 'premium'
    else 'free'
  end;
  v_effective_limit := least(p_limit, coalesce(v_tier_limit, 0));

  insert into public.coach_usage_counters (user_id, usage_date, inference_count)
  values (p_user_id, current_date, 1)
  on conflict (user_id, usage_date) do update
    set inference_count = public.coach_usage_counters.inference_count + 1
    where public.coach_usage_counters.inference_count < v_effective_limit
  returning inference_count into v_count;

  if v_count is null then
    return 'limit';
  end if;
  return 'reserved';
end;
$$;

revoke all on function public.reserve_coach_inference(uuid, integer) from public, anon, authenticated;
grant execute on function public.reserve_coach_inference(uuid, integer) to service_role;
