-- Normalize payment_methods.kind based on name/account shape.
-- The `kind` column has a wrong default ('telebirr'), so a row added as
-- "CBE" could be stored as kind='telebirr' and be misread by older clients.
-- Recompute kind for every existing row from its name/number. Idempotent.
update public.payment_methods
set kind = case
  when lower(name) like '%cbe%' or lower(name) like '%commercial%' then 'cbe'
  when regexp_replace(account_number, '\D', '', 'g') like '1000%' then 'cbe'
  else 'telebirr'
end
where kind is null
   or kind not in ('telebirr', 'cbe')
   or kind <> case
        when lower(name) like '%cbe%' or lower(name) like '%commercial%' then 'cbe'
        when regexp_replace(account_number, '\D', '', 'g') like '1000%' then 'cbe'
        else 'telebirr'
      end;

notify pgrst, 'reload schema';
