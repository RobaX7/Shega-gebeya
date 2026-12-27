-- Test-only stand-ins for the parts of the app that are NOT under test.
--
-- The verified-transfer SQL from supabase/migrations is loaded unchanged. Only
-- the surrounding Supabase furniture is replaced here: auth.uid(), is_admin(),
-- and the tables/functions the transfer code calls (deals, notifications,
-- escrow, create_deal_offer, _deal_settle). The shape of each stub follows the
-- real function in supabase/migrations/20261127000000_deal_escrow_lifecycle.sql.

create schema if not exists auth;
create schema if not exists public;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('test.uid', true), '')::uuid
$$;

create table public.is_admin_map (user_id uuid primary key);
create or replace function public.is_admin(uid uuid) returns boolean
language sql stable as $$
  select exists (select 1 from public.is_admin_map where user_id = uid)
$$;

-- Column names follow production exactly (full_name, username). A stub with a
-- column production does not have hid a 42703 error in the bot path once.
create table public.profiles (
  id uuid primary key,
  full_name text,
  username text,
  balance numeric default 0,
  locked_balance numeric default 0,
  withdrawable_balance numeric default 0
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  seller_id uuid not null,
  last_message_at timestamptz
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid,
  title text,
  amount numeric not null default 0,
  note text,
  buyer_id uuid not null,
  seller_id uuid not null,
  payer_id uuid,
  payee_id uuid,
  status text not null default 'pending',
  created_by uuid,
  delivery_days int,
  order_id uuid,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  delivered_at timestamptz,
  closed_at timestamptz,
  superseded_by uuid,
  released_at timestamptz,
  refunded_at timestamptz,
  disputed_at timestamptz,
  dispute_reason text,
  resolution_note text
);

-- Copied verbatim from the lifecycle migration: direct writes are refused.
create or replace function public.deals_guard_direct_write()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if coalesce(current_setting('shega.deal_rpc', true), '') <> '1' then
    raise exception 'Deals can only be changed through Shega Deals actions';
  end if;
  return new;
end;
$$;
create trigger deals_guard_direct_write
  before insert or update on public.deals
  for each row execute function public.deals_guard_direct_write();

create table public.notifications (
  id bigserial primary key,
  user_id uuid,
  title text,
  body text,
  created_at timestamptz default now()
);

create table public.feature_flags (key text primary key, enabled boolean default false);

create table public.deal_disputes (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null,
  opened_by uuid,
  reason text,
  status text not null default 'open',
  resolution text,
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz default now()
);

create table public.escrow_ledger (
  id bigserial primary key,
  deal_id uuid not null,
  buyer_id uuid,
  seller_id uuid,
  amount numeric not null,
  action text not null,
  actor_id uuid,
  note text,
  created_at timestamptz default now()
);

create table public.wallet_transactions (
  id bigserial primary key,
  user_id uuid,
  amount numeric,
  type text,
  reason text,
  order_id uuid
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  status text,
  total numeric,
  deal_id uuid,
  gateway_ref text,
  updated_at timestamptz default now()
);

create table public.order_items (
  id bigserial primary key,
  order_id uuid,
  product_name text,
  unit_price numeric,
  quantity int,
  status text
);

-- Same contract as the real create_deal_offer(): one pending deal, the caller
-- on the side they chose.
create or replace function public.create_deal_offer(
  p_conversation uuid,
  p_title text,
  p_amount numeric,
  p_note text default null,
  p_delivery_days int default null,
  p_product uuid default null,
  p_supersedes uuid default null,
  p_i_am_selling boolean default true
)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_uid uuid := auth.uid();
  v_buyer uuid;
  v_seller uuid;
  v_id uuid;
begin
  select buyer_id, seller_id into v_buyer, v_seller
    from public.conversations where id = p_conversation;
  if v_buyer is null then
    return json_build_object('error', 'Conversation not found');
  end if;
  if v_uid <> v_buyer and v_uid <> v_seller then
    return json_build_object('error', 'This is not your conversation');
  end if;
  -- Conversation sides are fixed; the caller must be one of them.
  null;

  perform set_config('shega.deal_rpc', '1', true);
  -- Production also closes the chat's old pending offer first.
  update public.deals
     set status = 'superseded', closed_at = now(), updated_at = now()
   where conversation_id = p_conversation and status = 'pending';
  insert into public.deals
    (conversation_id, title, amount, note, buyer_id, seller_id, payer_id, payee_id,
     status, created_by, delivery_days)
  values
    (p_conversation, p_title, p_amount, p_note,
     v_buyer, v_seller, v_buyer, v_seller,
     'pending', v_uid, p_delivery_days)
  returning id into v_id;

  return json_build_object('deal_id', v_id);
end;
$$;

-- Same guards as the real _deal_settle(): only a funded deal, never twice.
create or replace function public._deal_settle(
  p_deal uuid,
  p_direction text,
  p_actor uuid,
  p_note text default null
)
returns json language plpgsql security definer set search_path to 'public' as $$
declare
  v_deal public.deals;
  v_locked numeric;
  v_settled int;
begin
  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.status not in ('paid', 'delivered', 'disputed') then
    return json_build_object('error', 'Deal is ' || v_deal.status || ' and cannot be settled');
  end if;

  select coalesce(sum(amount), 0) into v_locked
    from public.escrow_ledger where deal_id = p_deal and action = 'lock';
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
    insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id, note)
    values (p_deal, v_deal.buyer_id, v_deal.seller_id, v_locked, 'release', p_actor, p_note);
    update public.deals
       set status = 'released', released_at = now(), closed_at = now(), updated_at = now()
     where id = p_deal;
    return json_build_object('success', true, 'message', 'Funds released to the seller', 'amount', v_locked);
  end if;

  if p_direction = 'refund' then
    insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id, note)
    values (p_deal, v_deal.buyer_id, v_deal.seller_id, v_locked, 'refund', p_actor, p_note);
    update public.deals
       set status = 'refunded', refunded_at = now(), closed_at = now(), updated_at = now()
     where id = p_deal;
    return json_build_object('success', true, 'message', 'Funds refunded to the buyer', 'amount', v_locked);
  end if;

  return json_build_object('error', 'Unknown settlement direction');
end;
$$;

-- Test helper: the money part of accept_deal().
create or replace function public.test_pay(p_deal uuid)
returns void language plpgsql as $$
declare
  v_deal public.deals;
begin
  select * into v_deal from public.deals where id = p_deal;
  perform set_config('shega.deal_rpc', '1', true);
  insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action)
  values (p_deal, v_deal.buyer_id, v_deal.seller_id, v_deal.amount, 'lock');
  update public.deals set status = 'paid', updated_at = now() where id = p_deal;
  update public.transfer_offers
     set creator_at_payment = coalesce(creator_at_payment,
           coalesce(seller_telegram_id,
             (select external_id::bigint from public.transfer_identity_links
               where user_id = seller_user and provider = 'telegram'))),
         seller_telegram_id = coalesce(seller_telegram_id,
           (select external_id::bigint from public.transfer_identity_links
             where user_id = seller_user and provider = 'telegram')),
         updated_at = now()
   where deal_id = p_deal;
end;
$$;
