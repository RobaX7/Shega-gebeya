-- Five changes on the verified transfer, without touching the escrow rules:
--
--  1. transfer_auto_release: a Telegram channel/group deal pays the seller the
--     moment MelaSeek sees the locked buyer as the live creator. Exactly once.
--     A dispute, a removed bot or an uncertain check keeps the money frozen.
--     Other product types keep their review window.
--  2. orders.deal_id: a deal can be funded by the normal checkout (Telebirr or
--     CBE). The money lands in escrow, never in the seller's wallet.
--  3. deal_fund_from_payment: the server marks a deal funded only after the
--     payment is verified. A late payment on a closed deal goes to the buyer's
--     wallet. A unique lock row makes a second funding impossible.
--  4. transfer_chat_stats: a small cache for the channel statistics card.

-- 1. Auto release ------------------------------------------------------------
-- Server only. Called by the trigger below, never by a client.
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
  -- Only Telegram channels and groups pay by themselves.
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
  -- Only the waiting states pay. This also stops a second run while the
  -- release itself is still writing the transfer row.
  if v_t.status not in ('review_window', 'transfer_verified', 'admin_approved') then
    return json_build_object('skipped', 'not waiting for a release');
  end if;
  -- The bot lost access: support looks at it, nobody is paid.
  if v_t.bot_removed_at is not null then
    return json_build_object('skipped', 'bot was removed');
  end if;
  if exists (
    select 1 from public.deal_disputes dd
     where dd.deal_id = p_deal and dd.status = 'open'
  ) then
    return json_build_object('skipped', 'open dispute');
  end if;
  -- The proof must be the locked buyer, and nothing else.
  if v_t.buyer_telegram_id is null
     or v_t.buyer_creator_seen_at is null
     or v_t.verified_creator_id is null
     or v_t.verified_creator_id <> v_t.buyer_telegram_id then
    return json_build_object('skipped', 'ownership is not proven');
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

-- Every time a transfer row is touched (the live watch does this every 15
-- seconds) the proof is read again. A second run inside the release itself is
-- stopped by the trigger depth test, so the money can only move once.
create or replace function public.transfer_auto_release_trigger()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if new.buyer_creator_seen_at is not null and new.bot_removed_at is null then
    perform public.transfer_auto_release(new.deal_id);
  end if;
  return null;
end;
$$;

drop trigger if exists transfer_auto_release on public.transfer_offers;
create trigger transfer_auto_release
  after update on public.transfer_offers
  for each row
  when (new.buyer_creator_seen_at is not null)
  execute function public.transfer_auto_release_trigger();

-- 2. One checkout order can belong to one deal -------------------------------
alter table public.orders
  add column if not exists deal_id uuid references public.deals(id) on delete set null;

create unique index if not exists orders_one_per_deal
  on public.orders (deal_id)
  where deal_id is not null;

-- One receipt pays one order. The gateway check already refuses a used
-- reference; this index makes a replay impossible at the table level.
create unique index if not exists orders_one_gateway_ref
  on public.orders (gateway_ref)
  where gateway_ref is not null;

-- The buyer starts the normal checkout for this deal. The order is a payment
-- order only: the money goes to escrow when the receipt is verified.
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

-- 3. Fund the deal from a verified payment -----------------------------------
-- Server only. The order is locked, the deal is read again, and the escrow lock
-- row is unique, so a replayed receipt can never fund the same deal twice.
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

  -- The money is in, but the deal is already funded: nothing to do.
  if v_deal.status::text = 'paid' and v_deal.order_id = v_order.id then
    return json_build_object('skipped', 'already funded');
  end if;

  -- The deal moved on: the buyer keeps the money in the wallet.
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
  if v_t.id is not null and v_t.method in ('telegram_channel', 'telegram_group')
     and (v_t.buyer_locked_at is null or v_t.buyer_telegram_id is null) then
    return json_build_object('error', 'The buyer Telegram account is not locked to this deal');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  -- One lock row per deal: a second funding call stops here.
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

create or replace function public.deal_fund_order_trigger()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.deal_id is not null then
    begin
      perform public.deal_fund_from_payment(new.id);
    exception when others then
      -- The payment is verified. A funding error must not undo the receipt;
      -- support sees the order and the deal in the log.
      insert into public.transfer_audit (deal_id, action, detail)
      values (new.deal_id, 'funding_failed', jsonb_build_object('order_id', new.id, 'error', sqlerrm));
    end;
  end if;
  return null;
end;
$$;

drop trigger if exists deal_fund_order on public.orders;
create trigger deal_fund_order
  after update on public.orders
  for each row
  when (new.status = 'paid' and old.status is distinct from 'paid' and new.deal_id is not null)
  execute function public.deal_fund_order_trigger();

-- Server only, for a webhook or a repair run.
revoke all on function public.deal_fund_order_trigger() from public, anon, authenticated;

-- 4. Statistics cache --------------------------------------------------------
create table if not exists public.transfer_chat_stats (
  chat_id      bigint primary key,
  asset_ref    text,
  payload      jsonb not null,
  fetched_at   timestamptz not null default now()
);

alter table public.transfer_chat_stats enable row level security;
-- Nobody reads this table from the browser. The server returns the card.
revoke all on table public.transfer_chat_stats from public, anon, authenticated;
