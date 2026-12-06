-- Receipts must measure when the message was READ, not when it was written.
-- Without this column "Seen ..." can only ever repeat the send time, which is
-- why a message sent at 8:07 and opened at 8:53 still read "Seen 8:07 PM".
--
-- Additive and idempotent: the client reads the column through `select('*')`,
-- so the app keeps working (falling back to created_at) until it is applied.

alter table public.messages
  add column if not exists read_at timestamptz;

-- Backfill: an already-read message was read at some point after it was sent.
update public.messages
   set read_at = created_at
 where coalesce(is_read, false) = true
   and read_at is null;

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

  -- Stamp the read time once, when the message actually becomes read.
  update public.messages
     set is_read = true,
         read_at = coalesce(read_at, now())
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
