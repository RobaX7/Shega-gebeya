-- ============================================================================
--  Shega Deals — group / channel chats + instant message delivery
--
--  Adds:
--    * conversations.kind ('direct' | 'group' | 'channel'), title, avatar, owner
--    * conversation_members (per-member unread counters + roles)
--    * search_users()            find a person by username / email / name
--    * start_direct_conversation()  open (or reuse) a 1:1 chat
--    * create_group_chat()       create a group or a channel with members
--    * get_conversation_members()
--    * send_chat_message / mark_conversation_read now understand rooms
--    * realtime publication for messages (live updates without a reload)
--
--  Direct deals/escrow behaviour is untouched: deal RPCs still only apply to
--  buyer/seller pairs on a 'direct' conversation.
-- ============================================================================

-- 1. Conversation shape ------------------------------------------------------
alter table public.conversations
  add column if not exists kind      text default 'direct',
  add column if not exists title     text,
  add column if not exists avatar_url text,
  add column if not exists owner_id  uuid;

update public.conversations set kind = 'direct' where kind is null;

-- Rooms have no buyer/seller pair, so those columns must accept null.
alter table public.conversations alter column buyer_id  drop not null;
alter table public.conversations alter column seller_id drop not null;

alter table public.conversations drop constraint if exists conversations_kind_check;
alter table public.conversations
  add constraint conversations_kind_check check (kind in ('direct', 'group', 'channel'));

create index if not exists conversations_kind_idx on public.conversations(kind);

-- 2. Membership -------------------------------------------------------------
create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id)      on delete cascade,
  role            text not null default 'member',
  unread_count    integer not null default 0,
  joined_at       timestamptz not null default now(),
  last_read_at    timestamptz,
  primary key (conversation_id, user_id)
);

create index if not exists conversation_members_user_idx
  on public.conversation_members(user_id);

alter table public.conversation_members enable row level security;

-- Members can see the roster of their own rooms (needed for names + avatars).
drop policy if exists conversation_members_select on public.conversation_members;
create policy conversation_members_select on public.conversation_members
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.conversation_members me
       where me.conversation_id = conversation_members.conversation_id
         and me.user_id = auth.uid()
    )
  );

-- No write policies: every mutation goes through the SECURITY DEFINER RPCs.

-- Let room members read the room row and its messages.
do $$
begin
  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'conversations'
                    and policyname = 'conversations_member_select') then
    create policy conversations_member_select on public.conversations
      for select to authenticated
      using (exists (
        select 1 from public.conversation_members m
         where m.conversation_id = conversations.id and m.user_id = auth.uid()
      ));
  end if;

  if not exists (select 1 from pg_policies
                  where schemaname = 'public' and tablename = 'messages'
                    and policyname = 'messages_member_select') then
    create policy messages_member_select on public.messages
      for select to authenticated
      using (exists (
        select 1 from public.conversation_members m
         where m.conversation_id = messages.conversation_id and m.user_id = auth.uid()
      ));
  end if;
end $$;

-- 3. Live delivery ----------------------------------------------------------
-- Without messages in the realtime publication a sent bubble only appeared
-- after leaving and re-entering the room.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime'
                      and schemaname = 'public' and tablename = 'messages') then
      execute 'alter publication supabase_realtime add table public.messages';
    end if;
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime'
                      and schemaname = 'public' and tablename = 'conversation_members') then
      execute 'alter publication supabase_realtime add table public.conversation_members';
    end if;
  end if;
end $$;

-- 4. People search ----------------------------------------------------------
-- SECURITY DEFINER so an exact email/username can be matched without opening
-- the whole profiles table to email lookups.
create or replace function public.search_users(p_query text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_q   text := lower(trim(coalesce(p_query, '')));
  v_rows json;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if length(v_q) < 2 then
    return json_build_object('users', '[]'::json);
  end if;

  select coalesce(json_agg(row_to_json(t)), '[]'::json)
    into v_rows
    from (
      select p.id,
             p.full_name,
             coalesce(to_jsonb(p) ->> 'username', '') as username,
             p.avatar_url,
             p.email,
             case when lower(coalesce(p.email, '')) = v_q
                    or lower(coalesce(to_jsonb(p) ->> 'username', '')) = v_q
                  then 0 else 1 end as rank_hint
        from public.profiles p
       where p.id <> v_uid
         and coalesce((to_jsonb(p) ->> 'is_disabled')::boolean, false) = false
         and (
              lower(coalesce(to_jsonb(p) ->> 'username', '')) = v_q
           or lower(coalesce(p.email, '')) like v_q || '%'
           or lower(coalesce(to_jsonb(p) ->> 'username', '')) like '%' || v_q || '%'
           or lower(coalesce(p.full_name, '')) like '%' || v_q || '%'
         )
       order by rank_hint, p.full_name
       limit 15
    ) t;

  return json_build_object('users', v_rows);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 5. Start (or reuse) a 1:1 conversation ------------------------------------
create or replace function public.start_direct_conversation(p_user uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if p_user is null or p_user = v_uid then
    return json_build_object('error', 'Pick another person');
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return json_build_object('error', 'This account no longer exists');
  end if;

  select id into v_id
    from public.conversations
   where kind = 'direct'
     and ((buyer_id = v_uid and seller_id = p_user)
       or (buyer_id = p_user and seller_id = v_uid))
   order by created_at asc
   limit 1;

  if v_id is null then
    insert into public.conversations
      (buyer_id, seller_id, kind, buyer_unread, seller_unread, status, last_message_at, created_at)
    values
      (v_uid, p_user, 'direct', 0, 0, 'active', now(), now())
    returning id into v_id;
  end if;

  return json_build_object('success', true, 'conversation_id', v_id);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 6. Create a group or a channel --------------------------------------------
create or replace function public.create_group_chat(
  p_kind       text,
  p_title      text,
  p_avatar     text default null,
  p_member_ids uuid[] default '{}'
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_kind  text := lower(trim(coalesce(p_kind, 'group')));
  v_title text := trim(coalesce(p_title, ''));
  v_id    uuid;
  v_count integer;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if v_kind not in ('group', 'channel') then
    return json_build_object('error', 'Unknown chat type');
  end if;
  if length(v_title) < 2 then
    return json_build_object('error', 'Give it a name (at least 2 characters)');
  end if;
  if length(v_title) > 60 then
    return json_build_object('error', 'Name is too long');
  end if;

  insert into public.conversations
    (kind, title, avatar_url, owner_id, buyer_id, seller_id,
     buyer_unread, seller_unread, status, last_message_at, created_at)
  values
    (v_kind, v_title, nullif(trim(coalesce(p_avatar, '')), ''), v_uid, null, null,
     0, 0, 'active', now(), now())
  returning id into v_id;

  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_id, v_uid, 'owner')
  on conflict do nothing;

  if p_member_ids is not null then
    insert into public.conversation_members (conversation_id, user_id, role)
    select v_id, u, 'member'
      from (select distinct unnest(p_member_ids) as u) s
     where s.u is not null
       and s.u <> v_uid
       and exists (select 1 from public.profiles p where p.id = s.u)
    on conflict do nothing;
  end if;

  select count(*) into v_count from public.conversation_members where conversation_id = v_id;

  insert into public.messages (conversation_id, sender_id, content)
  values (v_id, v_uid,
          case when v_kind = 'channel'
               then 'Channel created. Only admins can post here.'
               else 'Group created — say hello 👋' end);

  return json_build_object('success', true, 'conversation_id', v_id, 'members', v_count);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 7. Roster ------------------------------------------------------------------
create or replace function public.get_conversation_members(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_rows json;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if not exists (
    select 1 from public.conversations c
     where c.id = p_conversation
       and (c.buyer_id = v_uid or c.seller_id = v_uid or c.owner_id = v_uid
            or exists (select 1 from public.conversation_members m
                        where m.conversation_id = c.id and m.user_id = v_uid))
  ) then
    return json_build_object('error', 'This is not your conversation');
  end if;

  select coalesce(json_agg(row_to_json(t) order by t.role desc, t.full_name), '[]'::json)
    into v_rows
    from (
      select p.id,
             p.full_name,
             coalesce(to_jsonb(p) ->> 'username', '') as username,
             p.avatar_url,
             m.role
        from public.conversation_members m
        join public.profiles p on p.id = m.user_id
       where m.conversation_id = p_conversation
    ) t;

  return json_build_object('members', v_rows);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 8. Sending / reading, now room-aware --------------------------------------
create or replace function public.send_chat_message(p_conversation uuid, p_content text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_conv  public.conversations;
  v_msg   public.messages;
  v_body  text := trim(coalesce(p_content, ''));
  v_role  text;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if length(v_body) = 0 then
    return json_build_object('error', 'Message is empty');
  end if;
  if length(v_body) > 4000 then
    return json_build_object('error', 'Message is too long');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;

  if v_conv.kind is null or v_conv.kind = 'direct' then
    if v_uid <> v_conv.buyer_id and v_uid <> v_conv.seller_id then
      return json_build_object('error', 'This is not your conversation');
    end if;
  else
    select role into v_role
      from public.conversation_members
     where conversation_id = p_conversation and user_id = v_uid;
    if v_role is null then
      return json_build_object('error', 'Join this chat to post');
    end if;
    if v_conv.kind = 'channel'
       and v_role not in ('owner', 'admin') then
      return json_build_object('error', 'Only admins can post in this channel');
    end if;
  end if;

  insert into public.messages (conversation_id, sender_id, content)
  values (p_conversation, v_uid, v_body)
  returning * into v_msg;

  if v_conv.kind is null or v_conv.kind = 'direct' then
    update public.conversations
       set last_message_at = now(),
           buyer_unread  = case when buyer_id  = v_uid then 0 else coalesce(buyer_unread, 0) + 1 end,
           seller_unread = case when seller_id = v_uid then 0 else coalesce(seller_unread, 0) + 1 end
     where id = p_conversation;
  else
    update public.conversation_members
       set unread_count = unread_count + 1
     where conversation_id = p_conversation and user_id <> v_uid;
    update public.conversations
       set last_message_at = now()
     where id = p_conversation;
  end if;

  return json_build_object('success', true, 'id', v_msg.id, 'created_at', v_msg.created_at);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

create or replace function public.mark_conversation_read(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations;
  v_member boolean;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;

  select exists (
    select 1 from public.conversation_members
     where conversation_id = p_conversation and user_id = v_uid
  ) into v_member;

  if v_uid <> coalesce(v_conv.buyer_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and v_uid <> coalesce(v_conv.seller_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and not v_member then
    return json_build_object('error', 'This is not your conversation');
  end if;

  update public.messages
     set is_read = true
   where conversation_id = p_conversation
     and sender_id <> v_uid
     and coalesce(is_read, false) = false;

  update public.conversations
     set buyer_unread  = case when buyer_id  = v_uid then 0 else buyer_unread  end,
         seller_unread = case when seller_id = v_uid then 0 else seller_unread end
   where id = p_conversation;

  if v_member then
    update public.conversation_members
       set unread_count = 0, last_read_at = now()
     where conversation_id = p_conversation and user_id = v_uid;
  end if;

  return json_build_object('success', true);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;
