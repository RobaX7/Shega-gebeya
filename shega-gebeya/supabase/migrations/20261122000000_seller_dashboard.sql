-- Seller Dashboard v1 — money loop
-- Run this in Supabase SQL Editor

-- 1. Extend user_role enum with 'seller'
do $$ begin
  alter type user_role add value if not exists 'seller';
exception when duplicate_object then null;
end $$;

-- 2. Seller status for profiles (existing users stay 'none')
do $$ begin
  create type seller_status as enum ('none', 'pending', 'approved', 'rejected');
exception when duplicate_object then null;
end $$;

alter table profiles
  add column if not exists seller_status seller_status not null default 'none',
  add column if not exists seller_balance numeric(12,2) not null default 0 check (seller_balance >= 0),
  add column if not exists seller_earnings_total numeric(12,2) not null default 0 check (seller_earnings_total >= 0),
  add column if not exists seller_rejection_reason text,
  add column if not exists seller_phone text,
  add column if not exists seller_telegram text,
  add column if not exists seller_description text;

create index if not exists idx_profiles_seller_status on profiles(seller_status);

-- 3. Seller applications
create table if not exists seller_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  full_name text not null,
  phone text not null,
  telegram text,
  what_they_sell text not null,
  status seller_status not null default 'pending',
  admin_notes text,
  reviewed_by uuid references profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_seller_apps_user on seller_applications(user_id);
create index if not exists idx_seller_apps_status on seller_applications(status);

-- 4. Seller payouts
create table if not exists seller_payouts (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  method text not null default 'telebirr', -- telebirr, cbe, bank
  account_info text not null, -- phone number or bank account
  status text not null default 'pending', -- pending, completed, rejected
  admin_notes text,
  processed_by uuid references profiles(id) on delete set null,
  processed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_seller_payouts_seller on seller_payouts(seller_id);
create index if not exists idx_seller_payouts_status on seller_payouts(status);

-- 5. Extend products for sellers
do $$ begin
  create type product_approval_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null;
end $$;

alter table products
  add column if not exists seller_id uuid references profiles(id) on delete set null,
  add column if not exists approval_status product_approval_status not null default 'approved',
  add column if not exists rejection_reason text,
  add column if not exists commission_rate numeric(5,2) not null default 10.00 check (commission_rate >= 0 and commission_rate <= 100);

create index if not exists idx_products_seller on products(seller_id);
create index if not exists idx_products_approval on products(approval_status);

-- 6. Extend digital_products for sellers
alter table digital_products
  add column if not exists seller_id uuid references profiles(id) on delete set null;

create index if not exists idx_digital_products_seller on digital_products(seller_id);

-- 7. Triggers
drop trigger if exists trg_seller_applications on seller_applications;
create trigger trg_seller_applications before update on seller_applications
  for each row execute function set_updated_at();

drop trigger if exists trg_seller_payouts on seller_payouts;
create trigger trg_seller_payouts before update on seller_payouts
  for each row execute function set_updated_at();

-- 8. RLS policies
alter table seller_applications enable row level security;
alter table seller_payouts enable row level security;

drop policy if exists seller_apps_self on seller_applications;
create policy seller_apps_self on seller_applications for all
  using (auth.uid() = user_id or is_admin(auth.uid()))
  with check (auth.uid() = user_id);

drop policy if exists seller_payouts_self on seller_payouts;
create policy seller_payouts_self on seller_payouts for all
  using (auth.uid() = seller_id or is_admin(auth.uid()))
  with check (auth.uid() = seller_id);

-- 9. Update products policies to allow sellers
drop policy if exists products_read on products;
create policy products_read on products for select
  using (is_active = true and approval_status = 'approved' or auth.uid() = seller_id or is_admin(auth.uid()));

drop policy if exists products_seller on products;
create policy products_seller on products for all
  using (auth.uid() = seller_id and approval_status != 'approved' or is_admin(auth.uid()))
  with check (auth.uid() = seller_id or is_admin(auth.uid()));

-- 10. Update digital_products policies
drop policy if exists dp_admin on digital_products;
create policy dp_admin on digital_products for all
  using (is_admin(auth.uid()) or auth.uid() = seller_id)
  with check (is_admin(auth.uid()) or auth.uid() = seller_id);

-- 11. Helper: is_seller function
create or replace function is_seller(user_uuid uuid) returns boolean as $$
begin
  return exists (
    select 1 from profiles
    where id = user_uuid and seller_status = 'approved'
  );
end;
$$ language plpgsql security definer;

-- 12. Auto-update profile when application approved/rejected
create or replace function handle_seller_application() returns trigger as $$
begin
  if new.status = 'approved' and old.status != 'approved' then
    update profiles set
      seller_status = 'approved',
      role = 'seller',
      updated_at = now()
    where id = new.user_id;
  elsif new.status = 'rejected' and old.status != 'rejected' then
    update profiles set
      seller_status = 'rejected',
      seller_rejection_reason = new.admin_notes,
      updated_at = now()
    where id = new.user_id;
  end if;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists trg_seller_app_decision on seller_applications;
create trigger trg_seller_app_decision after update on seller_applications
  for each row execute function handle_seller_application();

-- 13. Commission deduction on order completion
create or replace function process_seller_earnings(p_order_id uuid) returns void as $$
declare
  v_item record;
  v_seller_id uuid;
  v_price numeric(12,2);
  v_commission numeric(5,2);
  v_earning numeric(12,2);
begin
  for v_item in
    select oi.product_id, oi.unit_price, oi.quantity
    from order_items oi
    where oi.order_id = p_order_id
  loop
    select seller_id, price, commission_rate into v_seller_id, v_price, v_commission
    from products where id = v_item.product_id and seller_id is not null;

    if v_seller_id is not null then
      v_earning := (v_item.unit_price * v_item.quantity) * (1 - v_commission / 100);
      update profiles set
        seller_balance = seller_balance + v_earning,
        seller_earnings_total = seller_earnings_total + v_earning,
        updated_at = now()
      where id = v_seller_id;

      insert into wallet_transactions (user_id, amount, type, reason, order_id)
      values (v_seller_id, v_earning, 'credit', 'Sale commission from order ' || p_order_id, p_order_id);
    end if;
  end loop;
end;
$$ language plpgsql security definer;