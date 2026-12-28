-- Fix: an "I'm buying" offer is created by the buyer. The seller proves
-- ownership (bot + verify). After that the buyer must be able to pay, even
-- though they are also the creator. The old guard blocked any creator from
-- paying, so "Pay ETB ..." failed with "The sender cannot accept their own
-- offer". Keep blocking the seller from paying their own offer and from acting
-- as both sides, and keep requiring seller verification + the buyer lock.

-- 1. Wallet payment ---------------------------------------------------------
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

  -- Seller ownership must be proven before any money moves.
  if v_t.id is not null and v_t.ownership_verified_at is null then
    return json_build_object('error',
      'Ownership is not verified yet. The seller must prove the account first.');
  end if;

  -- The sender (seller) cannot accept their own offer and cannot act as both
  -- sides. A buyer who created an "I'm buying" offer is the payer and may pay.
  v_creator := coalesce(v_deal.created_by, v_deal.payee_id, v_deal.seller_id);
  if v_creator = v_uid and v_uid is distinct from coalesce(v_deal.payer_id, v_deal.buyer_id) then
    return json_build_object('error', 'The sender cannot accept their own offer');
  end if;
  if coalesce(v_deal.payer_id, v_deal.buyer_id) = coalesce(v_deal.payee_id, v_deal.seller_id) then
    return json_build_object('error', 'The sender cannot act as both sides');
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

revoke all on function public.accept_deal(uuid) from public;
grant execute on function public.accept_deal(uuid) to authenticated;

-- 2. Telebirr / CBE checkout start -----------------------------------------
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
  if v_deal.buyer_id = v_deal.seller_id then
    return json_build_object('error', 'The sender cannot act as both sides');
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
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group')
     and (v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null) then
    return json_build_object('error', 'Verify with Telegram before you pay. The buyer Telegram account must be locked to this deal.');
  end if;

  -- One payment order per deal. An unpaid one is reused, never duplicated.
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