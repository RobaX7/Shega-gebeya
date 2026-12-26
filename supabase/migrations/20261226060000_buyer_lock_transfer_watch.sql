-- ============================================================================
-- Buyer lock before payment, live owner/admin/bot watch, and safe payouts.
--
-- Problems fixed here
--   1. "Send offer" did nothing after ownership passed. The cause was the
--      one-live-offer guard: the same seller already had an unpaid offer for
--      the same channel, so the server returned
--      "This account is already in an open offer...". An unpaid offer that the
--      same seller created is now replaced. A funded offer is never replaced.
--   2. The buyer had no Telegram account locked to the deal before paying.
--      Now the buyer verifies first. getChatMember proves membership, and the
--      numeric Telegram id is written to the deal and cannot be changed.
--   3. Owner, admin and bot changes were not stored. Every change now writes a
--      row with the time and the person who did it.
--   4. A removed bot could still lead to a payout. Now a lost bot or a wrong
--      owner freezes the transfer for an admin. Money is never refunded or
--      paid automatically.
--   5. A backup watcher checks active paid deals every 15 seconds, one deal at
--      a time, so Telegram rate limits are respected.
-- ============================================================================

-- 1. Columns the buyer lock and the watcher need ------------------------------
alter table public.transfer_offers
  add column if not exists buyer_tg_username      text,
  add column if not exists buyer_tg_name          text,
  add column if not exists buyer_locked_at        timestamptz,
  add column if not exists buyer_creator_seen_at  timestamptz,
  add column if not exists bot_removed_at         timestamptz,
  add column if not exists bot_removed_by         bigint,
  add column if not exists bot_removed_action     text,
  add column if not exists last_watch_at          timestamptz,
  add column if not exists watch_failures         int not null default 0;

create index if not exists transfer_offers_watch_idx
  on public.transfer_offers (last_watch_at)
  where status not in ('released', 'refunded', 'cancelled', 'superseded');

-- 2. One append-only log for every owner, admin and bot change ----------------
create table if not exists public.transfer_chat_events (
  id               bigserial primary key,
  deal_id          uuid references public.deals(id) on delete set null,
  chat_id          bigint not null,
  chat_title       text,
  event            text not null,
  actor_tg_id      bigint,
  actor_username   text,
  actor_name       text,
  subject_tg_id    bigint,
  subject_username text,
  subject_name     text,
  old_status       text,
  new_status       text,
  raw              jsonb,
  created_at       timestamptz not null default now()
);

create index if not exists transfer_chat_events_chat_idx
  on public.transfer_chat_events (chat_id, created_at desc);
create index if not exists transfer_chat_events_deal_idx
  on public.transfer_chat_events (deal_id, created_at desc);

alter table public.transfer_chat_events enable row level security;
revoke all on table public.transfer_chat_events from public, anon, authenticated;

-- 3. Record a chat change and react to it (server only) -----------------------
-- Called by the bot webhook with the service role.
create or replace function public.transfer_apply_chat_event(
  p_event            text,
  p_chat_id          bigint,
  p_chat_title       text default null,
  p_actor_tg_id      bigint default null,
  p_actor_username   text default null,
  p_actor_name       text default null,
  p_subject_tg_id    bigint default null,
  p_subject_username text default null,
  p_subject_name     text default null,
  p_old_status       text default null,
  p_new_status       text default null,
  p_raw              jsonb default '{}'::jsonb
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t   public.transfer_offers;
  v_d   public.deals;
  v_s   public.transfer_settings;
  v_n   int := 0;
  v_review_hours int;
begin
  if p_chat_id is null then
    return json_build_object('success', true, 'applied', 0);
  end if;
  select * into v_s from public.transfer_settings where id = true;

  for v_t in
    select t.* from public.transfer_offers t
      join public.deals d on d.id = t.deal_id
     where t.asset_chat_id = p_chat_id
       and d.status::text in ('paid', 'delivered', 'disputed')
       and t.status not in ('released', 'refunded', 'cancelled', 'superseded')
     for update of t
  loop
    select * into v_d from public.deals where id = v_t.deal_id for update;
    insert into public.transfer_chat_events
      (deal_id, chat_id, chat_title, event, actor_tg_id, actor_username,
       actor_name, subject_tg_id, subject_username, subject_name,
       old_status, new_status, raw)
    values
      (v_t.deal_id, p_chat_id, p_chat_title, p_event, p_actor_tg_id,
       p_actor_username, p_actor_name, p_subject_tg_id, p_subject_username,
       p_subject_name, p_old_status, p_new_status, p_raw);

    -- The bot left or was removed. Never refund and never pay. Freeze.
    if p_event in ('bot_removed', 'bot_left', 'bot_access_lost') then
      if v_t.status <> 'held' then
        update public.transfer_offers
           set status = 'held',
               bot_removed_at = now(),
               bot_removed_by = p_actor_tg_id,
               bot_removed_action = coalesce(p_old_status, '?') || ' -> ' || coalesce(p_new_status, '?'),
               updated_at = now()
         where id = v_t.id;
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'bot_removed_frozen',
                jsonb_build_object('actor', p_actor_tg_id, 'actor_username', p_actor_username,
                                   'old', p_old_status, 'new', p_new_status,
                                   'reason', 'The bot lost access. Money stays in escrow for admin review.'));
        insert into public.notifications (user_id, title, body)
        values (v_d.seller_id, 'Transfer frozen — MelaSeek lost bot access',
                'The MelaSeek bot was removed from "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '". Money stays in escrow. MelaSeek support will review the account and the log. Do not pay or refund by hand.');
        insert into public.notifications (user_id, title, body)
        values (v_d.buyer_id, 'Transfer frozen — MelaSeek lost bot access',
                'The MelaSeek bot was removed from "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '". Money stays in escrow. MelaSeek support will check the live owner and the log. Nothing is refunded or paid automatically.');
      end if;
    end if;

    -- The locked buyer is now the creator. Record it for good, then start the
    -- normal review window. This is not a payout.
    if p_event = 'owner_changed'
       and p_new_status = 'creator'
       and p_subject_tg_id is not null
       and v_t.buyer_telegram_id is not null
       and p_subject_tg_id = v_t.buyer_telegram_id then
      if v_t.buyer_creator_seen_at is null then
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'buyer_locked_id_seen_as_creator',
                jsonb_build_object('buyer_telegram_id', p_subject_tg_id,
                                   'username', p_subject_username,
                                   'chat_id', p_chat_id,
                                   'at', now()));
        insert into public.notifications (user_id, title, body)
        values (v_d.buyer_id, 'Your account is now the owner',
                '"' || coalesce(p_chat_title, v_t.asset_ref) ||
                '" now belongs to your locked Telegram account. Check it. The review window continues.');
      end if;

      v_review_hours := case when v_t.risk = 'high'
                             then coalesce(v_s.high_risk_review_hours, 120)
                             else coalesce(v_s.review_hours, 24) end;
      update public.transfer_offers
         set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()),
             verified_creator_id = p_subject_tg_id,
             asset_chat_title = coalesce(p_chat_title, asset_chat_title),
             status = case when status in ('transfer_pending', 'ownership_verified')
                           then 'review_window' else status end,
             transfer_verified_at = case when status in ('transfer_pending', 'ownership_verified')
                                         then coalesce(transfer_verified_at, now()) else transfer_verified_at end,
             review_started_at = case when status in ('transfer_pending', 'ownership_verified')
                                      then coalesce(review_started_at, now()) else review_started_at end,
             review_deadline = case when status in ('transfer_pending', 'ownership_verified')
                                    then now() + make_interval(hours => v_review_hours) else review_deadline end,
             last_check = jsonb_build_object('reason', 'Live owner is the locked buyer Telegram id.',
                                             'stage', 'transfer', 'via', 'chat_member', 'at', now()),
             last_check_at = now(),
             updated_at = now()
       where id = v_t.id;

      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = v_t.deal_id;
      end if;
    end if;

    v_n := v_n + 1;
  end loop;

  -- Keep the event even when no paid deal matches, so the log is never lost.
  if v_n = 0 then
    insert into public.transfer_chat_events
      (chat_id, chat_title, event, actor_tg_id, actor_username, actor_name,
       subject_tg_id, subject_username, subject_name, old_status, new_status, raw)
    values
      (p_chat_id, p_chat_title, p_event, p_actor_tg_id, p_actor_username,
       p_actor_name, p_subject_tg_id, p_subject_username, p_subject_name,
       p_old_status, p_new_status, p_raw);
  end if;

  return json_build_object('success', true, 'applied', v_n);
end;
$$;

revoke all on function public.transfer_apply_chat_event(text,bigint,text,bigint,text,text,bigint,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.transfer_apply_chat_event(text,bigint,text,bigint,text,text,bigint,text,text,text,text,jsonb) to service_role;

-- 4. Lock the buyer's numeric Telegram id to one deal (server only) -----------
create or replace function public.transfer_lock_buyer(
  p_deal        uuid,
  p_buyer       uuid,
  p_tg_id       bigint,
  p_username    text,
  p_name        text,
  p_is_member   boolean,
  p_chat_id     bigint default null,
  p_chat_title  text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_seller_tg text;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'This offer is not a verified transfer');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d.id is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_t.method not in ('telegram_channel', 'telegram_group') then
    return json_build_object('error', 'This offer does not use the Telegram bot');
  end if;
  if v_t.buyer_user is distinct from p_buyer then
    return json_build_object('error', 'Only the buyer can verify the buyer account');
  end if;
  if v_d.status::text <> 'pending' then
    return json_build_object('error', 'The buyer account is locked before payment. This offer already moved on.');
  end if;
  if v_t.buyer_telegram_id is not null and v_t.buyer_telegram_id <> p_tg_id then
    return json_build_object('error', 'This deal is already locked to Telegram id ' ||
      v_t.buyer_telegram_id || '. The locked account cannot be changed.');
  end if;
  if p_is_member is not true then
    return json_build_object('error', 'Join the channel with this Telegram account first, then press Confirm again.');
  end if;

  update public.transfer_offers
     set buyer_telegram_id = p_tg_id,
         buyer_tg_username = nullif(trim(coalesce(p_username, '')), ''),
         buyer_tg_name = nullif(trim(coalesce(p_name, '')), ''),
         buyer_locked_at = coalesce(buyer_locked_at, now()),
         asset_chat_id = coalesce(p_chat_id, asset_chat_id),
         asset_chat_title = coalesce(p_chat_title, asset_chat_title),
         updated_at = now()
   where id = v_t.id;

  insert into public.transfer_audit (deal_id, actor_id, action, detail)
  values (p_deal, p_buyer, 'buyer_telegram_locked',
          jsonb_build_object('telegram_id', p_tg_id, 'username', p_username,
                             'name', p_name, 'chat_id', p_chat_id,
                             'locked_at', now()));

  insert into public.notifications (user_id, title, body)
  values (v_d.seller_id, 'Buyer Telegram account locked',
          'Transfer "' || v_t.asset_ref || '" to ' ||
          coalesce(nullif(trim(p_name), ''), 'the buyer') ||
          coalesce(' (@' || nullif(trim(p_username), '') || ')', '') ||
          ', Telegram id ' || p_tg_id || '. This exact account is locked to the deal.');
  insert into public.notifications (user_id, title, body)
  values (p_buyer, 'Your Telegram account is locked to this deal',
          'The seller must transfer "' || v_t.asset_ref || '" to this exact account: ' ||
          coalesce('@' || nullif(trim(p_username), ''), 'Telegram id ' || p_tg_id) ||
          '. You can pay now. This account cannot be changed later.');

  select external_id into v_seller_tg
    from public.transfer_identity_links
   where user_id = v_t.seller_user and provider = 'telegram';

  return json_build_object(
    'ok', true,
    'telegram_id', p_tg_id,
    'username', p_username,
    'name', p_name,
    'seller_telegram_id', v_seller_tg,
    'message', 'Buyer Telegram account locked. Pay into escrow now. The seller must transfer to this exact account.'
  );
end;
$$;

revoke all on function public.transfer_lock_buyer(uuid,uuid,bigint,text,text,boolean,bigint,text) from public, anon, authenticated;
grant execute on function public.transfer_lock_buyer(uuid,uuid,bigint,text,text,boolean,bigint,text) to service_role;

-- 5. Finish a bot code -------------------------------------------------------
-- Buyer before payment: getChatMember proves membership and the id is locked.
-- Seller or buyer after payment: the creator id must match, as before.
drop function if exists public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text);

create or replace function public.transfer_verify_finish(
  p_code         text,
  p_tg_id        bigint,
  p_tg_username  text,
  p_creator_id   bigint,
  p_seller_admin boolean,
  p_chat_id      bigint,
  p_chat_title   text,
  p_is_member    boolean default null,
  p_tg_name      text default null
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
  v_lock json;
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

  select * into v_t from public.transfer_offers where deal_id = v_c.deal_id;
  if v_t.id is not null then
    select * into v_d from public.deals where id = v_t.deal_id;
    if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired', 'superseded') then
      return json_build_object('ok', false, 'error', 'This offer is closed. Nothing was changed.');
    end if;
  end if;

  -- Buyer, before payment: membership is enough. The seller still owns it.
  if v_c.role = 'buyer' and v_t.id is not null and v_d.status::text = 'pending' then
    if p_is_member is not true then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'buyer is not a member of the chat', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false,
        'error', 'This Telegram account is not a member of the channel. Join the channel with this account, then press Confirm again.');
    end if;

    v_lock := public.transfer_lock_buyer(
      v_t.deal_id, v_c.user_id, p_tg_id, p_tg_username, p_tg_name,
      true, p_chat_id, p_chat_title);

    if (v_lock ->> 'error') is not null then
      update public.transfer_verify_codes
         set status = 'failed', reason = v_lock ->> 'error', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', v_lock ->> 'error');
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

    return json_build_object(
      'ok', true,
      'role', 'buyer',
      'locked', true,
      'verified_id', p_tg_id,
      'username', p_tg_username,
      'chat_title', coalesce(p_chat_title, v_c.asset_ref),
      'seller_telegram_id', v_lock ->> 'seller_telegram_id',
      'message', 'Buyer account locked. Pay into escrow. The seller must transfer to this exact Telegram account.'
    );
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

  -- After payment the hand-over must go to the account locked before payment.
  if v_c.role = 'buyer' and v_t.id is not null
     and v_t.buyer_telegram_id is not null and v_t.buyer_telegram_id <> p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'not the locked buyer Telegram account', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'Only the Telegram account locked before payment can complete this transfer. The deal is locked to id ' ||
               v_t.buyer_telegram_id || '.');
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
           seller_telegram_id = case when v_c.role = 'seller' then p_tg_id else seller_telegram_id end,
           buyer_telegram_id = case when v_c.role = 'buyer' then p_tg_id else buyer_telegram_id end,
           buyer_tg_username = case when v_c.role = 'buyer' then p_tg_username else buyer_tg_username end,
           buyer_tg_name = case when v_c.role = 'buyer' then p_tg_name else buyer_tg_name end,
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
      update public.transfer_offers
         set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now())
       where deal_id = v_t.deal_id;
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

revoke all on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) to service_role;

-- 6. Payment needs the buyer lock --------------------------------------------
create or replace function public.transfer_block_unverified_payment()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id and t.ownership_verified_at is null
    ) then
      raise exception 'Ownership is not verified yet. The seller must prove the account first.';
    end if;
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id
         and t.method in ('telegram_channel', 'telegram_group')
         and (t.buyer_locked_at is null or t.buyer_telegram_id is null)
    ) then
      raise exception 'Verify with Telegram before you pay. The buyer Telegram account must be locked to this deal.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_block_unverified_payment on public.deals;
create trigger transfer_block_unverified_payment
  before update on public.deals
  for each row execute function public.transfer_block_unverified_payment();

-- 7. accept_deal returns a clear error before any money moves ----------------
-- Same function as production with one extra guard after the pending check.
create or replace function public.accept_deal(p_deal_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_deal     public.deals;
  v_t        public.transfer_offers;
  v_payer    public.profiles;
  v_creator  uuid;
  v_payer_id uuid;
  v_payee_id uuid;
  v_order_id uuid;
  v_before   numeric;
  v_after    numeric;
  v_rows     int;
  v_title    text;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal_id for update;
  if v_deal is null then
    return json_build_object('error', 'Offer not found');
  end if;

  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;
  if v_uid <> v_deal.payer_id and v_uid <> v_deal.payee_id
     and v_deal.payer_id is not null and v_deal.payee_id is not null then
    return json_build_object('error', 'This is not your offer');
  end if;

  if v_deal.status::text = 'paid' then
    return json_build_object('success', true, 'already_paid', true,
                             'status', 'paid', 'order_id', v_deal.order_id,
                             'message', 'This offer is already funded');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'This offer is no longer pending');
  end if;

  -- The buyer's Telegram account must be locked before escrow takes money.
  select * into v_t from public.transfer_offers where deal_id = p_deal_id;
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group') then
    if v_t.buyer_user is distinct from v_uid then
      return json_build_object('error', 'Only the buyer can pay this offer');
    end if;
    if v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null then
      return json_build_object('error',
        'Verify with Telegram before you pay. Join the channel and press “Verify with Telegram”.');
    end if;
  end if;

  v_creator := coalesce(v_deal.created_by, v_deal.payee_id, v_deal.seller_id);
  if v_creator = v_uid then
    return json_build_object('error', 'The sender cannot accept their own offer');
  end if;

  if v_deal.expires_at is not null and v_deal.expires_at < now() then
    perform set_config('shega.deal_rpc', '1', true);
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where id = p_deal_id;
    return json_build_object('error', 'This offer expired. Ask for a new one.');
  end if;

  v_payer_id := coalesce(v_deal.payer_id, v_deal.buyer_id);
  v_payee_id := coalesce(v_deal.payee_id, v_deal.seller_id);
  if v_payer_id is null or v_payee_id is null or v_payer_id = v_payee_id then
    return json_build_object('error', 'This offer has no valid payer');
  end if;
  if coalesce(v_deal.amount, 0) <= 0 then
    return json_build_object('error', 'Invalid offer amount');
  end if;

  select * into v_payer from public.profiles where id = v_payer_id for update;
  if v_payer is null then
    return json_build_object('error', 'The payer account could not be found');
  end if;
  if coalesce(v_payer.balance, 0) < v_deal.amount then
    return json_build_object('error', 'The payer does not have enough balance yet');
  end if;

  v_before := coalesce(v_payer.balance, 0);
  v_title := coalesce(nullif(trim(v_deal.title), ''), 'your offer');

  perform set_config('shega.deal_rpc', '1', true);
  perform set_config('shega.wallet_rpc', '1', true);

  update public.profiles
     set balance = balance - v_deal.amount,
         locked_balance = coalesce(locked_balance, 0) + v_deal.amount,
         withdrawable_balance = least(coalesce(withdrawable_balance, 0),
                                      greatest(balance - v_deal.amount, 0))
   where id = v_payer_id
     and balance >= v_deal.amount;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'The payer does not have enough balance yet';
  end if;

  select coalesce(balance, 0) into v_after from public.profiles where id = v_payer_id;
  if v_after <> v_before - v_deal.amount then
    raise exception 'Wallet update was blocked — no funds were taken. Please try again. (code=WALLET_GUARD)';
  end if;

  begin
    insert into public.orders (user_id, status, total)
    values (v_payer_id, 'processing', v_deal.amount)
    returning id into v_order_id;

    insert into public.order_items (order_id, product_name, unit_price, quantity, status)
    values (v_order_id, v_title, v_deal.amount, 1, 'pending');
  exception when others then
    v_order_id := null;
  end;

  insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id)
  values (p_deal_id, v_deal.buyer_id, v_deal.seller_id, v_deal.amount, 'lock', v_uid);

  insert into public.wallet_transactions (user_id, amount, type, reason, order_id)
  values (v_payer_id, v_deal.amount, 'debit',
          'Escrow hold — deal ' || substr(p_deal_id::text, 1, 8), v_order_id);

  update public.deals
     set status = 'paid', order_id = v_order_id, updated_at = now()
   where id = p_deal_id;

  if v_deal.conversation_id is not null then
    update public.conversations set last_message_at = now() where id = v_deal.conversation_id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (v_payer_id,
          v_deal.amount::text || ' ETB held in escrow',
          'Your payment for "' || v_title || '" is held safely until delivery is confirmed.');

  insert into public.notifications (user_id, title, body)
  values (v_payee_id,
          'Offer accepted — funds held',
          v_deal.amount::text || ' ETB for "' || v_title || '" is now held in escrow.');

  return json_build_object(
    'success', true,
    'status', 'paid',
    'message', v_deal.amount::text || ' ETB locked in escrow',
    'order_id', v_order_id,
    'payer_id', v_payer_id,
    'payee_id', v_payee_id,
    'created_by', v_creator,
    'balance', v_after
  );
exception when unique_violation then
  return json_build_object('error', 'This offer has already been paid');
when others then
  if sqlerrm = 'The payer does not have enough balance yet' then
    return json_build_object('error', sqlerrm);
  end if;
  raise;
end;
$$;

-- 8. A bot warning before the hand-over starts -------------------------------
create or replace function public.transfer_start_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_s public.transfer_settings;
  v_t public.transfer_offers;
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    select * into v_s from public.transfer_settings where id = true;
    update public.transfer_offers
       set status = case when status = 'ownership_verified' then 'transfer_pending' else status end,
           transfer_deadline = coalesce(transfer_deadline,
             now() + make_interval(hours => coalesce(v_s.transfer_hours, 72))),
           updated_at = now()
     where deal_id = new.id
    returning * into v_t;

    if v_t.method in ('telegram_channel', 'telegram_group') then
      insert into public.notifications (user_id, title, body)
      values (new.seller_id, 'Do not remove @MelaSeek_verify_bot',
              'The money is in escrow. If the MelaSeek bot loses access to "' ||
              v_t.asset_ref || '", the transfer freezes for support review. Nobody is paid or refunded automatically.');
      insert into public.notifications (user_id, title, body)
      values (new.buyer_id, 'Keep @MelaSeek_verify_bot in the channel',
              'If the bot is removed, the transfer freezes for support review. The live owner and the log decide, not a claim.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_start_window on public.deals;
create trigger transfer_start_window
  after update on public.deals
  for each row execute function public.transfer_start_window();

-- 9. Backup watcher: which paid deals are due for a live check? ---------------
create or replace function public.transfer_watch_tick(p_limit int default 8)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_out json;
begin
  select coalesce(json_agg(row_to_json(x)), '[]'::json) into v_out
    from (
      select t.deal_id, t.asset_chat_id, t.asset_ref, t.method,
             t.asset_chat_title, t.buyer_telegram_id, t.seller_telegram_id
        from public.transfer_offers t
        join public.deals d on d.id = t.deal_id
       where t.method in ('telegram_channel', 'telegram_group')
         and d.status::text in ('paid', 'delivered')
         and t.status not in ('released', 'refunded', 'cancelled', 'superseded', 'held')
         and (t.last_watch_at is null or t.last_watch_at < now() - interval '15 seconds')
       order by t.last_watch_at nulls first
       limit greatest(1, least(coalesce(p_limit, 8), 20))
    ) x;
  return v_out;
end;
$$;

revoke all on function public.transfer_watch_tick(int) from public, anon, authenticated;
grant execute on function public.transfer_watch_tick(int) to service_role;

-- 10. Apply one live watch result --------------------------------------------
create or replace function public.transfer_watch_apply(
  p_deal             uuid,
  p_chat_id          bigint,
  p_chat_title       text,
  p_creator_id       bigint,
  p_bot_ok           boolean,
  p_creator_username text default null,
  p_creator_name     text default null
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
  v_status text;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'Transfer not found');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d.id is null then
    return json_build_object('error', 'Deal not found');
  end if;
  select * into v_s from public.transfer_settings where id = true;

  update public.transfer_offers
     set last_watch_at = now(),
         asset_chat_id = coalesce(p_chat_id, asset_chat_id),
         asset_chat_title = coalesce(p_chat_title, asset_chat_title),
         watch_failures = case when p_bot_ok then 0 else watch_failures + 1 end,
         updated_at = now()
   where id = v_t.id;

  if not p_bot_ok then
    if v_t.status <> 'held' then
      update public.transfer_offers
         set status = 'held',
             bot_removed_at = coalesce(bot_removed_at, now()),
             bot_removed_action = 'backup watch could not read the chat as admin',
             updated_at = now()
       where id = v_t.id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'bot_access_lost_frozen',
              jsonb_build_object('chat_id', p_chat_id, 'reason', 'backup watch: bot is not an admin or chat is gone'));
      insert into public.notifications (user_id, title, body)
      values (v_d.seller_id, 'Transfer frozen — MelaSeek lost bot access',
              'The backup check could not read "' || v_t.asset_ref ||
              '". Money stays in escrow for support review. Nothing is paid or refunded automatically.');
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Transfer frozen — MelaSeek lost bot access',
              'The backup check could not read "' || v_t.asset_ref ||
              '". MelaSeek support will check the live owner and the log. Nothing is paid or refunded automatically.');
    end if;
    return json_build_object('success', true, 'status', 'held', 'reason', 'bot cannot read the chat');
  end if;

  if p_creator_id is not null
     and v_t.buyer_telegram_id is not null
     and p_creator_id = v_t.buyer_telegram_id then
    if v_t.buyer_creator_seen_at is null then
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'buyer_locked_id_seen_as_creator',
              jsonb_build_object('buyer_telegram_id', p_creator_id,
                                 'username', p_creator_username,
                                 'chat_id', p_chat_id, 'at', now()));
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Your account is now the owner',
              '"' || v_t.asset_ref || '" now belongs to your locked Telegram account. The review window continues.');
    end if;

    v_review_hours := case when v_t.risk = 'high'
                           then coalesce(v_s.high_risk_review_hours, 120)
                           else coalesce(v_s.review_hours, 24) end;
    update public.transfer_offers
       set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()),
           verified_creator_id = p_creator_id,
           status = case when status in ('transfer_pending', 'ownership_verified')
                         then 'review_window' else status end,
           transfer_verified_at = case when status in ('transfer_pending', 'ownership_verified')
                                       then coalesce(transfer_verified_at, now()) else transfer_verified_at end,
           review_started_at = case when status in ('transfer_pending', 'ownership_verified')
                                    then coalesce(review_started_at, now()) else review_started_at end,
           review_deadline = case when status in ('transfer_pending', 'ownership_verified')
                                  then now() + make_interval(hours => v_review_hours) else review_deadline end,
           last_check = jsonb_build_object('reason', 'Backup watch: locked buyer is the live creator.',
                                           'stage', 'transfer', 'via', 'watch', 'at', now()),
           last_check_at = now(),
           updated_at = now()
     where id = v_t.id;

    if v_d.status::text = 'paid' then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
       where id = p_deal;
    end if;
  end if;

  select status into v_status from public.transfer_offers where id = v_t.id;
  return json_build_object('success', true, 'status', v_status,
                           'buyer_is_creator', p_creator_id is not null and p_creator_id = v_t.buyer_telegram_id);
end;
$$;

revoke all on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) from public, anon, authenticated;
grant execute on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) to service_role;

-- 11. One unpaid duplicate is replaced, a funded one is never touched ---------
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
  v_dup_deal public.deals;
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
  select * into v_dup
    from public.transfer_offers t
   where t.seller_user = v_seller
     and t.asset_type = v_asset
     and t.status not in ('released', 'refunded', 'cancelled', 'ownership_expired', 'superseded')
     and (
       public.transfer_ref_norm(t.asset_ref) = public.transfer_ref_norm(p_asset_ref)
       or (v_pc.asset_chat_id is not null and t.asset_chat_id = v_pc.asset_chat_id)
     )
   order by t.created_at desc
   limit 1;

  if v_dup.id is not null then
    select * into v_dup_deal from public.deals where id = v_dup.deal_id for update;
    -- The seller replacing their own unpaid offer is not an error: the old
    -- offer is closed, then the new one is sent. A funded offer is untouched.
    if v_sender_sells and v_dup.created_by = v_uid
       and v_dup_deal.status::text in ('pending', 'superseded') then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'superseded', superseded_by = v_deal.id,
             closed_at = now(), updated_at = now()
       where id = v_dup.deal_id and status::text = 'pending';
      update public.transfer_offers
         set status = 'superseded', updated_at = now()
       where id = v_dup.id;
      insert into public.transfer_audit (deal_id, actor_id, action, detail)
      values (v_dup.deal_id, v_uid, 'superseded_by_new_offer',
              jsonb_build_object('new_deal_id', v_deal.id, 'asset_ref', trim(p_asset_ref)));
    else
      perform set_config('shega.deal_rpc', '1', true);
      delete from public.deals where id = v_deal.id;
      return json_build_object('error',
        'This account is already in an open offer that cannot be replaced. Finish or cancel that offer first.');
    end if;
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
            'The seller proved ownership of "' || trim(p_asset_ref) || '". Join the channel, verify with Telegram, then pay into escrow.');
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

-- 12. A superseded deal also closes its transfer row -------------------------
-- create_deal_offer() supersedes the chat's old pending deal before the new
-- transfer row is written. Without this branch the old transfer stayed live
-- and blocked the new offer with "already in an open offer".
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
    elsif new.status::text = 'superseded' then
      update public.transfer_offers set status = 'superseded', updated_at = now()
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
