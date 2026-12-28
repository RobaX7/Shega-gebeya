create or replace function public.transfer_start_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    update public.transfer_offers
       set status = case when status = 'ownership_verified' then 'transfer_pending' else status end,
           -- Always 24 hours from payment.
           transfer_deadline = now() + interval '24 hours',
           updated_at = now()
     where deal_id = new.id
    returning * into v_t;

    if v_t.method in ('telegram_channel', 'telegram_group') then
      insert into public.notifications (user_id, title, body)
      values (new.seller_id, 'Buyer paid',
              'Buyer paid. Transfer ownership to ' ||
              coalesce('@' || v_t.buyer_tg_username, 'the buyer') || '.');
      insert into public.notifications (user_id, title, body)
      values (new.seller_id, 'Transfer within 24 hours',
              'The money is in escrow. Transfer "' || v_t.asset_ref ||
              '" to the locked buyer account within 24 hours. Do not remove @MelaSeek_verify_bot.');
      insert into public.notifications (user_id, title, body)
      values (new.buyer_id, 'Keep @MelaSeek_verify_bot in the channel',
              'The seller must transfer within 24 hours. If the deadline is missed, the deal freezes for support review.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_start_window on public.deals;
create trigger transfer_start_window
  after update on public.deals
  for each row execute function public.transfer_start_window();