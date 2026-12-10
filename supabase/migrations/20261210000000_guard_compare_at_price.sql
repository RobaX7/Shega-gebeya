-- The Toolverio sync job (every 5 minutes, runs as service_role) rewrote
-- compare_at_price = price * 1.2, so a fake discount badge came back on every
-- product after an admin removed it.
-- The sync must keep updating stock and price. It must not touch compare_at_price.
-- Admin and seller writes arrive as 'authenticated', so they still work.

create or replace function public.guard_compare_at_price()
returns trigger
language plpgsql
as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then
    if tg_op = 'INSERT' then
      new.compare_at_price := null;
    else
      new.compare_at_price := old.compare_at_price;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_compare_at_price_insert on public.products;
create trigger guard_compare_at_price_insert
before insert on public.products
for each row execute function public.guard_compare_at_price();

drop trigger if exists guard_compare_at_price_update on public.products;
create trigger guard_compare_at_price_update
before update on public.products
for each row execute function public.guard_compare_at_price();
