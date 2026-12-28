create or replace function public.transfer_notify_offer_accepted()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_d public.deals;
begin
  if new.status is distinct from old.status and new.status = 'ownership_verified' then
    select * into v_d from public.deals where id = new.deal_id;
    if v_d is not null then
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Offer accepted', 'Offer accepted. Join and pay.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_notify_offer_accepted on public.transfer_offers;
create trigger transfer_notify_offer_accepted
  after update on public.transfer_offers
  for each row execute function public.transfer_notify_offer_accepted();