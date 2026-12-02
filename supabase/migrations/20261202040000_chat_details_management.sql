-- Group and channel details: descriptions, channel handles, and photo/name
-- edits that are authorised on the server (owner or admin only).
--
-- Additive and idempotent. Existing rooms keep working: handle is filled once
-- for channels that do not have one yet.

alter table public.conversations add column if not exists description text;
alter table public.conversations add column if not exists handle text;

create unique index if not exists conversations_handle_unique
  on public.conversations (lower(handle))
  where handle is not null;

-- Channel handles: readable slug plus a short suffix so two channels with the
-- same name never collide.
create or replace function public.make_channel_handle(p_title text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_try  text;
  v_n    int := 0;
begin
  v_base := lower(regexp_replace(coalesce(p_title, 'channel'), '[^a-zA-Z0-9]+', '_', 'g'));
  v_base := trim(both '_' from v_base);
  if length(v_base) < 2 then v_base := 'channel'; end if;
  v_base := left(v_base, 24);
  v_try := v_base;
  while exists (select 1 from public.conversations where lower(handle) = lower(v_try)) loop
    v_n := v_n + 1;
    v_try := v_base || '_' || (1000 + floor(random() * 9000))::int::text;
    exit when v_n > 30;
  end loop;
  return v_try;
end;
$$;

do $$
declare
  r record;
begin
  for r in select id, title from public.conversations
            where kind = 'channel' and handle is null loop
    update public.conversations set handle = public.make_channel_handle(r.title) where id = r.id;
  end loop;
end;
$$;

create or replace function public.conversations_assign_handle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.kind = 'channel' and new.handle is null then
    new.handle := public.make_channel_handle(new.title);
  end if;
  return new;
end;
$$;

drop trigger if exists conversations_assign_handle on public.conversations;
create trigger conversations_assign_handle
  before insert on public.conversations
  for each row execute function public.conversations_assign_handle();

-- Who may manage this room?
create or replace function public.can_manage_conversation(p_conversation uuid, p_user uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv public.conversations;
begin
  if p_user is null then return false; end if;
  if public.is_admin(p_user) then return true; end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then return false; end if;
  if v_conv.owner_id = p_user then return true; end if;

  return exists (
    select 1 from public.conversation_members m
     where m.conversation_id = p_conversation
       and m.user_id = p_user
       and m.role = 'admin'
  );
end;
$$;

grant execute on function public.can_manage_conversation(uuid, uuid) to authenticated;

-- Everything the details screen needs in one call.
create or replace function public.get_chat_details(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_conv  public.conversations;
  v_role  text;
  v_other jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Sign in to view this chat');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return jsonb_build_object('error', 'Chat not found');
  end if;

  if not (
    v_conv.buyer_id = v_uid or v_conv.seller_id = v_uid or v_conv.owner_id = v_uid
    or exists (select 1 from public.conversation_members m
                where m.conversation_id = p_conversation and m.user_id = v_uid)
  ) then
    return jsonb_build_object('error', 'This chat is not yours');
  end if;

  select m.role into v_role
    from public.conversation_members m
   where m.conversation_id = p_conversation and m.user_id = v_uid
   limit 1;

  if v_conv.kind = 'direct' then
    select jsonb_build_object(
             'id', p.id,
             'full_name', p.full_name,
             'username', p.username,
             'member_id', p.member_id,
             'bio', p.bio,
             'avatar_url', p.avatar_url
           )
      into v_other
      from public.profiles p
     where p.id = case when v_conv.buyer_id = v_uid then v_conv.seller_id else v_conv.buyer_id end;
  end if;

  return jsonb_build_object(
    'id', v_conv.id,
    'kind', coalesce(v_conv.kind, 'direct'),
    'title', v_conv.title,
    'description', v_conv.description,
    'handle', v_conv.handle,
    'avatar_url', v_conv.avatar_url,
    'owner_id', v_conv.owner_id,
    'buyer_id', v_conv.buyer_id,
    'seller_id', v_conv.seller_id,
    'my_role', v_role,
    'can_manage', public.can_manage_conversation(p_conversation, v_uid),
    'member_count', (select count(*) from public.conversation_members where conversation_id = p_conversation),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'full_name', p.full_name,
               'username', p.username,
               'member_id', p.member_id,
               'avatar_url', p.avatar_url,
               'role', m.role
             ) order by
               case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
               p.full_name)
        from public.conversation_members m
        join public.profiles p on p.id = m.user_id
       where m.conversation_id = p_conversation
    ), '[]'::jsonb),
    'other', v_other
  );
end;
$$;

grant execute on function public.get_chat_details(uuid) to authenticated;

-- Rename / re-describe / re-photo a group or channel. Only owner + admins (or
-- a platform admin) pass the check, whatever the client shows.
create or replace function public.update_chat_details(
  p_conversation uuid,
  p_title        text default null,
  p_description  text default null,
  p_avatar_key   text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations;
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then return jsonb_build_object('error', 'Chat not found'); end if;
  if coalesce(v_conv.kind, 'direct') = 'direct' then
    return jsonb_build_object('error', 'Direct chats do not have details to edit');
  end if;
  if not public.can_manage_conversation(p_conversation, v_uid) then
    return jsonb_build_object('error', 'Only the owner and admins can edit this chat');
  end if;

  if p_title is not null and (char_length(trim(p_title)) < 2 or char_length(trim(p_title)) > 60) then
    return jsonb_build_object('error', 'A name needs 2 to 60 characters');
  end if;
  if p_description is not null and char_length(p_description) > 500 then
    return jsonb_build_object('error', 'Keep the description under 500 characters');
  end if;

  update public.conversations
     set title = coalesce(nullif(trim(p_title), ''), title),
         description = case when p_description is null then description else nullif(p_description, '') end,
         avatar_url = coalesce(p_avatar_key, avatar_url)
   where id = p_conversation;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.update_chat_details(uuid, text, text, text) to authenticated;

create or replace function public.add_conversation_members(p_conversation uuid, p_user_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;
  if not public.can_manage_conversation(p_conversation, v_uid) then
    return jsonb_build_object('error', 'Only the owner and admins can add members');
  end if;

  foreach v_id in array coalesce(p_user_ids, '{}'::uuid[]) loop
    if exists (select 1 from public.profiles where id = v_id) then
      insert into public.conversation_members(conversation_id, user_id, role)
      values (p_conversation, v_id, 'member')
      on conflict (conversation_id, user_id) do nothing;
    end if;
  end loop;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.add_conversation_members(uuid, uuid[]) to authenticated;

create or replace function public.remove_conversation_member(p_conversation uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations;
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;
  if not public.can_manage_conversation(p_conversation, v_uid) then
    return jsonb_build_object('error', 'Only the owner and admins can remove members');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv.owner_id = p_user then
    return jsonb_build_object('error', 'The owner cannot be removed');
  end if;

  delete from public.conversation_members
   where conversation_id = p_conversation and user_id = p_user;

  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.remove_conversation_member(uuid, uuid) to authenticated;
