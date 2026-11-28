-- Wallet top ups become payment orders.
--
-- Before this, the browser sent the amount it wanted credited and the receipt
-- was checked on its own, so any recent transfer to the shop could be claimed
-- as a top up — including one already used to pay for an order. A top up is now
-- created first (amount, method, created_at) and the receipt has to match that
-- record: paid after it existed, for that amount, to that account.

create table if not exists public.wallet_topup_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null check (method in ('telebirr', 'cbe')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired')),
  gateway_ref text,
  receipt text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  verified_at timestamptz
);

-- One receipt settles at most one top up.
create unique index if not exists wallet_topup_orders_gateway_ref_uidx
  on public.wallet_topup_orders (gateway_ref)
  where gateway_ref is not null;

create index if not exists wallet_topup_orders_user_created_idx
  on public.wallet_topup_orders (user_id, created_at desc);

alter table public.wallet_topup_orders enable row level security;

drop policy if exists wallet_topup_orders_self_read on public.wallet_topup_orders;
create policy wallet_topup_orders_self_read on public.wallet_topup_orders
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

-- Only the verify function (service role) may create or settle a top up.
revoke insert, update, delete on public.wallet_topup_orders from anon, authenticated;

-- A receipt that settled a product order must not also settle a top up.
-- The check lives in both edge functions; this index just keeps top ups honest.
create index if not exists wallet_topup_orders_status_idx
  on public.wallet_topup_orders (status, created_at desc);
