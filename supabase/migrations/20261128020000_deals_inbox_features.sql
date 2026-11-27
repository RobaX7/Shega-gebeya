-- ============================================================================
--  Shega Deals — full inbox feature set
--
--  Adds per-person chat preferences (pin / mute / archive / hide), the RPCs the
--  Deals page needs to change them, and one get_deals_inbox() call that returns
--  every direct chat, group and channel with its last message, unread count,
--  username and preferences.
--
--  Nothing here touches escrow: deal RPCs still work exactly as before.
-- ============================================================================

-- 1. Per-person conversation state -------------------------------------------
create table if not exists public.conversation_prefs (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id         uuid not null references public.profiles(id)      on delete cascade,
  pinned          boolean not null default false,
  muted           boolean not null default false,
  archived        boolean not null default false,
  visible         boolean not null default true,
  updated_at      timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create index if not exists conversation_prefs_user_idx
  on public.conversation_prefs(user_id);

alter table public.conversation_prefs enable row level security;

drop policy if exists conversation_prefs_select on public.conversation_prefs;
create policy conversation_prefs_select on public.conversation_prefs
  for select to authenticated
  using (user_id = auth.uid());

-- No write policies: every change goes through set_chat_pref / delete RPCs.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime'
                      and schemaname = 'public' and tablename = 'conversation_prefs') then
      execute 'alter publication supabase_realtime add table public.conversation_prefs';
    end if;
  end if;
end $$;

-- 2. Who may act on this conversation? ---------------------------------------
create or replace function public.can_access_conversation(p_conversation uuid, p_user uuid)
returns boolean
language sql
security definer
set search_path to 'public'
as $$
  select exists (
    select 1
      from public.conversations c
     where c.id = p_conversation
       and (c.buyer_id = p_user
            or c.seller_id = p_user
            or c.owner_id = p_user
            or exists (select 1 from public.conversation_members m
                        where m.conversation_id = c.id and m.user_id = p_user))
  );
$$;

-- 3. Pin / mute / archive / show --------------------------------------------
create or replace function public.set_chat_pref(
  p_conversation uuid,
  p_pinned   boolean default null,
  p_muted    boolean default null,
  p_archived boolean default null,
  p_visible  boolean default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if not public.can_access_conversation(p_conversation, v_uid) then
    return json_build_object('error', 'This is not your conversation');
  end if;

  insert into public.conversation_prefs (conversation_id, user_id)
  values (p_conversation, v_uid)
  on conflict do nothing;

  update public.conversation_prefs
     set pinned   = coalesce(p_pinned,   pinned),
         muted    = coalesce(p_muted,    muted),
         archived = coalesce(p_archived, archived),
         visible  = coalesce(p_visible,  visible),
         updated_at = now()
   where conversation_id = p_conversation and user_id = v_uid;

  select coalesce(p_pinned, pinned), coalesce(p_muted, muted),
         coalesce(p_archived, archived), coalesce(p_visible, visible)
    into p_pinned, p_muted, p_archived, p_visible
    from public.conversation_prefs
   where conversation_id = p_conversation and user_id = v_uid;

  return json_build_object(
    'success', true,
    'pinned', p_pinned, 'muted', p_muted,
    'archived', p_archived, 'visible', p_visible
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 4. Mark a conversation unread ---------------------------------------------
-- Telegram-style: bump the counter and flip the latest incoming message back to
-- unread so the sender's ticks match the badge.
create or replace function public.mark_conversation_unread(p_conversation uuid)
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

  update public.conversations
     set buyer_unread  = case when buyer_id  = v_uid then greatest(coalesce(buyer_unread, 0), 1)  else buyer_unread  end,
         seller_unread = case when seller_id = v_uid then greatest(coalesce(seller_unread, 0), 1) else seller_unread end
   where id = p_conversation;

  if v_member then
    update public.conversation_members
       set unread_count = greatest(coalesce(unread_count, 0), 1)
     where conversation_id = p_conversation and user_id = v_uid;
  end if;

  update public.messages
     set is_read = false
   where id = (
     select id from public.messages
      where conversation_id = p_conversation and sender_id <> v_uid
      order by created_at desc
      limit 1
   );

  return json_build_object('success', true);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 5. Delete the chat for me (or leave a room) --------------------------------
create or replace function public.delete_conversation_for_me(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid    uuid := auth.uid();
  v_conv   public.conversations;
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
     and v_uid <> coalesce(v_conv.owner_id, '00000000-0000-0000-0000-000000000000'::uuid)
     and not v_member then
    return json_build_object('error', 'This is not your conversation');
  end if;

  -- A room owner cannot silently leave their own room: hide it instead.
  if v_conv.kind in ('group', 'channel')
     and v_conv.owner_id is distinct from v_uid
     and v_member then
    delete from public.conversation_members
     where conversation_id = p_conversation and user_id = v_uid;
    delete from public.conversation_prefs
     where conversation_id = p_conversation and user_id = v_uid;
    return json_build_object('success', true, 'left', true);
  end if;

  insert into public.conversation_prefs (conversation_id, user_id)
  values (p_conversation, v_uid)
  on conflict do nothing;

  update public.conversation_prefs
     set visible = false, pinned = false, archived = false, updated_at = now()
   where conversation_id = p_conversation and user_id = v_uid;

  update public.conversations
     set buyer_unread  = case when buyer_id  = v_uid then 0 else buyer_unread  end,
         seller_unread = case when seller_id = v_uid then 0 else seller_unread end
   where id = p_conversation;

  update public.conversation_members
     set unread_count = 0
   where conversation_id = p_conversation and user_id = v_uid;

  return json_build_object('success', true, 'left', false);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 6. One call that builds the whole inbox -----------------------------------
create or replace function public.get_deals_inbox()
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

  select coalesce(json_agg(row_to_json(t) order by t.pinned desc, t.last_message_at desc), '[]'::json)
    into v_rows
    from (
      select c.id as conversation_id,
             coalesce(c.kind, 'direct') as kind,
             c.title,
             c.avatar_url,
             c.owner_id,
             c.buyer_id,
             c.seller_id,
             case when coalesce(c.kind, 'direct') = 'direct'
                  then case when c.buyer_id = v_uid then c.seller_id else c.buyer_id end
             end as other_user_id,
             p.full_name as other_user_name,
             coalesce(to_jsonb(p) ->> 'username', '') as other_username,
             p.avatar_url as other_user_avatar,
             lm.content as last_message,
             lm.sender_id as last_sender_id,
             coalesce(lm.created_at, c.last_message_at, c.created_at) as last_message_at,
             case when coalesce(c.kind, 'direct') = 'direct'
                  then coalesce(case when c.buyer_id = v_uid then c.buyer_unread else c.seller_unread end, 0)
                  else coalesce(m.unread_count, 0)
             end as unread_count,
             coalesce(pr.pinned, false)   as pinned,
             coalesce(pr.muted, false)    as muted,
             coalesce(pr.archived, false) as archived,
             coalesce(pr.visible, true)   as visible
        from public.conversations c
        left join public.profiles p
          on p.id = case when coalesce(c.kind, 'direct') = 'direct'
                         then case when c.buyer_id = v_uid then c.seller_id else c.buyer_id end
                    end
        left join public.conversation_members m
          on m.conversation_id = c.id and m.user_id = v_uid
        left join public.conversation_prefs pr
          on pr.conversation_id = c.id and pr.user_id = v_uid
        left join lateral (
          select content, created_at, sender_id
            from public.messages
           where conversation_id = c.id
           order by created_at desc
           limit 1
        ) lm on true
       where c.buyer_id = v_uid
          or c.seller_id = v_uid
          or c.owner_id = v_uid
          or m.user_id is not null
    ) t;

  return json_build_object('conversations', v_rows);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 7. A new message brings a hidden chat back into the inbox -----------------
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

  -- A chat the recipient deleted or archived comes back on a new message.
  update public.conversation_prefs
     set visible = true, archived = false, updated_at = now()
   where conversation_id = p_conversation
     and user_id <> v_uid
     and (visible = false or archived = true);

  return json_build_object('success', true, 'id', v_msg.id, 'created_at', v_msg.created_at);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;
