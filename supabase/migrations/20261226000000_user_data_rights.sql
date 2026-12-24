-- Sprint 7 Phase 7: user data rights — account deletion and data export.
-- Additive only. No existing quota, RLS or telemetry semantics change.
--
-- Design:
--   * Every user-owned table already references auth.users with
--     ON DELETE CASCADE, so deleting the auth.users row removes the entire
--     account footprint atomically: profile, preferences, meal logs and
--     items, mutation keys, recognition quota rows and request lifecycle,
--     coach conversations and messages, and both usage telemetry tables.
--     auth.identities / auth.sessions / auth.refresh_tokens cascade the same
--     way, which revokes all credentials for the account.
--   * delete_own_account is callable only by an authenticated user and always
--     targets auth.uid() — there is no parameter, so it cannot delete another
--     account. Because every user table has a foreign key to auth.users, a
--     still-valid JWT for a deleted user cannot write orphaned rows.
--   * export_own_data returns a structured JSON document assembled with
--     security definer rights but scoped strictly to auth.uid(). Operational
--     telemetry (usage events) and auth credentials are excluded by design.

create function public.delete_own_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  delete from auth.users where id = v_user_id;
  if not found then
    raise exception 'Account not found' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.delete_own_account() from public, anon;
grant execute on function public.delete_own_account() to authenticated;

create function public.export_own_data()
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
