alter table public.orders
  add column if not exists gateway_ref text,
  add column if not exists gateway_method text,
  add column if not exists gateway_verified_at timestamptz;

create index if not exists idx_orders_gateway_ref on public.orders(gateway_ref);

create table if not exists public.gateway_orders (
  order_id uuid primary key references public.orders(id) on delete cascade,
  gateway_order_ref text unique not null,
  method text not null,
  created_at timestamptz not null default now()
);
alter table public.gateway_orders enable row level security;
