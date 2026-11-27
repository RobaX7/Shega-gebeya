-- ============================================================================
-- Shega Deals — make escrow actually move money
--
-- Root cause of "Accept & pay says it worked but no birr moved":
--   public.profiles_guard_self_update() (from 20261126000001) restores every
--   column except full_name / phone / avatar_url / username / updated_at from
--   OLD whenever the caller is not an admin. It fires inside SECURITY DEFINER
--   RPCs too, because auth.uid() is still the signed-in buyer/seller.
--
--   So accept_deal() ran:
--     update profiles set balance = balance - amount, locked_balance = +amount
--   the trigger rewrote balance/locked_balance back to their old values, the
--   statement still succeeded, the deal flipped to 'paid' and an escrow 'lock'
--   row was written. Result: the card moved forward, the buyer's balance never
--   dropped, and the seller never receives anything on release either.
--
-- Fix: the guard now honours a transaction-local flag, 'shega.wallet_rpc',
-- that only the wallet/escrow routines set. A direct client PATCH of profiles
-- never has that flag, so a user still cannot raise their own balance or role.
--
-- The escrow functions below also verify, after writing, that the wallet really
-- changed. A future regression raises a real error instead of fake success.
-- ============================================================================

-- ============================================================================
-- 1. Profile guard: allow trusted wallet routines, keep clients locked down
-- ============================================================================
create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array['full_name', 'phone', 'avatar_url', 'username', 'updated_at'];
  v_key text;
begin
  -- service role (no auth.uid()) and admins keep full control.
  if auth.uid() is null or public.is_admin(auth.uid()) then
    return new;
  end if;

  -- Trusted, server-side money routines (escrow, wallet payments, payouts)
  -- mark the transaction before touching profiles. A browser PATCH cannot set
  -- a transaction-local setting, so this cannot be abused from the client.
  if coalesce(current_setting('shega.wallet_rpc', true), '') = '1' then
    return new;
  end if;

  for v_key in select jsonb_object_keys(v_old) loop
    if not (v_key = any(v_editable)) then
      v_new := jsonb_set(v_new, array[v_key], v_old -> v_key, true);
    end if;
  end loop;

  return jsonb_populate_record(null::public.profiles, v_new);
end;
$$;

-- ============================================================================
-- 2. deals: make sure the lifecycle statuses are actually storable.
--    The table predates this repo's migrations, so an old CHECK constraint on
--    status could reject 'paid' / 'delivered' / 'released'. Statuses are
--    validated in the RPCs now, so drop any status check left on the table.
-- ============================================================================
alter table public.deals
  add column if not exists conversation_id uuid,
  add column if not exists title text,
  add column if not exists note text,
  add column if not exists order_id uuid,
  add column if not exists delivered_at timestamptz,
  add column if not exists released_at timestamptz,
  add column if not exists refunded_at timestamptz,
  add column if not exists disputed_at timestamptz,
  add column if not exists dispute_reason text,
  add column if not exists resolution_note text,
  add column if not exists closed_at timestamptz,
  add column if not exists created_at timestamptz default now(),
  add column if not exists updated_at timestamptz default now();

do $$
declare
  c record;
begin
  for c in
    select con.conname
      from pg_constraint con
      join pg_class rel on rel.oid = con.conrelid
      join pg_namespace ns on ns.oid = rel.relnamespace
     where ns.nspname = 'public'
       and rel.relname = 'deals'
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.deals drop constraint %I', c.conname);
  end loop;
end $$;

-- ============================================================================
-- 3. Settlement core (release / refund) — sets the wallet flag and verifies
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

-- ============================================================================
-- 4. accept_deal — sets the wallet flag, survives an order-table mismatch and
--    verifies the buyer's wallet really lost the amount.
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

  -- Safety net: never report success when the wallet did not actually move.
  select coalesce(balance, 0) into v_after from public.profiles where id = v_uid;
  if coalesce(v_after, 0) <> v_before - v_deal.amount then
    raise exception 'Wallet update was blocked — no funds were taken. Please try again.';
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

  update public.deals
     set status = 'paid', order_id = v_order_id, updated_at = now()
   where id = p_deal_id;

  if v_deal.conversation_id is not null then
    update public.conversations
       set last_message_at = now()
     where id = v_deal.conversation_id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (v_deal.seller_id, 'Deal funded in escrow',
          v_deal.amount::text || ' ETB is locked for "' ||
          coalesce(nullif(trim(v_deal.title), ''), 'a deal') ||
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
-- 5. One-time repair for deals accepted while the guard was silently reverting
--    the wallet. If a deal says 'paid' / 'delivered' but the buyer's locked
--    balance does not actually cover it, no money was ever held: close it so
--    the conversation can start a real deal again. Nothing is refunded or
--    credited here because nothing was ever taken.
-- ============================================================================
do $$
declare
  d record;
  v_locked numeric;
begin
  -- the deals table is RPC-write-only; this repair counts as one.
  perform set_config('shega.deal_rpc', '1', true);

  for d in
    select dl.*
      from public.deals dl
     where dl.status::text in ('paid', 'delivered')
  loop
    select coalesce(sum(l.amount), 0) into v_locked
      from public.escrow_ledger l
     where l.deal_id = d.id and l.action = 'lock';

    if v_locked > 0 and coalesce((select p.locked_balance from public.profiles p where p.id = d.buyer_id), 0) < v_locked then
      update public.deals
         set status = 'cancelled',
             closed_at = now(),
             resolution_note = 'Auto-cancelled: escrow funds were never locked (wallet guard bug)',
             updated_at = now()
       where id = d.id;
    end if;
  end loop;
end $$;
