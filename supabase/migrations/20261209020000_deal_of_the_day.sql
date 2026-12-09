-- An admin pins one product as "Deal of the day" on Home.
-- Run this once in Supabase → SQL Editor.

alter table public.products
  add column if not exists deal_of_day boolean not null default false;

create index if not exists products_deal_of_day_idx
  on public.products (deal_of_day)
  where deal_of_day;
