-- ============================================================================
-- Shega Deals — escrow shows up where the user looks
--
-- The escrow money movement itself now works (see 20261129000000), but the
-- 250 ETB round trip was invisible:
--   * accept_deal moved available -> locked and wrote only escrow_ledger, so
--     the buyer had no wallet_transactions row for the money leaving.
--   * release/refund did write wallet_transactions, but the Wallet screen only
--     read wallet_requests (deposits / withdrawals), so escrow entries never
--     reached "Recent Activity".
--   * the release notification said "250.00 ETB was released to your wallet"
--     instead of telling the seller what they actually received.
--
-- This migration records the hold as a real wallet transaction, tightens the
-- wallet assertions (available AND locked must both move), writes clearer
-- notifications for both sides, and backfills the hold row for deals that are
-- still funded so old and new deals look the same.
-- ============================================================================

-- ============================================================================
-- 1. Settlement: clearer, amount-first notifications for buyer and seller.
--    Money logic is unchanged from 20261129000000.
-- ============================================================================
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
  v_locked  numeric;
  v_settled int;
  v_before  numeric;
  v_after   numeric;
  v_target  uuid;
  v_title   text;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;

  if v_deal.status::text not in ('paid', 'delivered', 'disputed') then
    return json_build_object('error', 'Deal is ' || v_deal.status::text || ' and cannot be settled');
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
  v_title  := coalesce(nullif(trim(v_deal.title), ''), 'your deal');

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

  -- Safety net: if the wallet write was reverted again, fail loudly and roll
  -- everything back instead of telling the user the money moved.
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
    values (v_deal.seller_id,
            'You received ' || v_locked::text || ' ETB',
            'Escrow for "' || v_title || '" was released to your available balance. '
            || v_locked::text || ' ETB is now in your Shega wallet.');

    insert into public.notifications (user_id, title, body)
    values (v_deal.buyer_id,
            'Deal completed',
            v_locked::text || ' ETB was released to the seller for "' || v_title || '".');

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
    values (v_deal.buyer_id,
            'Refunded ' || v_locked::text || ' ETB',
            'Escrow for "' || v_title || '" was refunded. '
            || v_locked::text || ' ETB is back in your wallet and can be withdrawn.');

    insert into public.notifications (user_id, title, body)
    values (v_deal.seller_id,
            'Deal refunded',
            v_locked::text || ' ETB was refunded to the buyer for "' || v_title || '".');

    return json_build_object('success', true,
                             'message', 'Funds refunded to the buyer',
                             'amount', v_locked);
  end if;

  return json_build_object('error', 'Unknown settlement direction');
end;
$$;

revoke all on function public._deal_settle(uuid, text, uuid, text) from public;

-- ============================================================================
-- 2. accept_deal: record the hold as a wallet transaction, confirm both
--    balances actually moved, and tell the buyer the money is safely held.
-- ============================================================================
create or replace function public.accept_deal(p_deal_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_deal     public.deals;
  v_profile  public.profiles;
  v_order_id uuid;
  v_before   numeric;
  v_after    numeric;
  v_locked   numeric;
  v_title    text;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal_id for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'Deal is no longer pending');
  end if;
  if v_deal.buyer_id <> v_uid then
    return json_build_object('error', 'This offer is not for you');
  end if;
  if v_deal.seller_id = v_uid then
    return json_build_object('error', 'You cannot buy from yourself');
  end if;
  if coalesce(v_deal.amount, 0) <= 0 then
    return json_build_object('error', 'Invalid deal amount');
  end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if v_profile is null then
    return json_build_object('error', 'Profile not found');
  end if;
  if coalesce(v_profile.balance, 0) < v_deal.amount then
    return json_build_object('error', 'Insufficient wallet balance. Please top up.');
  end if;

  v_before := coalesce(v_profile.balance, 0);
  v_locked := coalesce(v_profile.locked_balance, 0);
  v_title  := coalesce(nullif(trim(v_deal.title), ''), 'your deal');

  perform set_config('shega.deal_rpc', '1', true);
  perform set_config('shega.wallet_rpc', '1', true);

  -- Move money: available -> locked. Clamp withdrawable so the buyer cannot
  -- later withdraw funds that are now sitting in escrow.
  update public.profiles
     set balance              = balance - v_deal.amount,
         locked_balance       = coalesce(locked_balance, 0) + v_deal.amount,
         withdrawable_balance = least(coalesce(withdrawable_balance, 0),
                                      greatest(balance - v_deal.amount, 0))
   where id = v_uid;

  select coalesce(balance, 0), coalesce(locked_balance, 0)
    into v_after, v_locked
    from public.profiles where id = v_uid;

  -- Safety net: never report success when the wallet did not actually move.
  if coalesce(v_after, 0) <> v_before - v_deal.amount then
    raise exception 'Wallet update was blocked — no funds were taken. Please try again.';
  end if;
  if coalesce(v_locked, 0) < v_deal.amount then
    raise exception 'Escrow lock was blocked — no funds were taken. Please try again.';
  end if;

  -- The order is only a mirror for the Orders screen. A schema mismatch there
  -- must never block a payment that already moved money.
  begin
    insert into public.orders (user_id, status, total)
    values (v_uid, 'processing', v_deal.amount)
    returning id into v_order_id;

    insert into public.order_items (order_id, product_name, unit_price, quantity, status)
    values (v_order_id, coalesce(nullif(trim(v_deal.title), ''), 'Custom deal'), v_deal.amount, 1, 'pending');
  exception when others then
    v_order_id := null;
  end;

  insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id)
  values (p_deal_id, v_deal.buyer_id, v_deal.seller_id, v_deal.amount, 'lock', v_uid);

  -- The debit belongs in the wallet history exactly like any other spend.
  insert into public.wallet_transactions (user_id, amount, type, reason, order_id)
  values (v_uid, v_deal.amount, 'debit',
          'Escrow hold — deal ' || substr(p_deal_id::text, 1, 8), v_order_id);

  update public.deals
     set status = 'paid', order_id = v_order_id, updated_at = now()
   where id = p_deal_id;

  if v_deal.conversation_id is not null then
    update public.conversations
       set last_message_at = now()
     where id = v_deal.conversation_id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (v_uid,
          v_deal.amount::text || ' ETB held in escrow',
          'Your payment for "' || v_title || '" is held safely. The seller only gets it '
          || 'after you confirm delivery.');

  insert into public.notifications (user_id, title, body)
  values (v_deal.seller_id, 'Deal funded in escrow',
          v_deal.amount::text || ' ETB is locked for "' || v_title ||
          '". Deliver it, then wait for the buyer to confirm.');

  return json_build_object('success', true,
                           'message', v_deal.amount::text || ' ETB locked in escrow',
                           'order_id', v_order_id,
                           'balance', v_after);
exception when unique_violation then
  return json_build_object('error', 'This deal has already been paid');
end;
$$;

-- ============================================================================
-- 3. Backfill the missing hold rows for deals that really took the buyer's
--    money, so old funded deals look the same in Recent Activity as new ones.
--    Cancelled / auto-cancelled deals are skipped: nothing was ever taken.
-- ============================================================================
do $$
declare
  l record;
begin
  perform set_config('shega.deal_rpc', '1', true);

  for l in
    select el.deal_id, el.buyer_id, el.amount
      from public.escrow_ledger el
      join public.deals d on d.id = el.deal_id
     where el.action = 'lock'
       and d.status::text in ('paid', 'delivered', 'disputed', 'released', 'refunded')
  loop
    if not exists (
      select 1
        from public.wallet_transactions t
       where t.user_id = l.buyer_id
         and t.type = 'debit'
         and t.reason = 'Escrow hold — deal ' || substr(l.deal_id::text, 1, 8)
    ) then
      insert into public.wallet_transactions (user_id, amount, type, reason)
      values (l.buyer_id, l.amount, 'debit',
              'Escrow hold — deal ' || substr(l.deal_id::text, 1, 8));
    end if;
  end loop;
end $$;
