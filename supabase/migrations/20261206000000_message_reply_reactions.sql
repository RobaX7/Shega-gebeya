-- ============================================================================
--  Chat replies + reactions (Instagram / TikTok grammar)
--
--  * messages.reply_to_id  — the message a bubble quotes (null for normal ones)
--  * message_reactions     — one emoji per person per message (double-tap ❤️,
--                            long-press tray). Toggling the same emoji removes
--                            it, exactly like Instagram.
--  * send_chat_message()   — now takes p_reply_to (defaults to null), so the
--                            old two-argument call still works.
--  * react_to_message()    — the only write path; validates membership.
--  * realtime              — message_reactions joins the publication with
--                            REPLICA IDENTITY FULL so DELETE events carry the
--                            row (removing a reaction reaches the other side).
--
--  Escrow, refunds, disputes and wallet behaviour are untouched.
-- ============================================================================

-- 1. Reply threading ---------------------------------------------------------
alter table public.messages
  add column if not exists reply_to_id uuid references public.messages(id) on delete set null;

create index if not exists messages_reply_to_idx on public.messages(reply_to_id);

-- 2. Reactions ---------------------------------------------------------------
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists message_reactions_message_idx
  on public.message_reactions(message_id);

alter table public.message_reactions enable row level security;

-- Realtime DELETE events only carry the full row with REPLICA IDENTITY FULL.
alter table public.message_reactions replica identity full;

-- Reading a reaction is allowed exactly when the underlying message is
-- readable: the messages RLS policy already scopes it to the conversation's
-- buyer/seller or room members.
drop policy if exists message_reactions_select on public.message_reactions;
create policy message_reactions_select on public.message_reactions
  for select to authenticated
  using (
    exists (
      select 1 from public.messages m
       where m.id = message_reactions.message_id
    )
  );

-- No write policies: every mutation goes through the SECURITY DEFINER RPC.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime'
                      and schemaname = 'public' and tablename = 'message_reactions') then
      execute 'alter publication supabase_realtime add table public.message_reactions';
    end if;
  end if;
end $$;

-- 3. Sending, now with an optional quote -------------------------------------
-- The two-argument signature is replaced (not overloaded) so an existing
-- `send_chat_message(conversation, content)` call can never become ambiguous.
drop function if exists public.send_chat_message(uuid, text);

create or replace function public.send_chat_message(
  p_conversation uuid,
  p_content      text,
  p_reply_to     uuid default null
)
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
  v_reply uuid;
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

  -- A quote can only ever point at a message in this same thread.
  if p_reply_to is not null then
    select id into v_reply
      from public.messages
     where id = p_reply_to and conversation_id = p_conversation;
    if v_reply is null then
      return json_build_object('error', 'That message is no longer here');
    end if;
  end if;

  insert into public.messages (conversation_id, sender_id, content, reply_to_id)
  values (p_conversation, v_uid, v_body, v_reply)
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

  return json_build_object(
    'success', true,
    'id', v_msg.id,
    'created_at', v_msg.created_at,
    'reply_to_id', v_msg.reply_to_id
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- 4. Reacting ----------------------------------------------------------------
-- One emoji per person per message. Sending the same emoji again removes it,
-- which is what double-tap and the tray both rely on.
create or replace function public.react_to_message(p_message uuid, p_emoji text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_msg      public.messages;
  v_emoji    text := trim(coalesce(p_emoji, ''));
  v_existing text;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if length(v_emoji) = 0 or length(v_emoji) > 16 then
    return json_build_object('error', 'Pick a reaction');
  end if;

  select * into v_msg from public.messages where id = p_message;
  if v_msg is null then
    return json_build_object('error', 'Message not found');
  end if;

  if not exists (
    select 1 from public.conversations c
     where c.id = v_msg.conversation_id
       and (c.buyer_id = v_uid or c.seller_id = v_uid)
  ) and not exists (
    select 1 from public.conversation_members m
     where m.conversation_id = v_msg.conversation_id and m.user_id = v_uid
  ) then
    return json_build_object('error', 'This is not your conversation');
  end if;

  select emoji into v_existing
    from public.message_reactions
   where message_id = p_message and user_id = v_uid;

  if v_existing is not null and v_existing = v_emoji then
    delete from public.message_reactions
     where message_id = p_message and user_id = v_uid;
    return json_build_object('success', true, 'emoji', null);
  end if;

  insert into public.message_reactions (message_id, user_id, emoji)
  values (p_message, v_uid, v_emoji)
  on conflict (message_id, user_id)
  do update set emoji = excluded.emoji, created_at = now();

  return json_build_object('success', true, 'emoji', v_emoji);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;
