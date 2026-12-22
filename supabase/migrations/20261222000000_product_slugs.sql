-- Add a unique slug column to products for clean URLs.
-- Slug is generated once on insert and never changes on rename.

alter table public.products
  add column if not exists slug text;

create or replace function public.slugify_product_name(input text)
returns text
language plpgsql
immutable
as $$
declare
  s text;
begin
  s := lower(coalesce(input, ''));
  s := regexp_replace(s, '[^a-z0-9]+', '-', 'g');
  s := regexp_replace(s, '^-+|-+$', '', 'g');
  if s = '' then s := 'product'; end if;
  return left(s, 80);
end;
$$;

-- Backfill existing products. Names that collide get -2, -3, ...
do $$
declare
  r record;
  base text;
  candidate text;
  n int;
begin
  for r in
    select id, name from public.products
     where slug is null
     order by created_at, id
  loop
    base := public.slugify_product_name(r.name);
    candidate := base;
    n := 2;
    while exists (select 1 from public.products where slug = candidate) loop
      candidate := base || '-' || n;
      n := n + 1;
    end loop;
    update public.products set slug = candidate where id = r.id;
  end loop;
end
$$;

create or replace function public.products_set_slug()
returns trigger
language plpgsql
as $$
declare
  base text;
  candidate text;
  n int;
begin
  if new.slug is null or new.slug = '' then
    base := public.slugify_product_name(new.name);
    candidate := base;
    n := 2;
    while exists (select 1 from public.products where slug = candidate) loop
      candidate := base || '-' || n;
      n := n + 1;
    end loop;
    new.slug := candidate;
  end if;
  return new;
end;
$$;

drop trigger if exists products_set_slug_before_insert on public.products;
create trigger products_set_slug_before_insert
  before insert on public.products
  for each row execute function public.products_set_slug();

alter table public.products alter column slug set not null;
create unique index if not exists products_slug_key on public.products(slug);
