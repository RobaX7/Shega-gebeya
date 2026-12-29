-- P2P USDT: tied to the chat room, and no KYC gate.
--
-- Changes:
--   1. p2p_usdt_offers.conversation_id holds the chat the offer was made in.
--   2. p2p_usdt_offer_create accepts a conversation and takes the other person
--      in that chat as the buyer.
--   3. The identity (KYC) gate is removed: the table, its functions and every
--      check in create / accept / limits.
--   4. p2p_usdt_chat_offers() feeds the cards inside the chat room.
--
-- Additive and idempotent.

-- 1. Conversation link.
alter table public.p2p_usdt_offers
  add column if not exists conversation_id uuid;

create index if not exists p2p_usdt_offers_conversation_idx
  on public.p2p_usdt_offers(conversation_id, created_at desc);

-- 2. Remove the KYC gate completely.
drop function if exists public.p2p_usdt_kyc_submit(text, text, text, text, text, text);
drop function if exists public.p2p_usdt_kyc_review(uuid, text, text);
drop function if exists public.p2p_usdt_kyc_ok(uuid);
drop table if exists public.p2p_usdt_kyc;

-- 3. Limits without kyc_status.
create or replace function public.p2p_usdt_limits()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_s   public.p2p_usdt_settings;
  v_used numeric := 0;
begin
  select * into v_s from public.p2p_usdt_settings where id = 'main';
  if v_s is null then
    return jsonb_build_object('error', 'USDT limits are not configured');
  end if;
  if v_uid is not null then
    select coalesce(sum(usdt_amount), 0) into v_used
      from public.p2p_usdt_offers
     where (seller_id = v_uid or buyer_id = v_uid)
       and created_at >= date_trunc('day', now())
       and status not in ('cancelled', 'expired');
  end if;
  return jsonb_build_object(
    'enabled', v_s.enabled,
    'min_usdt', v_s.min_usdt,
    'max_usdt', v_s.max_usdt,
    'daily_limit_usdt', v_s.daily_limit_usdt,
    'verification_timeout_hours', v_s.verification_timeout_hours,
    'offer_expiry_hours', v_s.offer_expiry_hours,
    'used_today_usdt', v_used,
    'remaining_today_usdt', greatest(v_s.daily_limit_usdt - v_used, 0)
  );
end;
$$;

revoke all on function public.p2p_usdt_limits() from public;
grant execute on function public.p2p_usdt_limits() to authenticated;

-- 4. Create offer: no KYC, and a chat conversation picks the buyer.
drop function if exists public.p2p_usdt_offer_create(text, numeric, numeric, text, text, text);

create or replace function public.p2p_usdt_offer_create(
  p_buyer_input  text,
  p_usdt_amount  numeric,
  p_rate_etb     numeric,
  p_note         text default null,
  p_ip           text default null,
  p_user_agent   text default null,
  p_conversation uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  v_s      public.p2p_usdt_settings;
  v_conv   public.conversations;
  v_target jsonb;
  v_buyer  uuid;
  v_used   numeric := 0;
  v_id     uuid;
  v_name   text;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;

  select * into v_s from public.p2p_usdt_settings where id = 'main';
  if v_s is null or not v_s.enabled then
    return jsonb_build_object('error', 'USDT trading is turned off right now');
  end if;

  if p_usdt_amount is null or p_usdt_amount <= 0 then
    return jsonb_build_object('error', 'Enter the USDT amount');
  end if;
  if p_rate_etb is null or p_rate_etb <= 0 then
    return jsonb_build_object('error', 'Enter the rate in ETB per USDT');
  end if;
  if p_usdt_amount < v_s.min_usdt then
    return jsonb_build_object('error', 'The smallest offer is ' || v_s.min_usdt::text || ' USDT');
  end if;
  if p_usdt_amount > v_s.max_usdt then
    return jsonb_build_object('error', 'The largest offer is ' || v_s.max_usdt::text || ' USDT');
  end if;

  select coalesce(sum(usdt_amount), 0) into v_used
    from public.p2p_usdt_offers
   where seller_id = v_uid
     and created_at >= date_trunc('day', now())
     and status not in ('cancelled', 'expired');
  if v_used + p_usdt_amount > v_s.daily_limit_usdt then
    return jsonb_build_object('error',
      'This goes over your daily limit of ' || v_s.daily_limit_usdt::text || ' USDT');
  end if;

  if p_conversation is not null then
    select * into v_conv from public.conversations where id = p_conversation;
    if v_conv is null
       or (v_conv.buyer_id is distinct from v_uid and v_conv.seller_id is distinct from v_uid)
       or v_conv.buyer_id is null or v_conv.seller_id is null
       or v_conv.buyer_id = v_conv.seller_id then
      return jsonb_build_object('error', 'This is not your private chat');
    end if;
    v_buyer := case when v_conv.buyer_id = v_uid then v_conv.seller_id else v_conv.buyer_id end;
  else
    v_target := public.resolve_transfer_recipient(p_buyer_input);
    if not coalesce((v_target ->> 'found')::boolean, false) then
      return jsonb_build_object('error', 'That buyer was not found. Use @username, email or member ID');
    end if;
    if coalesce((v_target ->> 'is_self')::boolean, false) then
      return jsonb_build_object('error', 'Pick another person. You cannot sell to yourself');
    end if;
    v_buyer := (v_target ->> 'id')::uuid;
  end if;

  insert into public.p2p_usdt_offers
    (seller_id, buyer_id, usdt_amount, rate_etb, etb_total, status, note, expires_at, conversation_id)
  values
    (v_uid, v_buyer, p_usdt_amount, p_rate_etb, round(p_usdt_amount * p_rate_etb, 2),
     'pending', nullif(trim(coalesce(p_note, '')), ''),
     now() + make_interval(hours => v_s.offer_expiry_hours), p_conversation)
  returning id into v_id;

  perform public.p2p_usdt_audit_add(
    v_id, v_uid, 'offer.created',
    jsonb_build_object(
      'seller_id', v_uid, 'buyer_id', v_buyer,
      'usdt_amount', p_usdt_amount, 'rate_etb', p_rate_etb,
      'etb_total', round(p_usdt_amount * p_rate_etb, 2),
      'conversation_id', p_conversation),
    p_ip, p_user_agent);

  select coalesce(nullif(full_name, ''), '@' || username, 'A seller') into v_name
    from public.profiles where id = v_uid;

  insert into public.notifications (user_id, title, body)
  values (v_buyer, 'New USDT offer',
          v_name || ' offers to sell you ' || p_usdt_amount::text || ' USDT at ' ||
          p_rate_etb::text || ' ETB. Open the chat to accept.');

  return jsonb_build_object(
    'success', true, 'offer_id', v_id, 'buyer_id', v_buyer,
    'etb_total', round(p_usdt_amount * p_rate_etb, 2),
    'expires_at', now() + make_interval(hours => v_s.offer_expiry_hours));
end;
$$;

revoke all on function public.p2p_usdt_offer_create(text, numeric, numeric, text, text, text, uuid) from public;
grant execute on function public.p2p_usdt_offer_create(text, numeric, numeric, text, text, text, uuid) to authenticated;

-- 5. Accept: no KYC gate. Everything else is the same.
create or replace function public.p2p_usdt_offer_accept(
  p_offer uuid,
  p_birr_reference text default null,
  p_ip text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid  uuid := auth.uid();
  v_o    public.p2p_usdt_offers;
  v_s    public.p2p_usdt_settings;
  v_used numeric := 0;
  v_name text;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Please sign in');
  end if;

  select * into v_o from public.p2p_usdt_offers where id = p_offer for update;
  if v_o is null then
    return jsonb_build_object('error', 'Offer not found');
  end if;
  if v_o.buyer_id <> v_uid then
    return jsonb_build_object('error', 'This offer is not for you');
  end if;
  if v_o.status = 'accepted' then
    return jsonb_build_object('success', true, 'already_accepted', true, 'status', 'accepted');
  end if;
  if v_o.status <> 'pending' then
    return jsonb_build_object('error', 'This offer is no longer waiting for you');
  end if;
  if v_o.expires_at is not null and v_o.expires_at < now() then
    return jsonb_build_object('error', 'This offer expired. Ask the seller for a new one');
  end if;

  select * into v_s from public.p2p_usdt_settings where id = 'main';
  select coalesce(sum(usdt_amount), 0) into v_used
    from public.p2p_usdt_offers
   where buyer_id = v_uid
     and accepted_at is not null
     and accepted_at >= date_trunc('day', now())
     and status not in ('cancelled', 'expired');
  if v_used + v_o.usdt_amount > coalesce(v_s.daily_limit_usdt, 0) then
    return jsonb_build_object('error',
      'This goes over your daily limit of ' || coalesce(v_s.daily_limit_usdt, 0)::text || ' USDT');
  end if;

  update public.p2p_usdt_offers
     set status = 'accepted',
         accepted_at = now(),
         birr_sent_at = case when nullif(trim(coalesce(p_birr_reference, '')), '') is null
                             then null else now() end,
         birr_reference = nullif(trim(coalesce(p_birr_reference, '')), ''),
         updated_at = now()
   where id = p_offer;

  perform public.p2p_usdt_audit_add(
    p_offer, v_uid, 'offer.accepted',
    jsonb_build_object('buyer_id', v_uid, 'usdt_amount', v_o.usdt_amount,
                       'birr_reference', p_birr_reference,
                       'birr_sent', nullif(trim(coalesce(p_birr_reference, '')), '') is not null),
    p_ip, p_user_agent);

  select coalesce(nullif(full_name, ''), '@' || username, 'A buyer') into v_name
    from public.profiles where id = v_uid;

  insert into public.notifications (user_id, title, body)
  values (v_o.seller_id, v_name || ' accepted your offer to buy USD',
          'The buyer accepted ' || v_o.usdt_amount::text || ' USDT at ' || v_o.rate_etb::text ||
          ' ETB. Wait for the USDT address, then send the coins.');

  insert into public.notifications (user_id, title, body)
  values (v_uid, 'Offer accepted',
          'Send ' || v_o.etb_total::text || ' ETB from your wallet to the seller, then add your USDT address.');

  return jsonb_build_object('success', true, 'status', 'accepted', 'etb_total', v_o.etb_total);
end;
$$;

revoke all on function public.p2p_usdt_offer_accept(uuid, text, text, text) from public;
grant execute on function public.p2p_usdt_offer_accept(uuid, text, text, text) to authenticated;

-- 6. The cards shown inside a chat room.
create or replace function public.p2p_usdt_chat_offers(p_conversation uuid)
returns table (
  id uuid,
  seller_id uuid,
  buyer_id uuid,
  usdt_amount numeric,
  rate_etb numeric,
  etb_total numeric,
  status text,
  created_at timestamptz,
  accepted_at timestamptz,
  completed_at timestamptz,
  failure_reason text,
  network text,
  address text,
  settlement_amount numeric,
  txid text,
  tx_status text,
  tx_reason text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;
  if not exists (
    select 1 from public.conversations c
     where c.id = p_conversation and (c.buyer_id = v_uid or c.seller_id = v_uid)
  ) then
    return;
  end if;

  return query
    select o.id, o.seller_id, o.buyer_id, o.usdt_amount, o.rate_etb, o.etb_total,
           o.status, o.created_at, o.accepted_at, o.completed_at, o.failure_reason,
           st.network, st.address, st.usdt_amount,
           sub.txid, sub.status, sub.reason
      from public.p2p_usdt_offers o
      left join public.p2p_usdt_settlements st on st.offer_id = o.id
      left join lateral (
        select s.txid, s.status, s.reason from public.p2p_usdt_submissions s
         where s.offer_id = o.id order by s.created_at desc limit 1
      ) sub on true
     where o.conversation_id = p_conversation
     order by o.created_at desc;
end;
$$;

revoke all on function public.p2p_usdt_chat_offers(uuid) from public;
grant execute on function public.p2p_usdt_chat_offers(uuid) to authenticated;

notify pgrst, 'reload schema';
