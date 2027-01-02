-- ============================================================================
-- Fix: the bot answered "This code is not valid" for a real, live code.
--
-- Cause: public.transfer_verify_open() read public.profiles.display_name.
-- That column does not exist (the profile table has full_name and username),
-- so PostgreSQL raised 42703 undefined_column. The whole function rolled back,
-- the code was never marked 'opened', and the bot got no data, so it printed
-- its generic "not valid" fallback. Logs show PostgREST error=42703 on every
-- open call.
--
-- Fixed here:
--   1. transfer_verify_open reads the real name columns.
--   2. It says exactly why a code failed: expired, already used, replaced,
--      cancelled or unknown.
--   3. A code is no longer replaced on every request. Reopening the panel, or
--      coming back from Telegram, returns the same live code.
--   4. transfer_verify_finish gives the same specific answers.
-- ============================================================================

-- 1. Open a code with a Telegram account (server only, from the bot) ----------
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
    return json_build_object('ok', false,
      'error', 'This code is not valid. Open MelaSeek and press “Verify with Telegram” again.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false,
      'error', 'This code was already used. Each code works one time. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'failed' then
    return json_build_object('ok', false,
      'error', 'This code was closed after a failed check. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'expired' then
    if v_c.reason = 'replaced by a new code' then
      return json_build_object('ok', false,
        'error', 'This code was replaced by a newer code. MelaSeek shows the newest code — use that one.');
    end if;
    if v_c.reason = 'draft cancelled' then
      return json_build_object('ok', false,
        'error', 'This code was cancelled in MelaSeek. Make a new one when you are ready.');
    end if;
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.transfer_verify_codes set status = 'expired', reason = 'expired'
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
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

  -- The profile table has full_name and username. It has no display_name.
  select coalesce(nullif(trim(full_name), ''), nullif(trim(username), ''))
    into v_name
    from public.profiles where id = v_c.user_id limit 1;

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
grant execute on function public.transfer_verify_open(text, bigint) to service_role;

-- 2. Create a code, and reuse the live one ------------------------------------
-- One live code per person, role, offer and channel. Asking again (a reload, a
-- return from Telegram, a second tap) returns the same code with the same
-- expiry instead of replacing it. A new code is made only when there is no
-- live one, or when the channel, offer or role changed.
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
  v_ref    text := trim(coalesce(p_asset_ref, ''));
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
  if length(v_ref) < 2 then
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

  -- Reuse the live code for the same person, role, offer and channel. Leaving
  -- the app and coming back must never replace a working code.
  select * into v_old
    from public.transfer_verify_codes
   where user_id = p_user
     and status in ('pending', 'opened')
     and expires_at > now()
     and role = p_role
     and deal_id is not distinct from p_deal
     and lower(trim(asset_ref)) = lower(v_ref)
   order by created_at desc
   limit 1;
  if v_old.id is not null then
    return json_build_object(
      'success', true,
      'id', v_old.id,
      'code', v_old.code,
      'expires_at', v_old.expires_at,
      'reused', true
    );
  end if;

  -- Six new codes in ten minutes is enough for anyone.
  select count(*) into v_recent
    from public.transfer_verify_codes
   where user_id = p_user and created_at > now() - interval '10 minutes';
  if v_recent >= 6 then
    return json_build_object('error', 'Too many codes. Wait ten minutes and try again.');
  end if;

  -- One live code per person, role and offer.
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
      (v_code, p_user, p_role, p_deal, v_asset, v_ref,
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
grant execute on function public.transfer_create_verify_code(uuid, uuid, text, text, text) to service_role;

-- 3. Finish a code: the same specific answers ---------------------------------
-- Only the opening checks changed; every rule (single use, 10 minutes, creator
-- id, reviewer window) stays as it was.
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
    return json_build_object('ok', false,
      'error', 'This code is not valid. Open MelaSeek and press “Verify with Telegram” again.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false,
      'error', 'This code was already used. Each code works one time. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'failed' then
    return json_build_object('ok', false,
      'error', 'This code was closed after a failed check. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'expired' then
    if v_c.reason = 'replaced by a new code' then
      return json_build_object('ok', false,
        'error', 'This code was replaced by a newer code. MelaSeek shows the newest code — use that one.');
    end if;
    if v_c.reason = 'draft cancelled' then
      return json_build_object('ok', false,
        'error', 'This code was cancelled in MelaSeek. Make a new one when you are ready.');
    end if;
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.transfer_verify_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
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

  -- Bind the numeric Telegram id to the MelaSeek user. Never the username.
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
    -- Offer composer: store the pass so create_transfer_offer() accepts it.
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
grant execute on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text) to service_role;
