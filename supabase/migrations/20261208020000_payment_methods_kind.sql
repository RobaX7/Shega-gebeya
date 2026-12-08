-- The admin Payment methods screen is only useful if a row can be tied to the
-- buyer channel it replaces (Telebirr vs CBE). Without this, the gateway had
-- no way to know which configured account to show for which method, so newly
-- added accounts never reached checkout.
--
-- Additive and idempotent. Empty/new tables just gain the column.

alter table public.payment_methods
  add column if not exists kind text not null default 'telebirr';

-- Constrain to the two channels the buyer flow and the receipt verifiers know
-- how to handle. New channels would need their own verifier, so they are not
-- accepted here.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payment_methods_kind_check'
  ) then
    alter table public.payment_methods
      add constraint payment_methods_kind_check
      check (kind in ('telebirr', 'cbe'));
  end if;
end $$;

-- Backfill any rows that existed before this column (none expected, but safe).
update public.payment_methods
  set kind = 'telebirr'
  where kind is null and (name ilike '%telebirr%' or name ilike '%tele%');

update public.payment_methods
  set kind = 'cbe'
  where kind is null and (name ilike '%cbe%' or name ilike '%commercial%');

update public.payment_methods
  set kind = 'telebirr'
  where kind is null;

create index if not exists idx_payment_methods_kind_active
  on public.payment_methods(kind, is_active, position);

notify pgrst, 'reload schema';
