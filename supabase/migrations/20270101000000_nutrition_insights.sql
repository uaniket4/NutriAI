-- Premium nutrition insights: protein/fibre trends, streak and weekly-review
-- aggregates computed from real meal_logs / meal_log_items rows. Access is
-- enforced here, not in the client: non-premium callers get 'premium_required'.
--
-- log_date is the client-supplied *local* diary date, so "today" uses the
-- server's UTC date. Near midnight in UTC+ timezones the newest day may lag
-- by one — acceptable for trends, and consistent with get_daily_meals.

create function public.get_nutrition_insights()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_today date;
  v_start date;
  v_anchor date;
  v_cursor date;
  v_streak integer := 0;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Authentication is required'
      using errcode = '42501';
  end if;

  if not public.is_premium(v_user_id) then
    raise exception 'premium_required'
      using errcode = '42501';
  end if;

  v_today := (pg_catalog.timezone('UTC', pg_catalog.now()))::date;
  v_start := v_today - 20;

  -- Consecutive-day logging streak ending today (or yesterday if today has
  -- no entries yet). Bounded loop; the (user_id, log_date) index keeps each
  -- probe cheap.
  select max(ml.log_date) into v_anchor
  from public.meal_logs as ml
  where ml.user_id = v_user_id
    and ml.log_date <= v_today;

  if v_anchor is not null and v_anchor >= v_today - 1 then
    v_cursor := v_anchor;
    while v_streak <= 400
      and exists (
        select 1
        from public.meal_logs as ml
        where ml.user_id = v_user_id
          and ml.log_date = v_cursor
      )
    loop
      v_streak := v_streak + 1;
      v_cursor := v_cursor - 1;
    end loop;
  end if;

  return (
    with days as (
      select generate_series(v_start, v_today, interval '1 day')::date as day
    ),
    per_day as (
      select
        ml.log_date as day,
        count(distinct ml.id) as meals,
        coalesce(sum(item.calories_snapshot), 0) as calories,
        coalesce(sum(item.protein_snapshot), 0) as protein_g,
        coalesce(sum(item.fibre_snapshot), 0) as fibre_g,
        count(item.id) as items
      from public.meal_logs as ml
      left join public.meal_log_items as item on item.meal_log_id = ml.id
      where ml.user_id = v_user_id
        and ml.log_date between v_start and v_today
      group by ml.log_date
    )
    select jsonb_build_object(
      'today', v_today,
      'streak_days', v_streak,
      'logged_days', (select count(*) from per_day),
      'meal_items_logged', (select coalesce(sum(items), 0) from per_day),
      'daily', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'date', d.day,
              'meals', coalesce(pd.meals, 0),
              'calories', coalesce(pd.calories, 0),
              'protein_g', coalesce(pd.protein_g, 0),
              'fibre_g', coalesce(pd.fibre_g, 0)
            )
            order by d.day
          )
          from days as d
          left join per_day as pd on pd.day = d.day
        ),
        '[]'::jsonb
      )
    )
  );
end;
$$;

revoke all on function public.get_nutrition_insights() from public, anon, service_role;
grant execute on function public.get_nutrition_insights() to authenticated;
