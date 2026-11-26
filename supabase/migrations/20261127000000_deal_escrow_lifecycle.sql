-- ============================================================================
-- Shega Deals — escrow lifecycle
--
-- Before this migration: accept_deal() moved money from profiles.balance into
-- profiles.locked_balance and wrote a single 'lock' row in escrow_ledger.
-- There was no release, no refund, no dispute and no conflict protection, so
-- every escrowed birr was permanently stuck in locked_balance.
--
-- After this migration the lifecycle is:
--   pending --accept_deal--> paid --mark_deal_delivered--> delivered
--   paid|delivered --release_deal_escrow (buyer only)--> released
--   paid|delivered --dispute_deal--> disputed --resolve_deal_dispute (admin)-->
--       released | refunded
--
-- All money movement happens inside SECURITY DEFINER functions with row locks
-- and a unique ledger row per action, so a double tap cannot pay twice.
-- ============================================================================

-- 1. escrow ledger -----------------------------------------------------------
create table if not exists public.escrow_ledger (
  deal_id    uuid not null,
  buyer_id   uuid not null,
  seller_id  uuid not null,
  amount     numeric not null,
  action     text not null,
  created_at timestamptz not null default now()
);

alter table public.escrow_ledger
  add column if not exists buyer_id   uuid,
  add column if not exists seller_id  uuid,
  add column if not exists amount     numeric,
  add column if not exists action     text,
  add column if not exists actor_id   uuid,
  add column if not exists note       text,
  add column if not exists created_at timestamptz default now();

create index if not exists escrow_ledger_deal_idx on public.escrow_ledger (deal_id);

-- One lock, one release and one refund per deal. This is the idempotency
-- guarantee: a retried RPC hits the unique index instead of paying twice.
create unique index if not exists escrow_ledger_one_lock
  on public.escrow_ledger (deal_id) where action = 'lock';
create unique index if not exists escrow_ledger_one_release
  on public.escrow_ledger (deal_id) where action = 'release';
create unique index if not exists escrow_ledger_one_refund
  on public.escrow_ledger (deal_id) where action = 'refund';

alter table public.escrow_ledger enable row level security;

drop policy if exists escrow_ledger_read on public.escrow_ledger;
create policy escrow_ledger_read on public.escrow_ledger
  for select using (
    auth.uid() = buyer_id or auth.uid() = seller_id or public.is_admin(auth.uid())
  );

-- 2. deal columns ------------------------------------------------------------
alter table public.deals
  add column if not exists order_id       uuid,
  add column if not exists note           text,
  add column if not exists delivered_at   timestamptz,
  add column if not exists released_at    timestamptz,
  add column if not exists refunded_at    timestamptz,
  add column if not exists disputed_at    timestamptz,
  add column if not exists dispute_reason text,
  add column if not exists resolution_note text,
  add column if not exists closed_at      timestamptz,
  add column if not exists created_at     timestamptz default now(),
  add column if not exists updated_at     timestamptz default now();

-- 3. dispute records ---------------------------------------------------------
create table if not exists public.deal_disputes (
  id              uuid primary key default gen_random_uuid(),
  deal_id         uuid not null references public.deals(id) on delete cascade,
  opened_by       uuid not null,
  reason          text not null,
  status          text not null default 'open',
  resolution      text,
  resolution_note text,
  resolved_by     uuid,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now()
);

create index if not exists deal_disputes_deal_idx on public.deal_disputes (deal_id);

alter table public.deal_disputes enable row level security;

drop policy if exists deal_disputes_read on public.deal_disputes;
create policy deal_disputes_read on public.deal_disputes
  for select using (
    public.is_admin(auth.uid())
    or exists (
      select 1 from public.deals d
      where d.id = deal_disputes.deal_id
        and (d.buyer_id = auth.uid() or d.seller_id = auth.uid())
    )
  );

drop policy if exists deal_disputes_admin on public.deal_disputes;
create policy deal_disputes_admin on public.deal_disputes
  for all using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- 4. conversations sanity ----------------------------------------------------
alter table public.conversations alter column buyer_unread  set default 0;
alter table public.conversations alter column seller_unread set default 0;

update public.conversations set buyer_unread  = 0 where buyer_unread  is null;
update public.conversations set seller_unread = 0 where seller_unread is null;

-- ============================================================================
-- 5. Write guard: deals may only be created / changed by the RPCs below.
--    The RLS UPDATE policy on deals lets either party write any column, so a
--    buyer could rewrite amount or jump straight to 'released'. The RPCs set a
--    transaction-local flag before touching the row; anything else is refused.
-- ============================================================================
create or replace function public.deals_guard_direct_write()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if coalesce(current_setting('shega.deal_rpc', true), '') <> '1' then
    raise exception 'Deals can only be changed through Shega Deals actions';
  end if;
  return new;
end;
$$;

drop trigger if exists deals_guard_direct_write on public.deals;
create trigger deals_guard_direct_write
  before insert or update on public.deals
  for each row execute function public.deals_guard_direct_write();

-- ============================================================================
-- 6. Settlement core (release / refund). Not callable by clients.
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
  v_deal   public.deals;
  v_locked numeric;
  v_settled int;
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

  if p_direction = 'release' then
    update public.profiles
       set locked_balance = greatest(coalesce(locked_balance, 0) - v_locked, 0)
     where id = v_deal.buyer_id;

    update public.profiles
       set balance              = coalesce(balance, 0) + v_locked,
           withdrawable_balance = coalesce(withdrawable_balance, 0) + v_locked
     where id = v_deal.seller_id;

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
    update public.profiles
       set locked_balance = greatest(coalesce(locked_balance, 0) - v_locked, 0)
     where id = v_deal.buyer_id;

    update public.profiles
       set balance              = coalesce(balance, 0) + v_locked,
           withdrawable_balance = coalesce(withdrawable_balance, 0) + v_locked
     where id = v_deal.buyer_id;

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
-- 7. accept_deal — rewritten. Same signature and json contract.
--    Fixes: profile row lock, withdrawable clamp, membership checks,
--    saves order_id on the deal, refuses self-deals, notifies the seller.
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

  perform set_config('shega.deal_rpc', '1', true);

  -- Move money: available -> locked. Clamp withdrawable so the buyer cannot
  -- later withdraw funds that are now sitting in escrow.
  update public.profiles
     set balance              = balance - v_deal.amount,
         locked_balance       = coalesce(locked_balance, 0) + v_deal.amount,
         withdrawable_balance = least(coalesce(withdrawable_balance, 0),
                                      greatest(balance - v_deal.amount, 0))
   where id = v_uid;

  insert into public.orders (user_id, status, total)
  values (v_uid, 'processing', v_deal.amount)
  returning id into v_order_id;

  insert into public.order_items (order_id, product_name, unit_price, quantity, status)
  values (v_order_id, coalesce(nullif(trim(v_deal.title), ''), 'Custom deal'), v_deal.amount, 1, 'pending');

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
                           'message', 'Funds locked in escrow',
                           'order_id', v_order_id);
exception when unique_violation then
  return json_build_object('error', 'This deal has already been paid');
end;
$$;

-- ============================================================================
-- 8. Offers
-- ============================================================================
create or replace function public.create_deal_offer(
  p_conversation uuid,
  p_title        text,
  p_amount       numeric,
  p_note         text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid    uuid := auth.uid();
  v_conv   public.conversations;
  v_id     uuid;
  v_active int;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;
  if v_uid <> v_conv.buyer_id and v_uid <> v_conv.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;
  if v_conv.seller_id <> v_uid then
    return json_build_object('error', 'Only the seller can send a deal offer');
  end if;
  if v_conv.buyer_id = v_conv.seller_id then
    return json_build_object('error', 'Invalid conversation');
  end if;
  if p_amount is null or p_amount <= 0 then
    return json_build_object('error', 'Enter a valid amount');
  end if;
  if length(trim(coalesce(p_title, ''))) < 2 then
    return json_build_object('error', 'Describe what you are offering');
  end if;

  select count(*) into v_active
    from public.deals
   where conversation_id = p_conversation
     and status::text in ('pending', 'paid', 'delivered', 'disputed');

  if v_active > 0 then
    return json_build_object('error', 'This conversation already has an active deal');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  insert into public.deals
    (buyer_id, seller_id, amount, status, title, note, conversation_id, created_at, updated_at)
  values
    (v_conv.buyer_id, v_conv.seller_id, p_amount, 'pending',
     trim(p_title), nullif(trim(coalesce(p_note, '')), ''), p_conversation, now(), now())
  returning id into v_id;

  insert into public.notifications (user_id, title, body)
  values (v_conv.buyer_id, 'New deal offer',
          trim(p_title) || ' — ' || p_amount::text || ' ETB. Open the chat to accept.');

  return json_build_object('success', true, 'deal_id', v_id);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

create or replace function public.decline_deal(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your deal');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'Only a pending offer can be cancelled');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'cancelled', closed_at = now(), updated_at = now()
   where id = p_deal;

  return json_build_object('success', true, 'message', 'Offer cancelled');
end;
$$;

-- ============================================================================
-- 9. Delivery + buyer confirmation
-- ============================================================================
create or replace function public.mark_deal_delivered(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.seller_id <> v_uid then
    return json_build_object('error', 'Only the seller can mark a deal delivered');
  end if;
  if v_deal.status::text <> 'paid' then
    return json_build_object('error', 'This deal is not funded yet');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'delivered', delivered_at = now(), updated_at = now()
   where id = p_deal;

  insert into public.notifications (user_id, title, body)
  values (v_deal.buyer_id, 'Delivered — confirm to release',
          'The seller marked "' || coalesce(nullif(trim(v_deal.title), ''), 'your deal') ||
          '" as delivered. Confirm to release ' || v_deal.amount::text || ' ETB from escrow.');

  return json_build_object('success', true, 'message', 'Marked as delivered');
end;
$$;

create or replace function public.release_deal_escrow(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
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

  return public._deal_settle(p_deal, 'release', v_uid, null);
end;
$$;

-- ============================================================================
-- 10. Disputes
-- ============================================================================
create or replace function public.dispute_deal(p_deal uuid, p_reason text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
  v_other uuid;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your deal');
  end if;
  if v_deal.status::text not in ('paid', 'delivered') then
    return json_build_object('error', 'Only a funded deal can be disputed');
  end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then
    return json_build_object('error', 'Please describe the problem');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'disputed',
         disputed_at = now(),
         dispute_reason = trim(p_reason),
         updated_at = now()
   where id = p_deal;

  insert into public.deal_disputes (deal_id, opened_by, reason)
  values (p_deal, v_uid, trim(p_reason));

  v_other := case when v_uid = v_deal.buyer_id then v_deal.seller_id else v_deal.buyer_id end;

  insert into public.notifications (user_id, title, body)
  values (v_other, 'Deal disputed',
          'A dispute was opened on "' || coalesce(nullif(trim(v_deal.title), ''), 'a deal') ||
          '". Escrow is frozen until Shega support decides.');

  return json_build_object('success', true,
                           'message', 'Dispute opened. Funds are frozen while support reviews it.');
end;
$$;

create or replace function public.resolve_deal_dispute(
  p_deal       uuid,
  p_resolution text,
  p_note       text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
  v_res  json;
begin
  if not public.is_admin(v_uid) then
    return json_build_object('error', 'Admins only');
  end if;
  if p_resolution not in ('release', 'refund') then
    return json_build_object('error', 'Resolution must be release or refund');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.status::text <> 'disputed' then
    return json_build_object('error', 'This deal is not under dispute');
  end if;

  v_res := public._deal_settle(p_deal, p_resolution, v_uid, p_note);

  if (v_res ->> 'success')::boolean is not true then
    return v_res;
  end if;

  update public.deal_disputes
     set status = 'resolved',
         resolution = p_resolution,
         resolution_note = p_note,
         resolved_by = v_uid,
         resolved_at = now()
   where deal_id = p_deal and status = 'open';

  insert into public.admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'resolve_deal_dispute', 'deal', p_deal::text,
          jsonb_build_object('resolution', p_resolution, 'note', p_note));

  return v_res;
end;
$$;

-- ============================================================================
-- 11. Entry point: start (or reuse) a buyer <-> seller conversation
-- ============================================================================
create or replace function public.get_or_create_conversation(
  p_seller  uuid,
  p_product uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_id  uuid;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if p_seller is null then
    return json_build_object('error', 'Seller not found');
  end if;
  if p_seller = v_uid then
    return json_build_object('error', 'This is your own listing');
  end if;
  if not exists (select 1 from public.profiles where id = p_seller) then
    return json_build_object('error', 'Seller not found');
  end if;

  select id into v_id
    from public.conversations
   where buyer_id = v_uid and seller_id = p_seller
   order by created_at asc
   limit 1;

  if v_id is null then
    insert into public.conversations
      (buyer_id, seller_id, buyer_unread, seller_unread, status, last_message_at, created_at)
    values
      (v_uid, p_seller, 0, 0, 'active', now(), now())
    returning id into v_id;
  end if;

  return json_build_object('success', true, 'conversation_id', v_id);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

-- ============================================================================
-- 12. Chat RPCs. The conversations / messages UPDATE policies do not exist,
--     so every client-side update in ChatRoom was silently matching 0 rows:
--     unread counters never cleared and last_message_at never moved.
-- ============================================================================
create or replace function public.send_chat_message(p_conversation uuid, p_content text)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations;
  v_msg  public.messages;
  v_body text := trim(coalesce(p_content, ''));
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if length(v_body) = 0 then
    return json_build_object('error', 'Message is empty');
  end if;
  if length(v_body) > 4000 then
    return json_build_object('error', 'Message is too long');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;
  if v_uid <> v_conv.buyer_id and v_uid <> v_conv.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;

  insert into public.messages (conversation_id, sender_id, content)
  values (p_conversation, v_uid, v_body)
  returning * into v_msg;

  update public.conversations
     set last_message_at = now(),
         buyer_unread  = case when buyer_id  = v_uid then 0 else coalesce(buyer_unread, 0) + 1 end,
         seller_unread = case when seller_id = v_uid then 0 else coalesce(seller_unread, 0) + 1 end
   where id = p_conversation;

  return json_build_object('success', true, 'id', v_msg.id, 'created_at', v_msg.created_at);
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

create or replace function public.mark_conversation_read(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_conv public.conversations;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;
  if v_uid <> v_conv.buyer_id and v_uid <> v_conv.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;

  update public.messages
     set is_read = true
   where conversation_id = p_conversation
     and sender_id <> v_uid
     and coalesce(is_read, false) = false;

  update public.conversations
     set buyer_unread  = case when buyer_id  = v_uid then 0 else buyer_unread  end,
         seller_unread = case when seller_id = v_uid then 0 else seller_unread end
   where id = p_conversation;

  return json_build_object('success', true);
end;
$$;

-- These two were SECURITY DEFINER with no membership check: any signed-in user
-- could bump any conversation's badge. Scope them to the true counterparty.
create or replace function public.increment_buyer_unread(conv_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;
  update public.conversations
     set buyer_unread = coalesce(buyer_unread, 0) + 1
   where id = conv_id and seller_id = auth.uid();
end;
$$;

create or replace function public.increment_seller_unread(conv_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null then
    raise exception 'unauthenticated';
  end if;
  update public.conversations
     set seller_unread = coalesce(seller_unread, 0) + 1
   where id = conv_id and buyer_id = auth.uid();
end;
$$;

grant select on public.escrow_ledger to authenticated;
grant select on public.deal_disputes to authenticated;
