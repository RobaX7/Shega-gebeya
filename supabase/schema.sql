-- Shega Gebeya — complete schema (paste into Supabase SQL Editor)

create extension if not exists "pgcrypto";
create extension if not exists pg_trgm;

do $$ begin create type user_role as enum ('user', 'admin'); exception when duplicate_object then null; end $$;
do $$ begin create type order_status as enum ('pending','payment_pending','paid','processing','completed','cancelled','refunded'); exception when duplicate_object then null; end $$;
do $$ begin create type wallet_tx_type as enum ('credit','debit','refund','purchase'); exception when duplicate_object then null; end $$;
do $$ begin create type digital_content_type as enum ('file','license_key','activation_code','text','link','credentials'); exception when duplicate_object then null; end $$;

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text, phone text, avatar_url text,
  balance numeric(12,2) not null default 0 check (balance >= 0),
  role user_role not null default 'user',
  is_disabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_profiles_role on profiles(role);
create index if not exists idx_profiles_email on profiles(email);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null, slug text not null unique, image_url text,
  position int not null default 0, is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_categories_position on categories(position);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null, description text not null default '',
  price numeric(12,2) not null check (price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= 0),
  slug text not null unique,
  category_id uuid references categories(id) on delete set null,
  stock int not null default 0 check (stock >= 0),
  images text[] not null default '{}', thumbnail text, brand text, sku text unique,
  is_active boolean not null default true, is_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_products_category on products(category_id);
create index if not exists idx_products_active on products(is_active);
create index if not exists idx_products_featured on products(is_featured);
create index if not exists idx_products_name_trgm on products using gin (name gin_trgm_ops);
create index if not exists idx_products_desc_trgm on products using gin (description gin_trgm_ops);

create table if not exists product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  url text not null, position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_product_images_product on product_images(product_id);

create table if not exists digital_products (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  content_type digital_content_type not null,
  content text, storage_path text,
  created_at timestamptz not null default now()
);
create index if not exists idx_digital_products_product on digital_products(product_id);

create table if not exists digital_product_items (
  id uuid primary key default gen_random_uuid(),
  digital_product_id uuid not null references digital_products(id) on delete cascade,
  payload text not null,
  assigned_user_id uuid references profiles(id) on delete set null,
  assigned_order_id uuid,
  assigned_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_dpi_dp on digital_product_items(digital_product_id);
create index if not exists idx_dpi_assigned on digital_product_items(assigned_user_id);
create unique index if not exists uq_dpi_payload_per_dp on digital_product_items(digital_product_id, payload);

create table if not exists favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(user_id, product_id)
);
create index if not exists idx_favorites_user on favorites(user_id);

create table if not exists cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  quantity int not null default 1 check (quantity > 0),
  created_at timestamptz not null default now(),
  unique(user_id, product_id)
);
create index if not exists idx_cart_user on cart_items(user_id);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  status order_status not null default 'pending',
  subtotal numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  payment_reference text, paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_orders_user on orders(user_id);
create index if not exists idx_orders_status on orders(status);
create index if not exists idx_orders_ref on orders(payment_reference);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid not null references products(id) on delete restrict,
  product_name text not null, unit_price numeric(12,2) not null,
  quantity int not null check (quantity > 0),
  created_at timestamptz not null default now()
);
create index if not exists idx_order_items_order on order_items(order_id);

create table if not exists payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null default 'telebirr',
  reference text not null unique,
  provider_txn_id text,
  amount numeric(12,2) not null,
  status text not null default 'created',
  raw_request jsonb, raw_response jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_payments_order on payments(order_id);

create table if not exists wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  amount numeric(12,2) not null,
  type wallet_tx_type not null,
  reason text, order_id uuid references orders(id) on delete set null,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_wallet_user on wallet_transactions(user_id);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null, body text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_user on notifications(user_id);

create table if not exists admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references profiles(id) on delete set null,
  action text not null, target_type text, target_id text,
  metadata jsonb, created_at timestamptz not null default now()
);

-- helpers
create or replace function set_updated_at() returns trigger as $$
begin new.updated_at = now(); return new; end;
$$ language plpgsql;

drop trigger if exists trg_profiles_updated on profiles;
create trigger trg_profiles_updated before update on profiles for each row execute function set_updated_at();
drop trigger if exists trg_categories_updated on categories;
create trigger trg_categories_updated before update on categories for each row execute function set_updated_at();
drop trigger if exists trg_products_updated on products;
create trigger trg_products_updated before update on products for each row execute function set_updated_at();
drop trigger if exists trg_orders_updated on orders;
create trigger trg_orders_updated before update on orders for each row execute function set_updated_at();
drop trigger if exists trg_payments_updated on payments;
create trigger trg_payments_updated before update on payments for each row execute function set_updated_at();

create or replace function handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', null), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create or replace function is_admin(uid uuid) returns boolean as $$
  select exists(select 1 from profiles where id = uid and role = 'admin' and is_disabled = false);
$$ language sql stable security definer;

-- RLS
alter table profiles enable row level security;
alter table categories enable row level security;
alter table products enable row level security;
alter table product_images enable row level security;
alter table digital_products enable row level security;
alter table digital_product_items enable row level security;
alter table favorites enable row level security;
alter table cart_items enable row level security;
alter table orders enable row level security;
alter table order_items enable row level security;
alter table payments enable row level security;
alter table wallet_transactions enable row level security;
alter table notifications enable row level security;
alter table admin_audit_logs enable row level security;

drop policy if exists profiles_self_read on profiles;
create policy profiles_self_read on profiles for select using (auth.uid() = id or is_admin(auth.uid()));
drop policy if exists profiles_self_insert on profiles;
create policy profiles_self_insert on profiles for insert with check (auth.uid() = id);
drop policy if exists profiles_self_update on profiles;
create policy profiles_self_update on profiles for update using (auth.uid() = id or is_admin(auth.uid()));
drop policy if exists profiles_admin_all on profiles;
create policy profiles_admin_all on profiles for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists categories_read on categories;
create policy categories_read on categories for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists categories_admin on categories;
create policy categories_admin on categories for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists products_read on products;
create policy products_read on products for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists products_admin on products;
create policy products_admin on products for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists product_images_read on product_images;
create policy product_images_read on product_images for select using (true);
drop policy if exists product_images_admin on product_images;
create policy product_images_admin on product_images for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists dp_admin on digital_products;
create policy dp_admin on digital_products for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists dpi_admin on digital_product_items;
create policy dpi_admin on digital_product_items for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists fav_self on favorites;
create policy fav_self on favorites for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists cart_self on cart_items;
create policy cart_self on cart_items for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists orders_self_read on orders;
create policy orders_self_read on orders for select using (auth.uid() = user_id or is_admin(auth.uid()));
drop policy if exists orders_self_insert on orders;
create policy orders_self_insert on orders for insert with check (auth.uid() = user_id);
drop policy if exists orders_admin_write on orders;
create policy orders_admin_write on orders for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists oi_read on order_items;
create policy oi_read on order_items for select using (
  exists(select 1 from orders o where o.id = order_items.order_id and (o.user_id = auth.uid() or is_admin(auth.uid())))
);
drop policy if exists oi_self_insert on order_items;
create policy oi_self_insert on order_items for insert with check (
  exists(select 1 from orders o where o.id = order_items.order_id and o.user_id = auth.uid())
);
drop policy if exists oi_admin on order_items;
create policy oi_admin on order_items for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists payments_admin on payments;
create policy payments_admin on payments for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));
drop policy if exists payments_self_read on payments;
create policy payments_self_read on payments for select using (auth.uid() = user_id);

drop policy if exists wallet_self_read on wallet_transactions;
create policy wallet_self_read on wallet_transactions for select using (auth.uid() = user_id or is_admin(auth.uid()));
drop policy if exists wallet_admin_write on wallet_transactions;
create policy wallet_admin_write on wallet_transactions for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists notif_self on notifications;
create policy notif_self on notifications for select using (auth.uid() = user_id);
drop policy if exists notif_self_update on notifications;
create policy notif_self_update on notifications for update using (auth.uid() = user_id);
drop policy if exists notif_admin on notifications;
create policy notif_admin on notifications for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop policy if exists audit_admin on admin_audit_logs;
create policy audit_admin on admin_audit_logs for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

-- admin RPC
create or replace function admin_adjust_balance(p_user uuid, p_amount numeric, p_reason text) returns void as $$
declare v_actor uuid := auth.uid();
begin
  if not is_admin(v_actor) then raise exception 'not admin'; end if;
  update profiles set balance = balance + p_amount where id = p_user;
  insert into wallet_transactions (user_id, amount, type, reason, created_by)
  values (p_user, p_amount, case when p_amount >= 0 then 'credit' else 'debit' end, p_reason, v_actor);
  insert into admin_audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_actor, 'balance_adjust', 'user', p_user::text, jsonb_build_object('amount', p_amount, 'reason', p_reason));
end;
$$ language plpgsql security definer;

-- deliver_order (called by webhook)
create or replace function deliver_order(p_order uuid) returns void as $$
declare r record; v_item record; v_needed int;
begin
  perform 1 from orders where id = p_order for update;
  for v_item in select * from order_items where order_id = p_order loop
    v_needed := v_item.quantity;
    for r in
      select dpi.id from digital_product_items dpi
        join digital_products dp on dp.id = dpi.digital_product_id
       where dp.product_id = v_item.product_id
         and dpi.assigned_user_id is null
       order by dpi.created_at
       limit v_needed
       for update skip locked
    loop
      update digital_product_items
         set assigned_user_id = (select user_id from orders where id = p_order),
             assigned_order_id = p_order,
             assigned_at = now()
       where id = r.id;
      v_needed := v_needed - 1;
      exit when v_needed <= 0;
    end loop;
    update products set stock = greatest(stock - v_item.quantity, 0) where id = v_item.product_id;
  end loop;
  update orders set status = 'completed' where id = p_order;
  insert into notifications (user_id, title, body)
  select user_id, 'Purchase complete', 'Your digital products are ready in My Products.'
    from orders where id = p_order;
end;
$$ language plpgsql security definer;

-- my_products view (respects RLS via security_invoker)
create or replace view my_products as
select dpi.id, dpi.assigned_order_id as order_id, dp.product_id, p.name as product_name,
       dp.id as digital_product_id, dp.content_type, dp.content, dp.storage_path,
       dpi.payload, dpi.assigned_at as created_at
from digital_product_items dpi
join digital_products dp on dp.id = dpi.digital_product_id
join products p on p.id = dp.product_id
where dpi.assigned_user_id = auth.uid();

alter view my_products set (security_invoker = true);

-- storage buckets
insert into storage.buckets (id, name, public) values
  ('product-images', 'product-images', true),
  ('category-images', 'category-images', true),
  ('avatars', 'avatars', true),
  ('digital-files', 'digital-files', false)
on conflict (id) do nothing;

drop policy if exists storage_product_images_read on storage.objects;
create policy storage_product_images_read on storage.objects for select using (bucket_id = 'product-images');
drop policy if exists storage_product_images_admin on storage.objects;
create policy storage_product_images_admin on storage.objects for all
  using (bucket_id = 'product-images' and is_admin(auth.uid()))
  with check (bucket_id = 'product-images' and is_admin(auth.uid()));

drop policy if exists storage_category_images_read on storage.objects;
create policy storage_category_images_read on storage.objects for select using (bucket_id = 'category-images');
drop policy if exists storage_category_images_admin on storage.objects;
create policy storage_category_images_admin on storage.objects for all
  using (bucket_id = 'category-images' and is_admin(auth.uid()))
  with check (bucket_id = 'category-images' and is_admin(auth.uid()));

drop policy if exists storage_avatars_read on storage.objects;
create policy storage_avatars_read on storage.objects for select using (bucket_id = 'avatars');
drop policy if exists storage_avatars_user on storage.objects;
create policy storage_avatars_user on storage.objects for all
  using (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1])
  with check (bucket_id = 'avatars' and auth.uid()::text = (storage.foldername(name))[1]);

drop policy if exists storage_digital_admin on storage.objects;
create policy storage_digital_admin on storage.objects for all
  using (bucket_id = 'digital-files' and is_admin(auth.uid()))
  with check (bucket_id = 'digital-files' and is_admin(auth.uid()));

-- bootstrap first admin (only flips if profile already exists)
do $$ begin
  if exists (select 1 from profiles where email = 'robelteshome047@gmail.com') then
    update profiles set role = 'admin' where email = 'robelteshome047@gmail.com';
  end if;
end $$;

-- home page hero images (Admin → Hero images)
create table if not exists hero_slides (
  id uuid primary key default gen_random_uuid(),
  placement text not null default 'mobile' check (placement in ('mobile','desktop')),
  image text not null, link text not null default '/', label text not null default '',
  position int not null default 0, is_active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists idx_hero_slides_placement on hero_slides(placement, position);
alter table hero_slides enable row level security;
drop policy if exists hero_slides_read on hero_slides;
create policy hero_slides_read on hero_slides for select using (is_active = true or is_admin(auth.uid()));
drop policy if exists hero_slides_admin on hero_slides;
create policy hero_slides_admin on hero_slides for all using (is_admin(auth.uid())) with check (is_admin(auth.uid()));
drop trigger if exists trg_hero_slides_updated on hero_slides;
create trigger trg_hero_slides_updated before update on hero_slides for each row execute function set_updated_at();

-- seed the built-in hero images once, so the admin can replace, delete and reorder them
insert into hero_slides (placement, image, link, label, position, is_active)
select v.placement, v.image, v.link, v.label, v.position, true
from (values
  ('mobile',  '/hero-1-shop.webp',  '/categories', 'Shop smarter, live better', 0),
  ('mobile',  '/hero-2-etb.webp',   '/search',     'Pay with ETB for international subscriptions', 1),
  ('mobile',  '/hero-3-track.webp', '/orders',     'Track your orders and get fast support', 2),
  ('desktop', '/hero-banner.jpg',   '',            'Desktop hero', 0)
) as v(placement, image, link, label, position)
where not exists (select 1 from hero_slides);
