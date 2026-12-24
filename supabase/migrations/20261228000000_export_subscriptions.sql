-- Sprint 7 Phase 7 follow-up: include the user's subscription row in
-- export_own_data. The subscriptions table (RevenueCat mirror) is user-owned
-- data introduced by feat/store-subscriptions-ui-redesign. Additive change to
-- the JSON document only; auth and grants are unchanged.

create or replace function public.export_own_data()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
stable
as $$
declare
  v_user_id uuid;
  v_result jsonb;
begin
  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'exported_at', pg_catalog.now(),
    'profile', (
      select to_jsonb(p) from public.profiles p where p.user_id = v_user_id
    ),
    'preferences', (
      select to_jsonb(pr) from public.user_preferences pr where pr.user_id = v_user_id
    ),
    'subscription', (
      select to_jsonb(s) from public.subscriptions s where s.user_id = v_user_id
    ),
    'meal_logs', coalesce((
      select jsonb_agg(entry order by entry ->> 'log_date', entry ->> 'meal_type')
      from (
        select to_jsonb(l) || jsonb_build_object(
          'items', coalesce((
            select jsonb_agg(to_jsonb(i) order by i.created_at, i.id)
            from public.meal_log_items i
            where i.meal_log_id = l.id
          ), '[]'::jsonb)
        ) as entry
        from public.meal_logs l
        where l.user_id = v_user_id
      ) meals
    ), '[]'::jsonb),
    'coach_conversations', coalesce((
      select jsonb_agg(conv order by conv ->> 'updated_at' desc)
      from (
        select to_jsonb(c) || jsonb_build_object(
          'messages', coalesce((
            select jsonb_agg(to_jsonb(m) order by m.created_at, m.id)
            from public.coach_messages m
            where m.conversation_id = c.id
          ), '[]'::jsonb)
        ) as conv
        from public.coach_conversations c
        where c.user_id = v_user_id
      ) convos
    ), '[]'::jsonb),
    'food_recognition_requests', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.created_at desc)
      from public.food_recognition_requests r
      where r.user_id = v_user_id
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.export_own_data() from public, anon;
grant execute on function public.export_own_data() to authenticated;
