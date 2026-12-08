-- The admin Payment methods screen edits a table that was never part of the
-- migrations: on a fresh deployment it does not exist, so the screen listed
-- nothing and every save failed. Additive and idempotent; an existing table
-- only gains the columns it is missing.

create table if not exists public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  account_number text not null,
  account_holder text not null,
  instructions text,
  is_active boolean not null default true,
  kind text not null default 'telebirr',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payment_methods add column if not exists name text;
alter table public.payment_methods add column if not exists account_number text;
alter table public.payment_methods add column if not exists account_holder text;
alter table public.payment_methods add column if not exists instructions text;
alter table public.payment_methods add column if not exists is_active boolean default true;
alter table public.payment_methods add column if not exists kind text default 'telebirr';
alter table public.payment_methods add column if not exists position integer default 0;
alter table public.payment_methods add column if not exists created_at timestamptz default now();
alter table public.payment_methods add column if not exists updated_at timestamptz default now();

create index if not exists idx_payment_methods_position on public.payment_methods(position);

alter table public.payment_methods enable row level security;

-- Buyers may read the accounts they are asked to pay into; only admins write.
drop policy if exists payment_methods_read on public.payment_methods;
create policy payment_methods_read on public.payment_methods
  for select using (is_active or public.is_admin(auth.uid()));

drop policy if exists payment_methods_admin_write on public.payment_methods;
create policy payment_methods_admin_write on public.payment_methods
  for all using (public.is_admin(auth.uid()))
  with check (public.is_admin(auth.uid()));

drop trigger if exists set_updated_at on public.payment_methods;
create trigger set_updated_at before update on public.payment_methods
  for each row execute function public.set_updated_at();

-- No seed rows: the payout account numbers belong to the owner, not to a
-- migration, and a wrong number would send buyers' money to a stranger.
