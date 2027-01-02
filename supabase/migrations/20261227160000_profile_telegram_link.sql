-- ============================================================================
-- Profile-level Telegram link.
--
-- A MelaSeek user can link one Telegram account to their profile. The link is
-- proved the same way as a transfer: a single-use code, opened in the
-- MelaSeek verification bot, and confirmed by the account that owns the
-- username. The numeric Telegram id is what gets stored, never the username.
--
-- An external Telegram account belongs to one MelaSeek user only. Unlinking
-- frees it for another account.
-- ============================================================================

create table if not exists public.telegram_link_codes (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  user_id          uuid not null,
  claimed_username text not null,
  tg_user_id       bigint,
  tg_username      text,
  status           text not null default 'pending'
                   check (status in ('pending', 'opened', 'used', 'failed', 'expired')),
  reason           text,
  expires_at       timestamptz not null,
  created_at       timestamptz not null default now()
);

create index if not exists telegram_link_codes_user_idx
  on public.telegram_link_codes (user_id, created_at desc);
create index if not exists telegram_link_codes_code_idx
  on public.telegram_link_codes (code);

alter table public.telegram_link_codes enable row level security;
revoke all on table public.telegram_link_codes from public, anon, authenticated;

-- 8 character code, same alphabet as the transfer codes.
create or replace function public.telegram_link_new_code()
returns text
language plpgsql
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  out_code text := '';
  i int;
begin
  for i in 1..8 loop
    out_code := out_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
  end loop;
  return out_code;
end;
$$;

revoke all on function public.telegram_link_new_code() from public, anon, authenticated;

-- Create (or reuse) a live code for this username.
create or replace function public.telegram_link_create_code(
  p_user     uuid,
  p_username text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_name text := lower(trim(coalesce(p_username, '')));
  v_code text;
  v_id   uuid;
  v_recent int;
begin
  if p_user is null then
    return json_build_object('error', 'Please sign in');
  end if;
  -- strip a leading @
  v_name := regexp_replace(v_name, '^@', '');
  if v_name !~ '^[a-z][a-z0-9_]{2,31}$' then
    return json_build_object('error', 'That is not a valid Telegram username');
  end if;

  -- six codes in ten minutes is enough for anyone.
  select count(*) into v_recent
    from public.telegram_link_codes
   where user_id = p_user and created_at > now() - interval '10 minutes';
  if v_recent >= 6 then
    return json_build_object('error', 'Too many codes. Wait ten minutes and try again.');
  end if;

  -- one live code per person and username.
  update public.telegram_link_codes
     set status = 'expired', reason = 'replaced by a new code'
   where user_id = p_user
     and claimed_username = v_name
     and status in ('pending', 'opened');

  v_code := public.telegram_link_new_code();
  begin
    insert into public.telegram_link_codes
      (code, user_id, claimed_username, expires_at)
    values
      (v_code, p_user, v_name, now() + interval '10 minutes')
    returning id into v_id;
  exception when unique_violation then
    return json_build_object('error', 'Could not make a code. Try again.');
  end;

  return json_build_object(
    'success', true,
    'id', v_id,
    'code', v_code,
    'claimed_username', v_name,
    'expires_at', (select expires_at from public.telegram_link_codes where id = v_id)
  );
end;
$$;

revoke all on function public.telegram_link_create_code(uuid, text) from public, anon, authenticated;

-- Open a code with a Telegram account (server only, from the bot).
create or replace function public.telegram_link_open(
  p_code         text,
  p_tg_id        bigint,
  p_tg_username  text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.telegram_link_codes;
  v_name text;
begin
  select * into v_c from public.telegram_link_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;

  if v_c.id is null then
    return json_build_object('ok', false, 'error', 'This code is not valid. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false, 'error', 'This code was already used. Make a new one in MelaSeek.');
  end if;
  if v_c.status in ('failed', 'expired') then
    return json_build_object('ok', false, 'error', 'This code expired or was closed. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.telegram_link_codes set status = 'expired', reason = 'expired'
     where id = v_c.id;
    return json_build_object('ok', false, 'error', 'This code expired. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false,
      'error', 'This code is already open with another Telegram account. Make a new one in MelaSeek.');
  end if;

  update public.telegram_link_codes
     set status = 'opened',
         tg_user_id = coalesce(tg_user_id, p_tg_id),
         tg_username = coalesce(tg_username, nullif(trim(coalesce(p_tg_username, '')), '')),
         reason = null
   where id = v_c.id;

  select full_name into v_name from public.profiles where id = v_c.user_id limit 1;

  return json_build_object(
    'ok', true,
    'id', v_c.id,
    'claimed_username', v_c.claimed_username,
    'mela_name', coalesce(nullif(trim(v_name), ''), 'MelaSeek user')
  );
end;
$$;

revoke all on function public.telegram_link_open(text, bigint, text) from public, anon, authenticated;

-- Finish: verify the sender owns the claimed username, then link.
create or replace function public.telegram_link_finish(
  p_code         text,
  p_tg_id        bigint,
  p_tg_username  text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c  public.telegram_link_codes;
  v_link json;
  v_sender_username text := lower(trim(coalesce(p_tg_username, '')));
begin
  select * into v_c from public.telegram_link_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;

  if v_c.id is null then
    return json_build_object('ok', false, 'error', 'This code is not valid. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false, 'error', 'This code was already used. Make a new one in MelaSeek.');
  end if;
  if v_c.status in ('failed', 'expired') or v_c.expires_at < now() then
    update public.telegram_link_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false, 'error', 'This code expired or was closed. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false,
      'error', 'This code is open with another Telegram account. Make a new one in MelaSeek.');
  end if;

  -- The sender must be the account that owns the claimed username.
  if v_sender_username <> '' and v_sender_username <> lower(v_c.claimed_username) then
    update public.telegram_link_codes
       set status = 'failed',
           reason = 'Telegram username ' || v_sender_username || ' does not match ' || v_c.claimed_username,
           tg_user_id = p_tg_id,
           tg_username = p_tg_username
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'This Telegram account is @' || v_sender_username ||
               ', not @' || v_c.claimed_username || '. Open MelaSeek and try again with the right account.');
  end if;

  v_link := public.transfer_link_identity(v_c.user_id, 'telegram', p_tg_id::text,
    coalesce(nullif(trim(coalesce(p_tg_username, '')), ''), v_c.claimed_username));
  if (v_link ->> 'error') is not null then
    update public.telegram_link_codes
       set status = 'failed', reason = v_link ->> 'error', tg_user_id = p_tg_id, tg_username = p_tg_username
     where id = v_c.id;
    return json_build_object('ok', false, 'error', v_link ->> 'error');
  end if;

  update public.telegram_link_codes
     set status = 'used',
         tg_user_id = p_tg_id,
         tg_username = coalesce(nullif(trim(coalesce(p_tg_username, '')), ''), tg_username),
         reason = null,
         expires_at = expires_at
   where id = v_c.id;

  return json_build_object(
    'ok', true,
    'message', 'Telegram account linked. Go back to MelaSeek.'
  );
end;
$$;

revoke all on function public.telegram_link_finish(text, bigint, text) from public, anon, authenticated;

-- Status for the owner (polled by the app via the edge function).
create or replace function public.telegram_link_status_code(p_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c public.telegram_link_codes;
begin
  select * into v_c from public.telegram_link_codes where id = p_id;
  if v_c.id is null then
    return json_build_object('error', 'Code not found');
  end if;
  if v_c.expires_at < now() and v_c.status in ('pending', 'opened') then
    update public.telegram_link_codes set status = 'expired', reason = 'expired'
     where id = v_c.id;
    v_c.status := 'expired';
  end if;
  return json_build_object(
    'id', v_c.id,
    'status', v_c.status,
    'reason', v_c.reason,
    'expires_at', v_c.expires_at,
    'claimed_username', v_c.claimed_username,
    'tg_username', v_c.tg_username
  );
end;
$$;

revoke all on function public.telegram_link_status_code(uuid) from public, anon, authenticated;

-- Unlink the caller's Telegram account.
create or replace function public.telegram_unlink_self(p_user uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if p_user is null then
    return json_build_object('error', 'Please sign in');
  end if;
  delete from public.transfer_identity_links
   where user_id = p_user and provider = 'telegram';
  return json_build_object('success', true);
end;
$$;

revoke all on function public.telegram_unlink_self(uuid) from public, anon, authenticated;
grant execute on function public.telegram_unlink_self(uuid) to authenticated;
