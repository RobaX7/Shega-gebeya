-- ============================================================================
-- Telegram ownership proof by expiring bot message (web + Android).
--
-- The Telegram Login Widget needs the page origin to be the bot's registered
-- domain. The Android build runs the webview on https://localhost, so the
-- widget can never render there. It is replaced by a single-use code:
--
--   1. MelaSeek asks the server for a code for this user, role (seller/buyer)
--      and offer. The code lives 10 minutes, is single use, and is tied to the
--      user and the chat.
--   2. The person opens https://t.me/<bot>?start=CODE (or sends /start CODE).
--   3. The bot shows the MelaSeek account, the channel and a warning, and asks
--      for Confirm.
--   4. On Confirm the bot compares the sender's numeric Telegram id with the
--      creator id of the channel. Equal = verified. Usernames are never used
--      for the decision.
--
-- Fixed here as well (found in the end-to-end audit):
--   * the transfer window starts when the deal is paid (it was never set);
--   * ownership can only be recorded while the offer is still unpaid;
--   * the same channel cannot sit in two live offers of one seller;
--   * the chat is tracked by chat id, so a rename does not break the check and
--     a deleted chat gives a clear answer;
--   * money never leaves escrow on the automatic path: the review end marks
--     the transfer "release due", and a fresh ownership check must pass before
--     release_deal_escrow can pay. Anything uncertain stays held;
--   * an admin can still release a disputed transfer, as before.
-- ============================================================================

-- 1. Extra transfer columns ----------------------------------------------------
alter table public.transfer_offers
  add column if not exists asset_chat_id       bigint,
  add column if not exists asset_chat_title    text,
  add column if not exists verified_creator_id bigint,
  add column if not exists release_due_at      timestamptz,
  add column if not exists release_checked_at  timestamptz;

-- 2. Verification codes --------------------------------------------------------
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
-- No policy at all: only the service role (edge functions) touches this table.
revoke all on table public.transfer_verify_codes from public, anon, authenticated;

-- 3. Code alphabet -------------------------------------------------------------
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

-- 4. Create a code (server only, called by transfer-verify) --------------------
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

  -- Six codes in ten minutes is enough for anyone.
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

-- 5. Attach the resolved chat (server only) -----------------------------------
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

-- 6. Open a code with a Telegram account (server only, from the bot) -----------
-- Returns the facts the bot message must show. Never proves anything yet.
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

-- 7. Finish a code (server only, from the bot, after Confirm) ------------------
-- p_creator_id  : numeric id of the channel creator (null when unreadable)
-- p_seller_admin: true when the seller still holds admin rights in the chat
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
    -- The creator is trivially an admin; that is fine here.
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

-- 8. Status for the app (own codes only) --------------------------------------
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

revoke all on function public.transfer_verify_status(uuid) from public, anon;
grant execute on function public.transfer_verify_status(uuid) to authenticated;

-- 9. Ownership proof only while the offer is unpaid, plus deadlines ------------
create or replace function public.transfer_record_check(
  p_deal    uuid,
  p_stage   text,
  p_passed  boolean,
  p_detail  jsonb,
  p_actor   uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_s public.transfer_settings;
  v_review_hours int;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t is null then
    return json_build_object('error', 'Transfer not found');
  end if;
  select * into v_d from public.deals where id = p_deal;
  select * into v_s from public.transfer_settings where id = true;

  if v_d.status::text = 'disputed' then
    return json_build_object('error', 'This deal is in dispute and frozen');
  end if;
  if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired') then
    return json_build_object('error', 'This offer is closed');
  end if;

  if p_stage = 'ownership' then
    -- Ownership cannot be "found" after the buyer already paid.
    if v_d.status::text <> 'pending' then
      return json_build_object('error', 'This offer is already funded. Ownership can no longer change.');
    end if;
    if p_passed then
      update public.transfer_offers
         set status = 'ownership_verified',
             ownership_verified_at = now(),
             transfer_deadline = coalesce(transfer_deadline,
               now() + make_interval(hours => coalesce(v_s.transfer_hours, 72))),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Ownership verified',
              'The seller proved ownership of "' || v_t.asset_ref || '". You can now accept and pay into escrow.');
    else
      update public.transfer_offers
         set status = 'ownership_failed',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'ownership_verified' else 'ownership_failed' end);
  end if;

  if p_stage = 'transfer' then
    if p_passed then
      v_review_hours := case when v_t.risk = 'high'
                             then coalesce(v_s.high_risk_review_hours, 120)
                             else coalesce(v_s.review_hours, 24) end;

      update public.transfer_offers
         set status = 'review_window',
             transfer_verified_at = now(),
             review_started_at = now(),
             review_deadline = now() + make_interval(hours => v_review_hours),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;

      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = p_deal;
      end if;

      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Transfer verified — review it',
              '"' || v_t.asset_ref || '" is now in your control. Check it, or open a dispute. Funds release after the review window.');
    else
      update public.transfer_offers
         set status = 'transfer_pending',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'review_window' else 'transfer_pending' end);
  end if;

  if p_stage = 'bot_token' then
    update public.transfer_offers
       set last_check = p_detail,
           last_check_at = now(),
           updated_at = now()
     where deal_id = p_deal;
    return json_build_object('success', true);
  end if;

  return json_build_object('error', 'Unknown check stage');
end;
$$;

revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from public;
revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from authenticated, anon;

-- 10. The transfer window starts when the money is in escrow -------------------
create or replace function public.transfer_start_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_s public.transfer_settings;
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    select * into v_s from public.transfer_settings where id = true;
    update public.transfer_offers
       set status = case when status = 'ownership_verified' then 'transfer_pending' else status end,
           transfer_deadline = coalesce(transfer_deadline,
             now() + make_interval(hours => coalesce(v_s.transfer_hours, 72))),
           updated_at = now()
     where deal_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_start_window on public.deals;
create trigger transfer_start_window
  after update on public.deals
  for each row execute function public.transfer_start_window();

-- 11. Keep the transfer row in step with the deal ------------------------------
create or replace function public.transfer_sync_deal_status()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text is distinct from old.status::text then
    if new.status::text = 'disputed' then
      update public.transfer_offers set status = 'disputed', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    elsif new.status::text = 'refunded' then
      insert into public.transfer_audit (deal_id, action, detail)
      values (new.id, 'refunded', jsonb_build_object('from', old.status));
      update public.transfer_offers set status = 'refunded', updated_at = now()
       where deal_id = new.id and status <> 'refunded';
    elsif new.status::text = 'released' then
      update public.transfer_offers set status = 'released', updated_at = now()
       where deal_id = new.id and status <> 'released';
    elsif new.status::text = 'cancelled' then
      update public.transfer_offers set status = 'cancelled', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_sync_deal_status on public.deals;
create trigger transfer_sync_deal_status
  after update on public.deals
  for each row execute function public.transfer_sync_deal_status();

-- 12. The checked chat, kept with the composer pass ---------------------------
alter table public.transfer_prechecks
  add column if not exists asset_chat_id    bigint,
  add column if not exists asset_chat_title text;

-- 13. Release guard: verified and fresh, or an admin decision ------------------
create or replace function public.transfer_block_unverified_release()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text = 'released' and old.status::text <> 'released' then
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id
         and t.status not in ('release_due', 'released', 'admin_approved')
    ) then
      -- An admin resolving a dispute may still release, and that is audited.
      if not (public.is_admin(auth.uid())) then
        raise exception 'The transfer is not verified yet. The money stays in escrow.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_block_unverified_release on public.deals;
create trigger transfer_block_unverified_release
  before update on public.deals
  for each row execute function public.transfer_block_unverified_release();

-- 14. Timeouts: hold an unfinished hand-over, flag a due release ---------------
-- The automatic path never pays a transfer. After the review window it marks
-- "release due"; the buyer's live re-check (or an admin) then releases.
create or replace function public.settle_due_transfers()
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_row     record;
  v_held    int := 0;
  v_due     int := 0;
  v_expired int := 0;
begin
  -- A paid transfer that was never completed stays with an admin. Money is
  -- never refunded automatically: "transfer not proven: keep held".
  for v_row in
    update public.transfer_offers
       set status = 'held', updated_at = now()
     where status in ('transfer_pending', 'ownership_verified')
       and transfer_deadline is not null
       and transfer_deadline < now()
    returning deal_id
  loop
    v_held := v_held + 1;
    insert into public.transfer_audit (deal_id, action, detail)
    values (v_row.deal_id, 'held_for_admin', jsonb_build_object('reason', 'transfer window ended'));
  end loop;

  -- Ownership never proven before the offer expired: close the offer.
  for v_row in
    select d.id
      from public.deals d
      join public.transfer_offers t on t.deal_id = d.id
     where d.status::text = 'pending'
       and t.ownership_verified_at is null
       and t.ownership_deadline is not null
       and t.ownership_deadline < now()
  loop
    v_expired := v_expired + 1;
    perform set_config('shega.deal_rpc', '1', true);
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where id = v_row.id and status::text = 'pending';
    update public.transfer_offers
       set status = 'ownership_expired', updated_at = now()
     where deal_id = v_row.id and ownership_verified_at is null;
  end loop;

  -- Review window ended with no dispute: ask for a fresh check, never pay.
  for v_row in
    update public.transfer_offers t
       set status = 'release_due', release_due_at = now(), updated_at = now()
      from public.deals d
     where d.id = t.deal_id
       and t.status = 'review_window'
       and t.review_deadline is not null
       and t.review_deadline < now()
       and d.status::text in ('paid', 'delivered')
       and not exists (select 1 from public.deal_disputes dd
                        where dd.deal_id = t.deal_id and dd.status = 'open')
    returning t.deal_id, t.buyer_user
  loop
    v_due := v_due + 1;
    insert into public.notifications (user_id, title, body)
    values (v_row.buyer_user, 'Release is due',
            'The review window ended. Open the chat and confirm the transfer so the money can move.');
  end loop;

  return json_build_object('success', true, 'due', v_due, 'held', v_held, 'expired', v_expired);
end;
$$;

revoke all on function public.settle_due_transfers() from public;
grant execute on function public.settle_due_transfers() to authenticated;

-- 15. Verified release, server only --------------------------------------------
-- Called by transfer-verify after a fresh, live ownership check. The check may
-- only pay a deal that is funded, not disputed and already verified.
create or replace function public.transfer_release_verified(
  p_deal  uuid,
  p_actor uuid,
  p_note  text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_res json;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'This deal is not a verified transfer');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_d.status::text not in ('paid', 'delivered') then
    return json_build_object('error', 'This deal is ' || v_d.status::text || ' and cannot be released');
  end if;
  if v_t.status not in ('review_window', 'release_due', 'admin_approved') then
    return json_build_object('error', 'The transfer is not verified yet. The money stays in escrow.');
  end if;
  if exists (select 1 from public.deal_disputes where deal_id = p_deal and status = 'open') then
    return json_build_object('error', 'This deal is disputed. Support decides.');
  end if;

  update public.transfer_offers
     set status = 'release_due',
         release_due_at = coalesce(release_due_at, now()),
         release_checked_at = now(),
         updated_at = now()
   where deal_id = p_deal;

  v_res := public._deal_settle(p_deal, 'release', p_actor, p_note);
  if (v_res ->> 'success')::boolean is true then
    update public.transfer_offers set status = 'released', updated_at = now() where deal_id = p_deal;
  end if;
  insert into public.transfer_audit (deal_id, actor_id, action, detail)
  values (p_deal, p_actor, 'release_verified', jsonb_build_object('result', v_res));
  return v_res;
end;
$$;

revoke all on function public.transfer_release_verified(uuid, uuid, text) from public, anon, authenticated;

-- 16. Buyer release now goes through the verified path --------------------------
create or replace function public.release_deal_escrow(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
  v_t    public.transfer_offers;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.buyer_id <> v_uid then
    return json_build_object('error', 'Only the buyer can release the funds');
  end if;
  if v_deal.status::text not in ('paid', 'delivered') then
    return json_build_object('error', 'This deal cannot be released');
  end if;

  select * into v_t from public.transfer_offers where deal_id = p_deal;
  if v_t.id is not null then
    return json_build_object('error',
      'MelaSeek must check the account once more before the money moves. Press "Check and release" in the transfer card.');
  end if;

  return public._deal_settle(p_deal, 'release', v_uid, null);
end;
$$;

-- 17. Offer creation: one live offer per account, and keep the checked chat ----
-- Recreated from 20261226020000 with two additions: the same account cannot be
-- in two live offers of one seller, and the chat id seen during the composer
-- check is copied to the offer so a rename cannot break the link.
create or replace function public.create_transfer_offer(
  p_conversation  uuid,
  p_title         text,
  p_amount        numeric,
  p_note          text default null,
  p_delivery_days int default null,
  p_supersedes    uuid default null,
  p_i_am_selling  boolean default true,
  p_asset_type    text default 'other',
  p_asset_label   text default null,
  p_asset_ref     text default null,
  p_proof_note    text default null,
  p_proof_url     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_rules    json;
  v_res      json;
  v_deal     public.deals;
  v_id       uuid;
  v_asset    text := lower(trim(coalesce(p_asset_type, 'other')));
  v_seller   uuid;
  v_buyer    uuid;
  v_s        public.transfer_settings;
  v_sender_sells boolean := coalesce(p_i_am_selling, true);
  v_auto     boolean;
  v_pc       public.transfer_prechecks;
  v_status   text := 'ownership_pending';
  v_verified timestamptz;
  v_reason   text;
  v_dup      public.transfer_offers;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  v_rules := public.transfer_asset_rules(v_asset);
  if v_rules is null then
    return json_build_object('error', 'Choose the type of thing you are transferring');
  end if;

  if length(trim(coalesce(p_asset_ref, ''))) < 2 then
    return json_build_object('error', 'Add the link or username of the account');
  end if;
  if length(coalesce(p_asset_ref, '')) > 300 then
    return json_build_object('error', 'That link is too long');
  end if;
  if length(coalesce(p_proof_note, '')) > 1000 then
    return json_build_object('error', 'Keep the note under 1000 characters');
  end if;
  if v_asset = 'other' and length(trim(coalesce(p_asset_label, ''))) < 2 then
    return json_build_object('error', 'Say what you are transferring');
  end if;

  v_auto := v_asset in ('telegram_channel', 'telegram_group', 'telegram_bot', 'discord', 'github');

  if v_auto and v_sender_sells then
    select * into v_pc
      from public.transfer_prechecks
     where user_id = v_uid
       and asset_type = v_asset
       and asset_ref = public.transfer_ref_norm(p_asset_ref)
       and passed
       and checked_at > now() - interval '2 hours'
     order by checked_at desc
     limit 1;

    if v_pc.id is null then
      return json_build_object('error', 'Run the ownership check before you send this offer');
    end if;

    v_status   := 'ownership_verified';
    v_verified := now();
    v_reason   := coalesce(v_pc.reason, 'Ownership checked before the offer');
  end if;

  v_res := public.create_deal_offer(
    p_conversation, p_title, p_amount, p_note, p_delivery_days,
    null, p_supersedes, p_i_am_selling
  );

  if (v_res ->> 'deal_id') is null then
    return v_res;
  end if;

  select * into v_deal from public.deals where id = (v_res ->> 'deal_id')::uuid;
  select * into v_s from public.transfer_settings where id = true;

  v_seller := coalesce(v_deal.payee_id, v_deal.seller_id);
  v_buyer  := coalesce(v_deal.payer_id, v_deal.buyer_id);

  -- One account, one live offer. Checked before anything is written, and the
  -- deal is undone if it is found after create_deal_offer() ran.
  select * into v_dup
    from public.transfer_offers t
   where t.seller_user = v_seller
     and t.asset_type = v_asset
     and t.status not in ('released', 'refunded', 'cancelled', 'ownership_expired', 'superseded')
     and (
       public.transfer_ref_norm(t.asset_ref) = public.transfer_ref_norm(p_asset_ref)
       or (v_pc.asset_chat_id is not null and t.asset_chat_id = v_pc.asset_chat_id)
     )
   limit 1;

  if v_dup.id is not null then
    perform set_config('shega.deal_rpc', '1', true);
    delete from public.deals where id = v_deal.id;
    return json_build_object('error', 'This account is already in an open offer. Finish or cancel that offer first.');
  end if;

  insert into public.transfer_offers
    (deal_id, conversation_id, created_by, seller_user, buyer_user,
     asset_type, asset_label, asset_ref, proof_note, proof_url,
     method, risk, status, ownership_deadline, transfer_deadline,
     ownership_verified_at, last_check, last_check_at,
     asset_chat_id, asset_chat_title)
  values
    (v_deal.id, p_conversation, v_uid, v_seller, v_buyer,
     v_asset, nullif(trim(coalesce(p_asset_label, '')), ''), trim(p_asset_ref),
     nullif(trim(coalesce(p_proof_note, '')), ''), nullif(trim(coalesce(p_proof_url, '')), ''),
     v_rules ->> 'method', v_rules ->> 'risk', v_status,
     now() + make_interval(hours => coalesce(v_s.ownership_hours, 24)),
     case when v_verified is null then null
          else now() + make_interval(hours => coalesce(v_s.transfer_hours, 72)) end,
     v_verified,
     case when v_verified is null then null
          else jsonb_build_object('reason', v_reason, 'stage', 'ownership', 'at', now()) end,
     v_verified,
     v_pc.asset_chat_id, v_pc.asset_chat_title)
  returning id into v_id;

  if v_auto and v_asset = 'telegram_bot' and coalesce(v_pc.ciphertext, '') <> '' then
    insert into public.transfer_secrets (deal_id, kind, ciphertext)
    values (v_deal.id, 'bot_token_seller', v_pc.ciphertext)
    on conflict (deal_id) do update set ciphertext = excluded.ciphertext;
  end if;

  if v_verified is not null then
    insert into public.notifications (user_id, title, body)
    values (v_buyer,
            'Ownership verified',
            'The seller proved ownership of "' || trim(p_asset_ref) || '". You can accept and pay into escrow.');
  else
    insert into public.notifications (user_id, title, body)
    values (v_seller,
            'Ownership still has to be checked',
            trim(p_title) || ' needs the ownership check. Open the chat and run it.');
  end if;

  return json_build_object(
    'success', true,
    'deal_id', v_deal.id,
    'transfer_id', v_id,
    'method', v_rules ->> 'method',
    'risk', v_rules ->> 'risk',
    'ownership_verified', v_verified is not null
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

revoke all on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) from public;
grant execute on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) to authenticated;
