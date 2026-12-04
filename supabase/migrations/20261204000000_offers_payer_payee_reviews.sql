-- ============================================================================
-- Reviews off, conversation display fallbacks, and payer/payee offers
-- ============================================================================

-- 1. Reviews: data stays, new writes are rejected while the server flag is off.
create table if not exists public.feature_flags (
  key        text primary key,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

insert into public.feature_flags (key, enabled)
values ('reviews_enabled', false)
on conflict (key) do nothing;

-- The flag is server-owned. Clients may not flip reviews back on.
alter table public.feature_flags enable row level security;
revoke all on table public.feature_flags from public;

create or replace function public.reviews_reject_when_disabled()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if not exists (
    select 1 from public.feature_flags
     where key = 'reviews_enabled' and enabled is true
  ) then
    raise exception 'Reviews are currently disabled';
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.reviews') is not null then
    execute 'drop trigger if exists reviews_reject_when_disabled on public.reviews';
    execute 'create trigger reviews_reject_when_disabled before insert or update on public.reviews for each row execute function public.reviews_reject_when_disabled()';
  end if;
end $$;

-- Missing privacy values mean visible, exactly like the client default. Only
-- an explicit false hides the timestamp.
create or replace function public.get_user_presence(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path to public
as $$
declare
  v_shared boolean;
  v_seen timestamptz;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'unauthenticated');
  end if;

  select coalesce(show_online_status, true) into v_shared
    from public.profiles where id = p_user;
  if v_shared is false then
    return jsonb_build_object('shared', false, 'last_seen_at', null);
  end if;

  select last_seen_at into v_seen from public.user_presence where user_id = p_user;
  return jsonb_build_object('shared', true, 'last_seen_at', v_seen);
end;
$$;

revoke all on function public.get_user_presence(uuid) from public;
grant execute on function public.get_user_presence(uuid) to authenticated;

-- 2. Conversation display fallbacks. These make the chat header usable even
--    when the other profile is missing or blocked by RLS.
alter table public.conversations
  add column if not exists buyer_name text,
  add column if not exists seller_name text,
  add column if not exists buyer_avatar_url text,
  add column if not exists seller_avatar_url text;

update public.conversations c
   set buyer_name = coalesce(c.buyer_name, p.full_name),
       buyer_avatar_url = coalesce(c.buyer_avatar_url, p.avatar_url)
  from public.profiles p
 where p.id = c.buyer_id
   and (c.buyer_name is null or c.buyer_avatar_url is null);

update public.conversations c
   set seller_name = coalesce(c.seller_name, p.full_name),
       seller_avatar_url = coalesce(c.seller_avatar_url, p.avatar_url)
  from public.profiles p
 where p.id = c.seller_id
   and (c.seller_name is null or c.seller_avatar_url is null);

-- 3. Offer payer/payee. Legacy rows are the historical seller-created,
--    buyer-paid shape.
alter table public.deals
  add column if not exists payer_id uuid,
  add column if not exists payee_id uuid;

do $$
begin
  perform set_config('shega.deal_rpc', '1', true);
  update public.deals
     set payer_id = coalesce(payer_id, buyer_id),
         payee_id = coalesce(payee_id, seller_id),
         created_by = coalesce(created_by, seller_id)
   where payer_id is null or payee_id is null or created_by is null;
end $$;

create index if not exists deals_payer_idx on public.deals(payer_id);
create index if not exists deals_payee_idx on public.deals(payee_id);

-- 4. Create offer with an explicit payer/payee side.
drop function if exists public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid);

create or replace function public.create_deal_offer(
  p_conversation  uuid,
  p_title         text,
  p_amount        numeric,
  p_note          text default null,
  p_delivery_days int default null,
  p_product_id    uuid default null,
  p_supersedes    uuid default null,
  p_i_am_selling  boolean default true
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
  v_payer    uuid;
  v_payee    uuid;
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

  v_other := case when v_uid = v_conv.buyer_id then v_conv.seller_id else v_conv.buyer_id end;
  if coalesce(p_i_am_selling, true) then
    v_payer := v_other;
    v_payee := v_uid;
  else
    v_payer := v_uid;
    v_payee := v_other;
  end if;

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'superseded', closed_at = now(), updated_at = now()
   where conversation_id = p_conversation
     and status::text = 'pending';

  insert into public.deals
    (buyer_id, seller_id, amount, status, title, note, conversation_id,
     delivery_days, product_id, created_by, payer_id, payee_id, expires_at,
     created_at, updated_at)
  values
    (v_conv.buyer_id, v_conv.seller_id, p_amount, 'pending',
     trim(p_title), nullif(trim(coalesce(p_note, '')), ''), p_conversation,
     p_delivery_days, p_product_id, v_uid, v_payer, v_payee,
     now() + interval '48 hours', now(), now())
  returning id into v_id;

  if p_supersedes is not null then
    update public.deals set superseded_by = v_id where id = p_supersedes;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_other,
    case when p_supersedes is null then 'New offer' else 'Counter-offer' end,
    trim(p_title) || ' — ' || p_amount::text || ' ETB. Open the chat to accept, decline or counter.'
  );

  return json_build_object(
    'success', true,
    'deal_id', v_id,
    'payer_id', v_payer,
    'payee_id', v_payee,
    'expires_at', now() + interval '48 hours'
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

revoke all on function public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid, boolean) from public;
grant execute on function public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid, boolean) to authenticated;

-- 5. Atomic acceptance. Locks the offer, checks the caller cannot accept their
--    own offer, locks and checks the payer's wallet, debits once, writes one
--    escrow row and one wallet ledger row, and flips the offer to paid.
create or replace function public.accept_deal(p_deal_id uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_deal     public.deals;
  v_payer    public.profiles;
  v_creator  uuid;
  v_payer_id uuid;
  v_payee_id uuid;
  v_order_id uuid;
  v_before   numeric;
  v_after    numeric;
  v_rows     int;
  v_title    text;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;

  select * into v_deal from public.deals where id = p_deal_id for update;
  if v_deal is null then
    return json_build_object('error', 'Offer not found');
  end if;
  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;

  -- A retry after the first successful tap is a no-op, not a second charge.
  if v_deal.status::text = 'paid' then
    return json_build_object('success', true, 'already_paid', true,
                             'status', 'paid', 'order_id', v_deal.order_id,
                             'message', 'This offer is already funded');
  end if;
  if v_deal.status::text <> 'pending' then
    return json_build_object('error', 'This offer is no longer pending');
  end if;

  v_creator := coalesce(v_deal.created_by, v_deal.seller_id);
  if v_creator = v_uid then
    return json_build_object('error', 'The sender cannot accept their own offer');
  end if;

  if v_deal.expires_at is not null and v_deal.expires_at < now() then
    perform set_config('shega.deal_rpc', '1', true);
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where id = p_deal_id;
    return json_build_object('error', 'This offer expired. Ask for a new one.');
  end if;

  v_payer_id := coalesce(v_deal.payer_id, v_deal.buyer_id);
  v_payee_id := coalesce(v_deal.payee_id, v_deal.seller_id);
  if v_payer_id is null or v_payee_id is null or v_payer_id = v_payee_id then
    return json_build_object('error', 'This offer has no valid payer');
  end if;
  if coalesce(v_deal.amount, 0) <= 0 then
    return json_build_object('error', 'Invalid offer amount');
  end if;

  select * into v_payer from public.profiles where id = v_payer_id for update;
  if v_payer is null then
    return json_build_object('error', 'The payer account could not be found');
  end if;
  if coalesce(v_payer.balance, 0) < v_deal.amount then
    return json_build_object('error', 'The payer does not have enough balance yet');
  end if;

  v_before := coalesce(v_payer.balance, 0);
  v_title := coalesce(nullif(trim(v_deal.title), ''), 'your offer');

  perform set_config('shega.deal_rpc', '1', true);
  perform set_config('shega.wallet_rpc', '1', true);

  update public.profiles
     set balance = balance - v_deal.amount,
         locked_balance = coalesce(locked_balance, 0) + v_deal.amount,
         withdrawable_balance = least(coalesce(withdrawable_balance, 0),
                                      greatest(balance - v_deal.amount, 0))
   where id = v_payer_id
     and balance >= v_deal.amount;
  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'The payer does not have enough balance yet';
  end if;

  select coalesce(balance, 0) into v_after from public.profiles where id = v_payer_id;
  if v_after <> v_before - v_deal.amount then
    raise exception 'Wallet update was blocked — no funds were taken. Please try again.';
  end if;

  begin
    insert into public.orders (user_id, status, total)
    values (v_payer_id, 'processing', v_deal.amount)
    returning id into v_order_id;

    insert into public.order_items (order_id, product_name, unit_price, quantity, status)
    values (v_order_id, v_title, v_deal.amount, 1, 'pending');
  exception when others then
    v_order_id := null;
  end;

  insert into public.escrow_ledger (deal_id, buyer_id, seller_id, amount, action, actor_id)
  values (p_deal_id, v_deal.buyer_id, v_deal.seller_id, v_deal.amount, 'lock', v_uid);

  insert into public.wallet_transactions (user_id, amount, type, reason, order_id)
  values (v_payer_id, v_deal.amount, 'debit',
          'Escrow hold — deal ' || substr(p_deal_id::text, 1, 8), v_order_id);

  update public.deals
     set status = 'paid', order_id = v_order_id, updated_at = now()
   where id = p_deal_id;

  if v_deal.conversation_id is not null then
    update public.conversations set last_message_at = now() where id = v_deal.conversation_id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (v_payer_id,
          v_deal.amount::text || ' ETB held in escrow',
          'Your payment for "' || v_title || '" is held safely until delivery is confirmed.');

  insert into public.notifications (user_id, title, body)
  values (v_payee_id,
          'Offer accepted — funds held',
          v_deal.amount::text || ' ETB for "' || v_title || '" is now held in escrow.');

  return json_build_object(
    'success', true,
    'status', 'paid',
    'message', v_deal.amount::text || ' ETB locked in escrow',
    'order_id', v_order_id,
    'payer_id', v_payer_id,
    'payee_id', v_payee_id,
    'balance', v_after
  );
exception when unique_violation then
  return json_build_object('error', 'This offer has already been paid');
when others then
  if sqlerrm = 'The payer does not have enough balance yet' then
    return json_build_object('error', sqlerrm);
  end if;
  raise;
end;
$$;

revoke all on function public.accept_deal(uuid) from public;
grant execute on function public.accept_deal(uuid) to authenticated;
