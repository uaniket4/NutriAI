create table public.food_recognition_daily_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  usage_date date not null,
  request_count smallint not null default 0 check (request_count between 0 and 2),
  request_ids uuid[] not null default '{}'::uuid[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_date)
);

alter table public.food_recognition_daily_usage enable row level security;
revoke all on public.food_recognition_daily_usage from anon, authenticated;

create trigger food_recognition_daily_usage_set_updated_at
  before update on public.food_recognition_daily_usage
  for each row execute function public.set_updated_at();

create function public.claim_food_recognition(p_request_id uuid)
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
    insert into public.food_recognition_daily_usage (
      user_id,
      usage_date,
      request_count,
      request_ids
    )
    values (v_user_id, v_usage_date, 1, array[p_request_id]);
    return 'accepted';
  end if;

  if v_count >= 2 then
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
