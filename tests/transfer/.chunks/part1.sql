alter table public.transfer_offers
  add column if not exists asset_chat_id       bigint,
  add column if not exists asset_chat_title    text,
  add column if not exists verified_creator_id bigint,
  add column if not exists release_due_at      timestamptz,
  add column if not exists release_checked_at  timestamptz;

create table if not exists public.transfer_verify_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  user_id     uuid not null,
  role        text not null check (role in ('seller', 'buyer')),
  deal_id     uuid references public.deals(id) on delete cascade,
  asset_type  text not null,
  asset_ref   text not null,
  chat_id     bigint,
  chat_title  text,
  tg_user_id  bigint,
  status      text not null default 'pending'
              check (status in ('pending', 'opened', 'used', 'failed', 'expired')),
  reason      text,
  expires_at  timestamptz not null,
  opened_at   timestamptz,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists transfer_verify_codes_code_idx
  on public.transfer_verify_codes (code);

create index if not exists transfer_verify_codes_user_idx
  on public.transfer_verify_codes (user_id, created_at desc);

alter table public.transfer_verify_codes enable row level security;

revoke all on table public.transfer_verify_codes from public, anon, authenticated;

create or replace function public.transfer_new_code()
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

revoke all on function public.transfer_new_code() from public, anon, authenticated;

create or replace function public.transfer_create_verify_code(
  p_user       uuid,
  p_deal       uuid,
  p_role       text,
  p_asset_type text,
  p_asset_ref  text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_seller uuid;
  v_buyer  uuid;
  v_asset  text := lower(trim(coalesce(p_asset_type, '')));
  v_code   text;
  v_id     uuid;
  v_recent int;
  v_old    public.transfer_verify_codes;
begin
  if p_user is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if coalesce(p_role, '') not in ('seller', 'buyer') then
    return json_build_object('error', 'Say who is verifying');
  end if;
  if v_asset not in ('telegram_channel', 'telegram_group') then
    return json_build_object('error', 'Only Telegram channels and groups use a bot code');
  end if;
  if length(trim(coalesce(p_asset_ref, ''))) < 2 then
    return json_build_object('error', 'Add the channel link first');
  end if;
  if p_deal is not null then
    select seller_user, buyer_user into v_seller, v_buyer
      from public.transfer_offers where deal_id = p_deal;
    if v_seller is null then
      return json_build_object('error', 'This offer is not a verified transfer');
    end if;
    if p_role = 'seller' and v_seller <> p_user then
      return json_build_object('error', 'Only the seller can verify ownership');
    end if;
    if p_role = 'buyer' and v_buyer <> p_user then
      return json_build_object('error', 'Only the buyer can link the buyer account');
    end if;
  elsif p_role = 'buyer' then
    return json_build_object('error', 'A buyer code needs an offer');
  end if;
  select count(*) into v_recent
    from public.transfer_verify_codes
   where user_id = p_user and created_at > now() - interval '10 minutes';
  if v_recent >= 6 then
    return json_build_object('error', 'Too many codes. Wait ten minutes and try again.');
  end if;
  update public.transfer_verify_codes
     set status = 'expired', reason = 'replaced by a new code'
   where user_id = p_user
     and status in ('pending', 'opened')
     and role = p_role
     and deal_id is not distinct from p_deal;
  select * into v_old from public.transfer_verify_codes
   where user_id = p_user and status = 'expired' and reason = 'replaced by a new code'
   order by created_at desc limit 1;
  v_code := public.transfer_new_code();
  begin
    insert into public.transfer_verify_codes
      (code, user_id, role, deal_id, asset_type, asset_ref, chat_id, chat_title, expires_at)
    values
      (v_code, p_user, p_role, p_deal, v_asset, trim(p_asset_ref),
       coalesce(v_old.chat_id, null), coalesce(v_old.chat_title, null),
       now() + interval '10 minutes')
    returning id into v_id;
  exception when unique_violation then
    return json_build_object('error', 'Could not make a code. Try again.');
  end;
  return json_build_object(
    'success', true,
    'id', v_id,
    'code', v_code,
    'expires_at', (select expires_at from public.transfer_verify_codes where id = v_id)
  );
end;
$$;

revoke all on function public.transfer_create_verify_code(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function public.transfer_attach_verify_chat(
  p_id    uuid,
  p_chat  bigint,
  p_title text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.transfer_verify_codes
     set chat_id = p_chat, chat_title = p_title
   where id = p_id and status in ('pending', 'opened');
  return json_build_object('success', true);
end;
$$;

revoke all on function public.transfer_attach_verify_chat(uuid, bigint, text) from public, anon, authenticated;

create or replace function public.transfer_verify_open(
  p_code    text,
  p_tg_id   bigint
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c  public.transfer_verify_codes;
  v_name text;
  v_t  public.transfer_offers;
  v_seller_tg text;
begin
  select * into v_c from public.transfer_verify_codes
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
    update public.transfer_verify_codes set status = 'expired', reason = 'expired'
     where id = v_c.id;
    return json_build_object('ok', false, 'error', 'This code expired. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false,
      'error', 'This code is already open with another Telegram account. Make a new one in MelaSeek.');
  end if;
  update public.transfer_verify_codes
     set status = 'opened',
         tg_user_id = coalesce(tg_user_id, p_tg_id),
         opened_at = coalesce(opened_at, now())
   where id = v_c.id;
  select display_name into v_name from public.profiles where id = v_c.user_id limit 1;
  select * into v_t from public.transfer_offers where deal_id = v_c.deal_id;
  if v_t.id is not null and v_c.role = 'buyer' then
    select external_id into v_seller_tg from public.transfer_identity_links
     where user_id = v_t.seller_user and provider = 'telegram';
  end if;
  return json_build_object(
    'ok', true,
    'id', v_c.id,
    'role', v_c.role,
    'asset_type', v_c.asset_type,
    'asset_ref', v_c.asset_ref,
    'chat_id', coalesce(v_c.chat_id, v_t.asset_chat_id),
    'chat_title', coalesce(v_c.chat_title, v_t.asset_chat_title, v_c.asset_ref),
    'mela_name', coalesce(nullif(trim(v_name), ''), 'MelaSeek user'),
    'deal_id', v_c.deal_id,
    'seller_telegram_id', v_seller_tg,
    'expires_at', v_c.expires_at
  );
end;
$$;

revoke all on function public.transfer_verify_open(text, bigint) from public, anon, authenticated;

create or replace function public.transfer_verify_finish(
  p_code         text,
  p_tg_id        bigint,
  p_tg_username  text,
  p_creator_id   bigint,
  p_seller_admin boolean,
  p_chat_id      bigint,
  p_chat_title   text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c  public.transfer_verify_codes;
  v_t  public.transfer_offers;
  v_d  public.deals;
  v_link json;
  v_reason text;
begin
  select * into v_c from public.transfer_verify_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;
  if v_c.id is null then
    return json_build_object('ok', false, 'error', 'This code is not valid. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false, 'error', 'This code was already used. Make a new one in MelaSeek.');
  end if;
  if v_c.status in ('failed', 'expired') or v_c.expires_at < now() then
    update public.transfer_verify_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false, 'error', 'This code expired or was closed. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false,
      'error', 'This code is open with another Telegram account. Make a new one in MelaSeek.');
  end if;
  if p_creator_id is null then
    return json_build_object('ok', false,
      'error', 'MelaSeek cannot read the admins of this chat. Add @MelaSeek_verify_bot as an admin, then try again.');
  end if;
  if p_creator_id <> p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed',
           reason = 'Telegram account ' || p_tg_id || ' is not the creator (' || p_creator_id || ')',
           tg_user_id = coalesce(tg_user_id, p_tg_id)
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'This Telegram account is not the creator of the channel. Switch to the account that owns it, then make a new code in MelaSeek.');
  end if;
  if v_c.role = 'seller' and p_seller_admin is not false then
    null;
  end if;
  select * into v_t from public.transfer_offers where deal_id = v_c.deal_id;
  if v_t.id is not null then
    select * into v_d from public.deals where id = v_t.deal_id;
    if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired') then
      return json_build_object('ok', false, 'error', 'This offer is closed. Nothing was changed.');
    end if;
  end if;
  if v_c.role = 'buyer' and p_seller_admin is true then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'seller is still an administrator', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'The buyer is the creator, but the seller still has admin rights. Remove the seller first, then make a new code.');
  end if;
  v_link := public.transfer_link_identity(v_c.user_id, 'telegram', p_tg_id::text, p_tg_username);
  if (v_link ->> 'error') is not null then
    return json_build_object('ok', false, 'error', v_link ->> 'error');
  end if;
  update public.transfer_verify_codes
     set status = 'used', tg_user_id = p_tg_id, used_at = now(),
         chat_id = coalesce(p_chat_id, chat_id),
         chat_title = coalesce(p_chat_title, chat_title)
   where id = v_c.id;
  if v_t.id is not null then
    update public.transfer_offers
       set asset_chat_id = coalesce(p_chat_id, asset_chat_id),
           asset_chat_title = coalesce(p_chat_title, asset_chat_title),
           verified_creator_id = p_creator_id,
           updated_at = now()
     where deal_id = v_t.deal_id;
    if v_c.role = 'seller' then
      perform public.transfer_record_check(
        v_t.deal_id, 'ownership', true,
        jsonb_build_object(
          'reason', 'Telegram id ' || p_tg_id || ' is the creator of "' ||
                    coalesce(p_chat_title, v_c.asset_ref) || '".',
          'stage', 'ownership', 'via', 'bot_code', 'chat_id', p_chat_id),
        v_c.user_id);
    else
      perform public.transfer_record_check(
        v_t.deal_id, 'transfer', true,
        jsonb_build_object(
          'reason', 'Buyer (Telegram id ' || p_tg_id || ') is the creator of "' ||
                    coalesce(p_chat_title, v_c.asset_ref) || '" and the seller has no admin rights.',
          'stage', 'transfer', 'via', 'bot_code', 'chat_id', p_chat_id),
        v_c.user_id);
    end if;
  else
    v_reason := 'Telegram id ' || p_tg_id || ' is the creator of "' ||
                coalesce(p_chat_title, v_c.asset_ref) || '".';
    insert into public.transfer_prechecks
      (user_id, asset_type, asset_ref, method, passed, reason, asset_chat_id, asset_chat_title)
    values (v_c.user_id, v_c.asset_type, public.transfer_ref_norm(v_c.asset_ref),
            v_c.asset_type, true, v_reason, p_chat_id, p_chat_title);
  end if;
  return json_build_object(
    'ok', true,
    'role', v_c.role,
    'verified_id', p_tg_id,
    'chat_title', coalesce(p_chat_title, v_c.asset_ref),
    'message', case when v_c.role = 'seller'
      then 'Ownership verified. Go back to MelaSeek — the offer can be paid now.'
      else 'Buyer account verified. Go back to MelaSeek to finish the transfer.' end
  );
end;
$$;

revoke all on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text) from public, anon, authenticated;

create or replace function public.transfer_verify_status(p_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_c   public.transfer_verify_codes;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  select * into v_c from public.transfer_verify_codes where id = p_id;
  if v_c.id is null or v_c.user_id <> v_uid then
    return json_build_object('error', 'Code not found');
  end if;
  if v_c.status in ('pending', 'opened') and v_c.expires_at < now() then
    update public.transfer_verify_codes set status = 'expired', reason = 'expired'
     where id = v_c.id;
    v_c.status := 'expired';
  end if;
  return json_build_object(
    'id', v_c.id,
    'status', v_c.status,
    'reason', v_c.reason,
    'expires_at', v_c.expires_at,
    'chat_title', coalesce(v_c.chat_title, v_c.asset_ref),
    'role', v_c.role
  );
end;
$$;
