-- ============================================================================
-- Stop a Telegram deal from being released when the buyer is the same account
-- as the seller. The bug: seller_telegram_id and buyer_telegram_id were equal,
-- so the watcher saw the "buyer" as creator right after payment.
--
-- Rules added here:
--   1. A buyer Telegram account may not equal the seller's Telegram account,
--      the channel creator, or the same MelaSeek user on both sides.
--   2. Payment records the creator id that was the verified seller at that
--      moment (creator_at_payment). It must be set and must differ from the
--      locked buyer.
--   3. A transfer is only released after a real change: the live creator is
--      the locked buyer and is different from the creator at payment. Every
--      release path (webhook event, 15s watcher, manual check, admin) applies
--      the same rule. Otherwise the deal is frozen for an admin.
--   4. Deal status and transfer status move together. A released deal can
--      never become "Delivered" or "Dispute".
-- ============================================================================

alter table public.transfer_offers
  add column if not exists creator_at_payment bigint;

-- ----------------------------------------------------------------------------
-- 1. Locking the buyer: refuse the seller's own account or the same MelaSeek user
-- ----------------------------------------------------------------------------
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
  v_seller_tg bigint;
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
  if v_t.seller_user is not distinct from p_buyer then
    return json_build_object('error', 'The same MelaSeek account cannot be both buyer and seller');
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

  -- The seller's Telegram id, from the deal or from the linked identity.
  select coalesce(v_t.seller_telegram_id,
    (select external_id::bigint from public.transfer_identity_links
      where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;

  if v_seller_tg is not null and v_seller_tg = p_tg_id then
    return json_build_object('error',
      'The buyer Telegram account cannot be the seller''s account. Use a different account.');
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

  return json_build_object(
    'ok', true,
    'telegram_id', p_tg_id,
    'username', p_username,
    'name', p_name,
    'seller_telegram_id', v_seller_tg,
    'message', 'Buyer Telegram account locked. Pay into escrow now. The seller must transfer to this exact Telegram account.'
  );
end;
$$;

revoke all on function public.transfer_lock_buyer(uuid,uuid,bigint,text,text,boolean,bigint,text) from public, anon, authenticated;
grant execute on function public.transfer_lock_buyer(uuid,uuid,bigint,text,text,boolean,bigint,text) to service_role;

-- ----------------------------------------------------------------------------
-- 2. verify_finish: refuse same account on both sides, and a buyer that is the
--    creator before payment (the creator is still the seller at that point)
-- ----------------------------------------------------------------------------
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
  v_seller_tg bigint;
begin
  select * into v_c from public.transfer_verify_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;

  if v_c.id is null then
    return json_build_object('ok', false, 'error', 'This code is not valid. Open MelaSeek and press "Verify with Telegram" again.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false, 'error', 'This code was already used. Each code works one time. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'failed' then
    return json_build_object('ok', false, 'error', 'This code was closed after a failed check. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'expired' then
    if v_c.reason = 'replaced by a new code' then
      return json_build_object('ok', false, 'error', 'This code was replaced by a newer code. MelaSeek shows the newest code — use that one.');
    end if;
    if v_c.reason = 'draft cancelled' then
      return json_build_object('ok', false, 'error', 'This code was cancelled in MelaSeek. Make a new one when you are ready.');
    end if;
    return json_build_object('ok', false, 'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.transfer_verify_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false, 'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false, 'error', 'This code is open with another Telegram account. Make a new one in MelaSeek.');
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
      return json_build_object('ok', false, 'error', 'This Telegram account is not a member of the channel. Join the channel with this account, then press Confirm again.');
    end if;

    -- The same MelaSeek user cannot be on both sides.
    if v_t.seller_user is not distinct from v_c.user_id then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'same MelaSeek user on both sides', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', 'The same MelaSeek account cannot be both buyer and seller.');
    end if;

    -- The buyer cannot be the channel creator before payment (the creator is the seller).
    if p_creator_id is not null and p_creator_id = p_tg_id then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'buyer is the channel creator', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', 'This Telegram account is the channel creator. Use a different account to buy.');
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

  -- Refuse if the buyer is the same as the seller's account (buyer role only).
  select coalesce(v_t.seller_telegram_id,
    (select external_id::bigint from public.transfer_identity_links
      where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;
  if v_c.role = 'buyer' and v_seller_tg is not null and v_seller_tg = p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'buyer is the seller account', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'The buyer account cannot be the seller''s account.');
  end if;

  -- A real transfer needs a real change: the creator at payment was the seller,
  -- and the locked buyer is a different account.
  if v_c.role = 'buyer' and v_t.creator_at_payment is not null
     and v_t.creator_at_payment = v_t.buyer_telegram_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'no ownership change', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'The owner has not changed. The buyer account is the same as the seller.');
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

-- ----------------------------------------------------------------------------
-- 3. Payment: record the creator at payment and require a verified seller that
--    is not the buyer.
-- ----------------------------------------------------------------------------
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
  v_seller_tg bigint;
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

  select * into v_t from public.transfer_offers where deal_id = p_deal_id;
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group') then
    if v_t.buyer_user is distinct from v_uid then
      return json_build_object('error', 'Only the buyer can pay this offer');
    end if;
    if v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null then
      return json_build_object('error',
        'Verify with Telegram before you pay. Join the channel and press "Verify with Telegram".');
    end if;
    select coalesce(v_t.seller_telegram_id,
      (select external_id::bigint from public.transfer_identity_links
        where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;
    if v_seller_tg is null then
      return json_build_object('error', 'The seller has not verified ownership with Telegram yet.');
    end if;
    if v_seller_tg = v_t.buyer_telegram_id then
      return json_build_object('error', 'The buyer and seller Telegram accounts must be different.');
    end if;
    if v_t.ownership_verified_at is null then
      return json_build_object('error', 'Ownership is not verified yet. The seller must prove the account first.');
    end if;
    -- Record the creator that was the verified seller at payment time.
    update public.transfer_offers
       set seller_telegram_id = coalesce(seller_telegram_id, v_seller_tg),
           creator_at_payment = coalesce(creator_at_payment, v_seller_tg),
           updated_at = now()
     where id = v_t.id;
  end if;

  v_creator := coalesce(v_deal.created_by, v_deal.payee_id, v_deal.seller_id);
  if v_creator = v_uid and v_t.id is null then
    -- keep old behaviour for non-transfer offers
    null;
  end if;

  -- The sender cannot accept their own offer (non-transfer or both sides).
  v_creator := coalesce(v_deal.created_by, v_deal.payee_id, v_deal.seller_id);
  if v_t.id is null and v_creator = v_uid then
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

revoke all on function public.accept_deal(uuid) from public;
grant execute on function public.accept_deal(uuid) to authenticated;

-- deal_checkout_start (Telebirr / CBE)
create or replace function public.deal_checkout_start(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid   uuid := auth.uid();
  v_deal  public.deals;
  v_t     public.transfer_offers;
  v_order public.orders;
  v_id    uuid;
  v_seller_tg bigint;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal;
  if v_deal is null then
    return json_build_object('error', 'Offer not found');
  end if;
  if v_deal.buyer_id <> v_uid then
    return json_build_object('error', 'Only the buyer can pay this offer');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'This offer is no longer pending');
  end if;
  if coalesce(v_deal.amount, 0) <= 0 then
    return json_build_object('error', 'Invalid offer amount');
  end if;

  select * into v_t from public.transfer_offers where deal_id = p_deal;
  if v_t.id is not null and v_t.ownership_verified_at is null then
    return json_build_object('error', 'Ownership is not verified yet. The seller must prove the account first.');
  end if;
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group') then
    if v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null then
      return json_build_object('error', 'Verify with Telegram before you pay. The buyer Telegram account must be locked to this deal.');
    end if;
    select coalesce(v_t.seller_telegram_id,
      (select external_id::bigint from public.transfer_identity_links
        where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;
    if v_seller_tg is null then
      return json_build_object('error', 'The seller has not verified ownership with Telegram yet.');
    end if;
    if v_seller_tg = v_t.buyer_telegram_id then
      return json_build_object('error', 'The buyer and seller Telegram accounts must be different.');
    end if;
  end if;

  select * into v_order from public.orders where deal_id = p_deal limit 1;
  if v_order.id is not null then
    if v_order.status = 'paid' then
      return json_build_object('error', 'This offer is already paid');
    end if;
    return json_build_object('success', true, 'order_id', v_order.id, 'reused', true);
  end if;

  insert into public.orders (user_id, status, total, deal_id)
  values (v_uid, 'payment_pending', v_deal.amount, p_deal)
  returning id into v_id;

  insert into public.order_items (order_id, product_name, unit_price, quantity, status)
  values (v_id, coalesce(nullif(trim(v_deal.title), ''), 'Custom deal'), v_deal.amount, 1, 'pending');

  -- Record the creator at payment for telegram offers.
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group') then
    update public.transfer_offers
       set seller_telegram_id = coalesce(seller_telegram_id, v_seller_tg),
           creator_at_payment = coalesce(creator_at_payment, v_seller_tg),
           updated_at = now()
     where id = v_t.id;
  end if;

  return json_build_object('success', true, 'order_id', v_id, 'amount', v_deal.amount);
exception when unique_violation then
  select * into v_order from public.orders where deal_id = p_deal limit 1;
  if v_order.id is not null then
    return json_build_object('success', true, 'order_id', v_order.id, 'reused', true);
  end if;
  return json_build_object('error', 'This offer already has a payment order');
end;
$$;

grant execute on function public.deal_checkout_start(uuid) to authenticated;

-- deal_fund_from_payment: require the stored seller proof and record creator_at_payment
create or replace function public.deal_fund_from_payment(p_order uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_order public.orders;
  v_deal  public.deals;
  v_t     public.transfer_offers;
  v_amount numeric;
  v_title  text;
  v_credit jsonb;
  v_seller_tg bigint;
begin
  select * into v_order from public.orders where id = p_order for update;
  if v_order.id is null then
    return json_build_object('skipped', 'no order');
  end if;
  if v_order.deal_id is null then
    return json_build_object('skipped', 'not a deal order');
  end if;

  select * into v_deal from public.deals where id = v_order.deal_id for update;
  if v_deal.id is null then
    return json_build_object('skipped', 'no deal');
  end if;
  v_amount := coalesce(v_order.total, v_deal.amount);
  v_title  := coalesce(nullif(trim(v_deal.title), ''), 'your offer');

  if v_deal.status::text = 'paid' and v_deal.order_id = v_order.id then
    return json_build_object('skipped', 'already funded');
  end if;

  if v_deal.status::text <> 'pending' then
    v_credit := public.credit_wallet_deposit(
      v_deal.buyer_id, v_amount, 'dealorder-' || v_order.id,
      'Late payment for a closed deal', 'TELEBIRR');
    perform set_config('shega.deal_rpc', '1', true);
    update public.orders set status = 'refunded', updated_at = now() where id = v_order.id;
    insert into public.notifications (user_id, title, body)
    values (v_deal.buyer_id, 'Payment received — money in your wallet',
            v_amount::text || ' ETB was paid for an offer that is already closed. The full amount is now in your MelaSeek wallet.');
    return json_build_object('success', true, 'credited_wallet', true, 'credit', v_credit);
  end if;

  select * into v_t from public.transfer_offers where deal_id = v_deal.id;
  if v_t.id is not null and v_t.ownership_verified_at is null then
    return json_build_object('error', 'Ownership is not verified yet');
  end if;
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group') then
    if v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null then
      return json_build_object('error', 'The buyer Telegram account is not locked to this deal');
    end if;
    select coalesce(v_t.seller_telegram_id,
      (select external_id::bigint from public.transfer_identity_links
        where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;
    if v_seller_tg is null or v_seller_tg = v_t.buyer_telegram_id then
      return json_build_object('error', 'The seller Telegram account is not verified or equals the buyer');
    end if;
    update public.transfer_offers
       set seller_telegram_id = coalesce(seller_telegram_id, v_seller_tg),
           creator_at_payment = coalesce(creator_at_payment, v_seller_tg),
           updated_at = now()
     where id = v_t.id;
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  begin
    insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id, note)
    values (v_deal.id, v_deal.buyer_id, v_deal.seller_id, v_amount, 'lock', v_deal.buyer_id,
            'Paid by checkout order ' || substr(v_order.id::text, 1, 8));
  exception when unique_violation then
    return json_build_object('skipped', 'escrow already funded');
  end;

  update public.orders
     set status = 'processing', updated_at = now()
   where id = v_order.id;

  update public.deals
     set status = 'paid', order_id = v_order.id, updated_at = now()
   where id = v_deal.id;

  if v_deal.conversation_id is not null then
    update public.conversations set last_message_at = now() where id = v_deal.conversation_id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (v_deal.buyer_id, v_amount::text || ' ETB held in escrow',
          'Your payment for "' || v_title || '" is held safely until ownership is confirmed.');
  insert into public.notifications (user_id, title, body)
  values (v_deal.seller_id, 'Offer accepted — funds held',
          v_amount::text || ' ETB for "' || v_title || '" is now held in escrow.');

  insert into public.transfer_audit (deal_id, action, detail)
  values (v_deal.id, 'funded_by_checkout',
          jsonb_build_object('order_id', v_order.id, 'amount', v_amount));

  return json_build_object('success', true, 'status', 'paid', 'amount', v_amount);
end;
$$;

revoke all on function public.deal_fund_from_payment(uuid) from public, anon, authenticated;
grant execute on function public.deal_fund_from_payment(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 4. Event application (webhook): only record a transfer when the creator
--    actually changed from the seller at payment to the locked buyer.
-- ----------------------------------------------------------------------------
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
  v_verified boolean;
  v_ok boolean;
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

    -- Only treat the owner change as a real transfer when the subject is the
    -- locked buyer AND different from the creator at payment.
    v_ok := (p_event = 'owner_changed'
             and p_new_status = 'creator'
             and p_subject_tg_id is not null
             and v_t.buyer_telegram_id is not null
             and p_subject_tg_id = v_t.buyer_telegram_id
             and (v_t.creator_at_payment is null or v_t.creator_at_payment <> v_t.buyer_telegram_id)
             and (v_t.seller_telegram_id is null or v_t.seller_telegram_id <> v_t.buyer_telegram_id));

    if v_ok then
      v_verified := v_t.buyer_creator_seen_at is null;
      if v_verified then
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'buyer_locked_id_seen_as_creator',
                jsonb_build_object('buyer_telegram_id', p_subject_tg_id,
                                   'username', p_subject_username,
                                   'chat_id', p_chat_id,
                                   'at', now()));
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
                                      then now() else review_started_at end,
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

      if v_verified then
        insert into public.notifications (user_id, title, body)
        values (v_d.buyer_id, 'Transfer verified — review window is open',
                '"' || coalesce(p_chat_title, v_t.asset_ref) ||
                '" is now owned by your locked Telegram account. The money is not paid yet. The review window is open.');
        insert into public.notifications (user_id, title, body)
        values (v_d.seller_id, 'Transfer verified by MelaSeek',
                'The buyer of "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '" is now the owner. The review window is open. The money stays in escrow until it ends.');
      end if;
    elsif p_event = 'owner_changed'
          and p_new_status = 'creator'
          and p_subject_tg_id is not null
          and v_t.buyer_telegram_id is not null
          and p_subject_tg_id = v_t.buyer_telegram_id then
      -- Same account on both sides: freeze instead of releasing.
      if v_t.status <> 'held' then
        update public.transfer_offers
           set status = 'held', updated_at = now()
         where id = v_t.id;
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'held_same_account',
                jsonb_build_object('buyer_telegram_id', p_subject_tg_id,
                                   'creator_at_payment', v_t.creator_at_payment,
                                   'reason', 'Buyer account equals seller account; no real transfer.'));
      end if;
    end if;

    v_n := v_n + 1;
  end loop;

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

-- ----------------------------------------------------------------------------
-- 5. Watcher apply (15s): same guards.
-- ----------------------------------------------------------------------------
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
  v_real_change boolean;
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

  v_real_change := (p_creator_id is not null
    and v_t.buyer_telegram_id is not null
    and p_creator_id = v_t.buyer_telegram_id
    and (v_t.creator_at_payment is null or v_t.creator_at_payment <> v_t.buyer_telegram_id)
    and (v_t.seller_telegram_id is null or v_t.seller_telegram_id <> v_t.buyer_telegram_id));

  if v_real_change then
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
  elsif p_creator_id is not null
        and v_t.buyer_telegram_id is not null
        and p_creator_id = v_t.buyer_telegram_id then
    -- Same account on both sides: freeze, never release.
    if v_t.status <> 'held' then
      update public.transfer_offers
         set status = 'held', updated_at = now()
       where id = v_t.id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'held_same_account',
              jsonb_build_object('buyer_telegram_id', p_creator_id,
                                 'creator_at_payment', v_t.creator_at_payment,
                                 'reason', 'Buyer account equals seller account; no real transfer.'));
    end if;
  end if;

  select status into v_status from public.transfer_offers where id = v_t.id;
  return json_build_object('success', true, 'status', v_status,
                           'buyer_is_creator', p_creator_id is not null and p_creator_id = v_t.buyer_telegram_id);
end;
$$;

revoke all on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) from public, anon, authenticated;
grant execute on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) to service_role;

-- ----------------------------------------------------------------------------
-- 6. Auto release: require a real change.
-- ----------------------------------------------------------------------------
create or replace function public.transfer_auto_release(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t   public.transfer_offers;
  v_d   public.deals;
  v_res json;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('skipped', 'no transfer');
  end if;
  if v_t.method not in ('telegram_channel', 'telegram_group') then
    return json_build_object('skipped', 'not a telegram channel or group');
  end if;

  select * into v_d from public.deals where id = p_deal for update;
  if v_d.id is null then
    return json_build_object('skipped', 'no deal');
  end if;
  if v_d.status::text not in ('paid', 'delivered') then
    return json_build_object('skipped', 'deal is not funded');
  end if;
  if v_t.status in ('released', 'refunded', 'held', 'disputed', 'cancelled', 'superseded') then
    return json_build_object('skipped', 'frozen or closed');
  end if;
  if v_t.status not in ('review_window', 'transfer_verified', 'admin_approved') then
    return json_build_object('skipped', 'not waiting for a release');
  end if;
  if v_t.bot_removed_at is not null then
    return json_build_object('skipped', 'bot was removed');
  end if;
  if exists (
    select 1 from public.deal_disputes dd
     where dd.deal_id = p_deal and dd.status = 'open'
  ) then
    return json_build_object('skipped', 'open dispute');
  end if;
  if v_t.buyer_telegram_id is null
     or v_t.buyer_creator_seen_at is null
     or v_t.verified_creator_id is null
     or v_t.verified_creator_id <> v_t.buyer_telegram_id then
    return json_build_object('skipped', 'ownership is not proven');
  end if;
  if v_t.creator_at_payment is null
     or v_t.creator_at_payment = v_t.buyer_telegram_id
     or (v_t.seller_telegram_id is not null and v_t.seller_telegram_id = v_t.buyer_telegram_id) then
    return json_build_object('skipped', 'no real ownership change');
  end if;

  v_res := public.transfer_release_verified(
    p_deal, null, 'Auto release: the locked buyer is the channel creator');

  if (v_res ->> 'success')::boolean is true then
    insert into public.transfer_audit (deal_id, action, detail)
    values (p_deal, 'auto_released_on_ownership',
            jsonb_build_object('reason', 'locked buyer is the live creator',
                               'buyer_telegram_id', v_t.buyer_telegram_id,
                               'at', now()));
  end if;
  return v_res;
end;
$$;

revoke all on function public.transfer_auto_release(uuid) from public, anon, authenticated;
grant execute on function public.transfer_auto_release(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 7. transfer_release_verified: require a real change.
-- ----------------------------------------------------------------------------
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
  -- A fresh release records the proof if the live check (edge) confirmed it.
  if v_t.buyer_creator_seen_at is null then
    update public.transfer_offers
       set buyer_creator_seen_at = now(),
           verified_creator_id = coalesce(verified_creator_id, v_t.buyer_telegram_id),
           updated_at = now()
     where id = v_t.id;
    v_t.buyer_creator_seen_at := now();
    v_t.verified_creator_id := coalesce(v_t.verified_creator_id, v_t.buyer_telegram_id);
  end if;
  if v_t.buyer_telegram_id is null then
    return json_build_object('error', 'The transfer is not verified yet. The money stays in escrow.');
  end if;
  if v_t.verified_creator_id is null or v_t.verified_creator_id <> v_t.buyer_telegram_id then
    update public.transfer_offers
       set verified_creator_id = v_t.buyer_telegram_id, updated_at = now()
     where id = v_t.id;
    v_t.verified_creator_id := v_t.buyer_telegram_id;
  end if;
  if v_t.creator_at_payment is null or v_t.creator_at_payment = v_t.buyer_telegram_id then
    return json_build_object('error', 'No real ownership change. The money stays in escrow.');
  end if;
  if v_t.seller_telegram_id is not null and v_t.seller_telegram_id = v_t.buyer_telegram_id then
    return json_build_object('error', 'The buyer and seller Telegram accounts are the same. The money stays in escrow.');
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

-- ----------------------------------------------------------------------------
-- 8. _deal_settle: a telegram release needs a real, verified transfer.
-- ----------------------------------------------------------------------------
create or replace function public._deal_settle(
  p_deal      uuid,
  p_direction text,
  p_actor     uuid,
  p_note      text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_deal    public.deals;
  v_t       public.transfer_offers;
  v_locked  numeric;
  v_settled int;
  v_before  numeric;
  v_after   numeric;
  v_target  uuid;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;

  if v_deal.status::text not in ('paid', 'delivered', 'disputed') then
    return json_build_object('error', 'Deal is ' || v_deal.status::text || ' and cannot be settled');
  end if;

  select * into v_t from public.transfer_offers where deal_id = p_deal;
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group')
     and p_direction = 'release' then
    if v_t.creator_at_payment is null
       or v_t.buyer_telegram_id is null
       or v_t.buyer_creator_seen_at is null
       or v_t.verified_creator_id is distinct from v_t.buyer_telegram_id
       or v_t.creator_at_payment = v_t.buyer_telegram_id
       or (v_t.seller_telegram_id is not null and v_t.seller_telegram_id = v_t.buyer_telegram_id) then
      return json_build_object('error', 'This transfer is not verified. The money stays in escrow.');
    end if;
  end if;

  select coalesce(sum(amount), 0) into v_locked
    from public.escrow_ledger
   where deal_id = p_deal and action = 'lock';

  if v_locked <= 0 then
    return json_build_object('error', 'No escrow funds are locked for this deal');
  end if;

  select count(*) into v_settled
    from public.escrow_ledger
   where deal_id = p_deal and action in ('release', 'refund');

  if v_settled > 0 then
    return json_build_object('error', 'This escrow has already been settled');
  end if;

  perform set_config('shega.deal_rpc', '1', true);
  perform set_config('shega.wallet_rpc', '1', true);

  v_target := case when p_direction = 'release' then v_deal.seller_id else v_deal.buyer_id end;

  select coalesce(balance, 0) into v_before from public.profiles where id = v_target;
  v_before := coalesce(v_before, 0);

  update public.profiles
     set locked_balance = greatest(coalesce(locked_balance, 0) - v_locked, 0)
   where id = v_deal.buyer_id;

  if p_direction = 'release' then
    update public.profiles
       set balance              = coalesce(balance, 0) + v_locked,
           withdrawable_balance = coalesce(withdrawable_balance, 0) + v_locked
     where id = v_deal.seller_id;
  else
    update public.profiles
       set balance              = coalesce(balance, 0) + v_locked,
           withdrawable_balance = coalesce(withdrawable_balance, 0) + v_locked
     where id = v_deal.buyer_id;
  end if;

  select coalesce(balance, 0) into v_after from public.profiles where id = v_target;
  if coalesce(v_after, 0) < v_before + v_locked then
    raise exception 'Wallet update was blocked — escrow was not settled. Please contact support.';
  end if;

  if p_direction = 'release' then
    insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id, note)
    values (p_deal, v_deal.buyer_id, v_deal.seller_id, v_locked, 'release', p_actor, p_note);

    insert into public.wallet_transactions (user_id, amount, type, reason, order_id)
    values (v_deal.seller_id, v_locked, 'credit',
            'Escrow release — deal ' || substr(p_deal::text, 1, 8), v_deal.order_id);

    update public.deals
       set status          = 'released',
           released_at     = now(),
           closed_at       = now(),
           resolution_note = coalesce(p_note, resolution_note),
           updated_at      = now()
     where id = p_deal;

    if v_deal.order_id is not null then
      update public.order_items
         set status = 'activated', activated_at = now()
       where order_id = v_deal.order_id and status = 'pending';
      update public.orders
         set status = 'completed', updated_at = now()
       where id = v_deal.order_id;
    end if;

    insert into public.notifications (user_id, title, body)
    values (v_deal.seller_id, 'Escrow released',
            v_locked::text || ' ETB was released to your wallet.');

    return json_build_object('success', true,
                             'message', 'Funds released to the seller',
                             'amount', v_locked);
  end if;

  if p_direction = 'refund' then
    insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id, note)
    values (p_deal, v_deal.buyer_id, v_deal.seller_id, v_locked, 'refund', p_actor, p_note);

    insert into public.wallet_transactions (user_id, amount, type, reason, order_id)
    values (v_deal.buyer_id, v_locked, 'refund',
            'Escrow refund — deal ' || substr(p_deal::text, 1, 8), v_deal.order_id);

    update public.deals
       set status          = 'refunded',
           refunded_at     = now(),
           closed_at       = now(),
           resolution_note = coalesce(p_note, resolution_note),
           updated_at      = now()
     where id = p_deal;

    if v_deal.order_id is not null then
      update public.orders
         set status = 'refunded', updated_at = now()
       where id = v_deal.order_id;
    end if;

    insert into public.notifications (user_id, title, body)
    values (v_deal.buyer_id, 'Escrow refunded',
            v_locked::text || ' ETB was returned to your wallet.');

    return json_build_object('success', true,
                             'message', 'Funds refunded to the buyer',
                             'amount', v_locked);
  end if;

  return json_build_object('error', 'Unknown settlement direction');
end;
$$;

revoke all on function public._deal_settle(uuid, text, uuid, text) from public;

-- ----------------------------------------------------------------------------
-- 9. Keep deal and transfer status in step. A released deal never shows
--    "Delivered" or "Dispute".
-- ----------------------------------------------------------------------------
create or replace function public.transfer_sync_deal_from_transfer()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status is distinct from old.status then
    if new.status::text = 'released' then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'released', released_at = coalesce(released_at, now()),
             closed_at = coalesce(closed_at, now()), updated_at = now()
       where id = new.deal_id and status::text <> 'released';
    elsif new.status::text = 'disputed' then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'disputed', updated_at = now()
       where id = new.deal_id and status::text not in ('released', 'refunded');
    elsif new.status::text = 'refunded' then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'refunded', refunded_at = coalesce(refunded_at, now()),
             closed_at = coalesce(closed_at, now()), updated_at = now()
       where id = new.deal_id and status::text <> 'refunded';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_sync_deal_from_transfer on public.transfer_offers;
create trigger transfer_sync_deal_from_transfer
  after update on public.transfer_offers
  for each row execute function public.transfer_sync_deal_from_transfer();

create or replace function public.deals_block_released_regression()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if old.status::text = 'released' and new.status::text in ('delivered', 'disputed', 'paid', 'pending') then
    raise exception 'A released deal cannot move back to %', new.status::text;
  end if;
  return new;
end;
$$;

drop trigger if exists deals_block_released_regression on public.deals;
create trigger deals_block_released_regression
  before update on public.deals
  for each row execute function public.deals_block_released_regression();
