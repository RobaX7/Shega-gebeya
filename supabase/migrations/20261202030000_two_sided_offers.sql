-- Custom offers from BOTH sides of a private chat, with counter-offers.
--
-- The escrow machinery is untouched: the buyer always pays, accept_deal still
-- locks the row, checks the balance and writes one escrow lock. This migration
-- only removes the seller-only restriction and adds the fields/statuses the
-- offer card needs:
--   * delivery_days, product_id, created_by, expires_at;
--   * 48-hour expiry;
--   * 'declined', 'expired', 'superseded' are plain text statuses, so no enum
--     change is needed.
--
-- Additive and idempotent.

alter table public.deals
  add column if not exists delivery_days int,
  add column if not exists product_id    uuid references public.products(id) on delete set null,
  add column if not exists created_by    uuid,
  add column if not exists expires_at    timestamptz,
  add column if not exists superseded_by uuid;

create index if not exists deals_expires_at_idx on public.deals(expires_at);
create index if not exists deals_conversation_status_idx on public.deals(conversation_id, status);

-- Older offers keep working: stamp their creator (the seller, historically) and
-- give pending rows a fresh 48-hour window so nothing expires retroactively.
do $$
begin
  -- The deals write guard only allows changes made by the deal RPCs.
  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set created_by = coalesce(created_by, seller_id)
   where created_by is null;

  update public.deals
     set expires_at = coalesce(expires_at, created_at + interval '48 hours')
   where expires_at is null;
end $$;

-- Expire stale pending offers. Safe to call at any time.
create or replace function public.expire_deal_offers()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  -- The deals write guard only allows changes made by the deal RPCs.
  perform set_config('shega.deal_rpc', '1', true);

  with expired as (
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where status::text = 'pending'
       and expires_at is not null
       and expires_at < now()
    returning id
  )
  select count(*) into v_count from expired;
  return coalesce(v_count, 0);
end;
$$;

grant execute on function public.expire_deal_offers() to authenticated;

-- Drop the old 4-argument signature so a 4-argument call cannot be ambiguous.
drop function if exists public.create_deal_offer(uuid, text, numeric, text);

create or replace function public.create_deal_offer(
  p_conversation  uuid,
  p_title         text,
  p_amount        numeric,
  p_note          text default null,
  p_delivery_days int default null,
  p_product_id    uuid default null,
  p_supersedes    uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_conv     public.conversations;
  v_id       uuid;
  v_other    uuid;
  v_previous public.deals;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return json_build_object('error', 'Conversation not found');
  end if;
  if (v_conv.kind is not null and v_conv.kind <> 'direct')
     or v_conv.buyer_id is null or v_conv.seller_id is null then
    return json_build_object('error', 'Offers are only available in a private chat');
  end if;
  if v_uid <> v_conv.buyer_id and v_uid <> v_conv.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;
  if v_conv.buyer_id = v_conv.seller_id then
    return json_build_object('error', 'Invalid conversation');
  end if;

  if p_amount is null or p_amount <= 0 then
    return json_build_object('error', 'Enter a price greater than 0');
  end if;
  if p_amount > 10000000 then
    return json_build_object('error', 'That price is too high. The maximum is 10,000,000 ETB');
  end if;
  if length(trim(coalesce(p_title, ''))) < 2 then
    return json_build_object('error', 'Give the offer a short title');
  end if;
  if length(trim(coalesce(p_title, ''))) > 120 then
    return json_build_object('error', 'Keep the title under 120 characters');
  end if;
  if length(coalesce(p_note, '')) > 600 then
    return json_build_object('error', 'Keep the description under 600 characters');
  end if;
  if p_delivery_days is not null and (p_delivery_days < 1 or p_delivery_days > 365) then
    return json_build_object('error', 'Delivery time needs to be between 1 and 365 days');
  end if;

  if p_product_id is not null then
    if not exists (
      select 1 from public.products
       where id = p_product_id and seller_id = v_conv.seller_id
    ) then
      return json_build_object('error', 'That product is not sold by this seller');
    end if;
  end if;

  perform public.expire_deal_offers();

  -- Countering supersedes the previous offer instead of stacking two live ones.
  if p_supersedes is not null then
    select * into v_previous from public.deals where id = p_supersedes for update;
    if v_previous is null or v_previous.conversation_id <> p_conversation then
      return json_build_object('error', 'That offer is no longer available');
    end if;
    if v_previous.status::text <> 'pending' then
      return json_build_object('error', 'Only a pending offer can be countered');
    end if;
    if v_previous.created_by = v_uid then
      return json_build_object('error', 'You cannot counter your own offer');
    end if;
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'superseded', closed_at = now(), updated_at = now()
   where conversation_id = p_conversation
     and status::text = 'pending';

  insert into public.deals
    (buyer_id, seller_id, amount, status, title, note, conversation_id,
     delivery_days, product_id, created_by, expires_at, created_at, updated_at)
  values
    (v_conv.buyer_id, v_conv.seller_id, p_amount, 'pending',
     trim(p_title), nullif(trim(coalesce(p_note, '')), ''), p_conversation,
     p_delivery_days, p_product_id, v_uid, now() + interval '48 hours', now(), now())
  returning id into v_id;

  if p_supersedes is not null then
    update public.deals set superseded_by = v_id where id = p_supersedes;
  end if;

  v_other := case when v_uid = v_conv.buyer_id then v_conv.seller_id else v_conv.buyer_id end;

  insert into public.notifications (user_id, title, body)
  values (
    v_other,
    case when p_supersedes is null then 'New offer' else 'Counter-offer' end,
    trim(p_title) || ' — ' || p_amount::text || ' ETB. Open the chat to accept, decline or counter.'
  );

  return json_build_object('success', true, 'deal_id', v_id, 'expires_at', now() + interval '48 hours');
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

grant execute on function public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid) to authenticated;

-- Declining now records 'declined' and tells the person who sent the offer.
create or replace function public.decline_deal(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid    uuid := auth.uid();
  v_deal   public.deals;
  v_other  uuid;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Offer not found');
  end if;
  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your offer');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'Only a pending offer can be declined');
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'declined', closed_at = now(), updated_at = now()
   where id = p_deal;

  v_other := case when v_uid = v_deal.created_by then
                    case when v_uid = v_deal.buyer_id then v_deal.seller_id else v_deal.buyer_id end
                  else v_deal.created_by end;

  if v_other is not null then
    insert into public.notifications (user_id, title, body)
    values (v_other, 'Offer declined',
            coalesce(nullif(trim(v_deal.title), ''), 'Your offer') || ' was declined.');
  end if;

  return json_build_object('success', true, 'message', 'Offer declined');
end;
$$;

-- An expired offer can never be paid, even if a client skipped the sweep.
create or replace function public.deals_block_expired_accept()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status::text = 'paid'
     and old.status::text = 'pending'
     and old.expires_at is not null
     and old.expires_at < now() then
    raise exception 'This offer expired. Ask for a new one.';
  end if;
  return new;
end;
$$;

drop trigger if exists deals_block_expired_accept on public.deals;
create trigger deals_block_expired_accept
  before update on public.deals
  for each row execute function public.deals_block_expired_accept();

-- Both parties may read the offers in their own conversations (unchanged
-- intent; restated so a fresh environment has the same rule).
drop policy if exists deals_read on public.deals;
create policy deals_read on public.deals
  for select using (
    auth.uid() = buyer_id or auth.uid() = seller_id or public.is_admin(auth.uid())
  );
