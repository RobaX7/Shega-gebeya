-- Every automatic payment check that fails is kept, so an admin can look at it
-- and approve it by hand. Manual approval sets the order to paid, which is what
-- the library (my_products) reads.

create table if not exists public.payment_failures (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  method text not null,
  reference text not null,
  reason text,
  amount numeric(12,2),
  status text not null default 'open' check (status in ('open', 'approved', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  unique (order_id, reference)
);

create index if not exists idx_payment_failures_status
  on public.payment_failures (status, updated_at desc);

create index if not exists idx_payment_failures_order
  on public.payment_failures (order_id);

alter table public.payment_failures enable row level security;

drop policy if exists payment_failures_self_insert on public.payment_failures;
create policy payment_failures_self_insert on public.payment_failures
  for insert with check (auth.uid() = user_id);

drop policy if exists payment_failures_self_read on public.payment_failures;
create policy payment_failures_self_read on public.payment_failures
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

drop policy if exists payment_failures_self_update on public.payment_failures;
create policy payment_failures_self_update on public.payment_failures
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists payment_failures_admin_all on public.payment_failures;
create policy payment_failures_admin_all on public.payment_failures
  for all using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));
