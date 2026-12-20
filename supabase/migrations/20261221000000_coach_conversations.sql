-- Sprint 6.1: persistent AI coach conversations.
-- Additive only: two new tables, RLS, and RPCs. No existing objects modified.

create table public.coach_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New conversation'
    check (char_length(btrim(title)) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index coach_conversations_user_updated_idx
  on public.coach_conversations (user_id, updated_at desc);

create table public.coach_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null
    references public.coach_conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  client_message_id uuid,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(btrim(content)) between 1 and 4000),
  status text not null default 'completed'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  response_to_message_id uuid
    references public.coach_messages (id) on delete cascade,
  processing_started_at timestamptz,
  created_at timestamptz not null default now(),
  -- A user message always carries the client's idempotency key; assistant
  -- replies never do.
  check ((role = 'user') = (client_message_id is not null)),
  check (role = 'user' or response_to_message_id is not null)
);

-- Idempotency: one user message per (conversation, client_message_id).
create unique index coach_messages_client_key_idx
  on public.coach_messages (conversation_id, client_message_id)
  where role = 'user';

-- At most one assistant reply per user message.
create unique index coach_messages_single_response_idx
  on public.coach_messages (response_to_message_id)
  where role = 'assistant';

create index coach_messages_conversation_idx
  on public.coach_messages (conversation_id, created_at);

create index coach_messages_user_idx
  on public.coach_messages (user_id);

alter table public.coach_conversations enable row level security;
alter table public.coach_messages enable row level security;

revoke all on public.coach_conversations from public, anon, authenticated;
revoke all on public.coach_messages from public, anon, authenticated;

grant select on public.coach_conversations to authenticated;
grant select on public.coach_messages to authenticated;

create policy "Users can read their own coach conversations"
  on public.coach_conversations for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can read messages in their own coach conversations"
  on public.coach_messages for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.coach_conversations
      where coach_conversations.id = coach_messages.conversation_id
        and coach_conversations.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- Authenticated-facing RPCs (user JWT). All are security definer so they can
-- write despite tables having no INSERT/UPDATE/DELETE grants.
-- ---------------------------------------------------------------------------

create function public.list_coach_conversations()
returns table (
  id uuid,
  title text,
  created_at timestamptz,
  updated_at timestamptz,
  message_count bigint,
  last_message_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  return query
  select
    c.id,
    c.title,
    c.created_at,
    c.updated_at,
    count(m.id) as message_count,
    max(m.created_at) as last_message_at
  from public.coach_conversations c
  left join public.coach_messages m on m.conversation_id = c.id
  where c.user_id = v_user_id
  group by c.id, c.title, c.created_at, c.updated_at
  order by c.updated_at desc;
end;
$$;

create function public.create_coach_conversation(p_title text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_title text := coalesce(nullif(btrim(coalesce(p_title, '')), ''), 'New conversation');
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if char_length(v_title) > 120 then
    raise exception 'Title is too long' using errcode = '22023';
  end if;

  insert into public.coach_conversations (user_id, title)
  values (v_user_id, v_title)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.get_coach_messages(
  p_conversation_id uuid,
  p_limit integer default 50
)
returns table (
  id uuid,
  role text,
  content text,
  status text,
  client_message_id uuid,
  response_to_message_id uuid,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'Invalid message limit' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.coach_conversations c
    where c.id = p_conversation_id and c.user_id = v_user_id
  ) then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;

  -- Return the most recent p_limit messages in chronological order.
  return query
  select m.id, m.role, m.content, m.status, m.client_message_id,
         m.response_to_message_id, m.created_at
  from (
    select *
    from public.coach_messages m2
    where m2.conversation_id = p_conversation_id
    order by m2.created_at desc, m2.id desc
    limit p_limit
  ) m
  order by m.created_at asc, m.id asc;
end;
$$;

-- Idempotent user-message submission. Returns the existing row state when the
-- client_message_id was already submitted so retries never duplicate.
create function public.send_coach_message(
  p_conversation_id uuid,
  p_client_message_id uuid,
  p_content text
)
returns table (
  message_id uuid,
  status text,
  duplicate boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_existing public.coach_messages%rowtype;
  v_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;
  if p_client_message_id is null then
    raise exception 'A client message id is required' using errcode = '22023';
  end if;
  if p_content is null or char_length(btrim(p_content)) = 0
     or char_length(p_content) > 4000 then
    raise exception 'Invalid message content' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.coach_conversations c
    where c.id = p_conversation_id and c.user_id = v_user_id
  ) then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;

  select * into v_existing
  from public.coach_messages m
  where m.conversation_id = p_conversation_id
    and m.client_message_id = p_client_message_id
    and m.role = 'user';

  if found then
    -- A completed message replays its stored assistant reply; failed messages
    -- are reported so the caller can retry through claim_coach_message.
    return query select v_existing.id, v_existing.status, true;
    return;
  end if;

  insert into public.coach_messages
    (conversation_id, user_id, client_message_id, role, content, status)
  values
    (p_conversation_id, v_user_id, p_client_message_id, 'user', btrim(p_content), 'pending')
  returning id into v_id;

  return query select v_id, 'pending'::text, false;
end;
$$;

create function public.delete_coach_conversation(p_conversation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_deleted integer;
begin
  if v_user_id is null then
    raise exception 'Authentication is required' using errcode = '42501';
  end if;

  delete from public.coach_conversations c
  where c.id = p_conversation_id and c.user_id = v_user_id;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

-- ---------------------------------------------------------------------------
-- Service-role RPCs: processing claims and outcome persistence. Only the Edge
-- Function (service role) may execute these; they still verify ownership via
-- p_user_id so a leaked call cannot cross users.
-- ---------------------------------------------------------------------------

-- Atomically claims a pending/failed user message for inference, replays a
-- completed one, and recovers stale (>15 min) processing claims. Returns:
--   accepted | processing | completed | failed | missing
create function public.claim_coach_message(
  p_message_id uuid,
  p_user_id uuid
)
returns table (
  claim_status text,
  reply text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_msg public.coach_messages%rowtype;
  v_reply text;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;

  select * into v_msg
  from public.coach_messages m
  where m.id = p_message_id
    and m.role = 'user'
    and m.user_id = p_user_id;

  if not found then
    return query select 'missing'::text, null::text;
    return;
  end if;

  if v_msg.status = 'completed' then
    select a.content into v_reply
    from public.coach_messages a
    where a.response_to_message_id = v_msg.id and a.role = 'assistant';
    return query select 'completed'::text, v_reply;
    return;
  end if;

  if v_msg.status = 'processing'
     and v_msg.processing_started_at > now() - interval '15 minutes' then
    return query select 'processing'::text, null::text;
    return;
  end if;

  -- pending, failed, or stale processing: atomically take the claim.
  update public.coach_messages m
  set status = 'processing',
      processing_started_at = now()
  where m.id = p_message_id
    and m.role = 'user'
    and (
      m.status in ('pending', 'failed')
      or (m.status = 'processing'
          and m.processing_started_at <= now() - interval '15 minutes')
    );

  if found then
    return query select 'accepted'::text, null::text;
  else
    -- Lost a concurrent claim race; report the current state.
    select m.status into v_msg.status
    from public.coach_messages m where m.id = p_message_id;
    return query select v_msg.status::text, null::text;
  end if;
end;
$$;

-- Persists the assistant reply and completes the user message. Idempotent:
-- replaying with the same content returns the stored reply; a different reply
-- for an already-completed message is rejected.
create function public.complete_coach_message(
  p_message_id uuid,
  p_user_id uuid,
  p_reply text
)
returns table (
  assistant_message_id uuid,
  status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_msg public.coach_messages%rowtype;
  v_existing public.coach_messages%rowtype;
  v_assistant_id uuid;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;
  if p_reply is null or char_length(btrim(p_reply)) = 0
     or char_length(p_reply) > 8000 then
    raise exception 'Invalid reply content' using errcode = '22023';
  end if;

  select * into v_msg
  from public.coach_messages m
  where m.id = p_message_id
    and m.role = 'user'
    and m.user_id = p_user_id;

  if not found then
    return query select null::uuid, 'missing'::text;
    return;
  end if;

  if v_msg.status = 'completed' then
    select * into v_existing
    from public.coach_messages a
    where a.response_to_message_id = v_msg.id and a.role = 'assistant';
    if found and v_existing.content = btrim(p_reply) then
      return query select v_existing.id, 'completed'::text;
    else
      return query select v_existing.id, 'conflict'::text;
    end if;
    return;
  end if;

  if v_msg.status <> 'processing' then
    return query select null::uuid, 'not_processing'::text;
    return;
  end if;

  insert into public.coach_messages
    (conversation_id, user_id, role, content, status,
     response_to_message_id, client_message_id)
  values
    (v_msg.conversation_id, p_user_id, 'assistant', btrim(p_reply),
     'completed', v_msg.id, null)
  returning id into v_assistant_id;

  update public.coach_messages m
  set status = 'completed', processing_started_at = null
  where m.id = p_message_id;

  -- Auto-title a fresh conversation from the user's first message.
  update public.coach_conversations c
  set updated_at = now(),
      title = case
        when c.title = 'New conversation'
          then left((select um.content from public.coach_messages um
                     where um.id = p_message_id), 60)
        else c.title
      end
  where c.id = v_msg.conversation_id;

  return query select v_assistant_id, 'completed'::text;
end;
$$;

-- Marks a claimed message failed so the client can retry safely.
create function public.fail_coach_message(
  p_message_id uuid,
  p_user_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer;
begin
  if p_user_id is null then
    raise exception 'User id is required' using errcode = '22023';
  end if;

  update public.coach_messages m
  set status = 'failed', processing_started_at = null
  where m.id = p_message_id
    and m.role = 'user'
    and m.user_id = p_user_id
    and m.status = 'processing';
  get diagnostics v_updated = row_count;

  if v_updated > 0 then
    return 'failed';
  end if;

  -- Report the current state for observability; never flips completed rows.
  return coalesce((
    select m.status::text from public.coach_messages m
    where m.id = p_message_id and m.user_id = p_user_id
  ), 'missing');
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.list_coach_conversations() from public, anon, service_role;
grant execute on function public.list_coach_conversations() to authenticated;

revoke all on function public.create_coach_conversation(text) from public, anon, service_role;
grant execute on function public.create_coach_conversation(text) to authenticated;

revoke all on function public.get_coach_messages(uuid, integer) from public, anon, service_role;
grant execute on function public.get_coach_messages(uuid, integer) to authenticated;

revoke all on function public.send_coach_message(uuid, uuid, text) from public, anon, service_role;
grant execute on function public.send_coach_message(uuid, uuid, text) to authenticated;

revoke all on function public.delete_coach_conversation(uuid) from public, anon, service_role;
grant execute on function public.delete_coach_conversation(uuid) to authenticated;

revoke all on function public.claim_coach_message(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_coach_message(uuid, uuid) to service_role;

revoke all on function public.complete_coach_message(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_coach_message(uuid, uuid, text) to service_role;

revoke all on function public.fail_coach_message(uuid, uuid) from public, anon, authenticated;
grant execute on function public.fail_coach_message(uuid, uuid) to service_role;
