-- ============================================================================
-- An offer card opens the offer inside the chat room
-- ============================================================================
-- push_on_notification() sent every in-app notification to '/notifications',
-- so tapping "New offer" opened the bell list, not the chat. The offer knows
-- its conversation, so create_deal_offer() now sends its own card with
-- '/chat/<conversation_id>' and the sender's picture, and suppresses the
-- generic card for the same bell row. Nothing else about the offer changes.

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
  v_title    text;
  v_body     text;
  v_name     text;
  v_avatar   text;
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

  v_other := case when v_uid = v_conv.buyer_id then v_conv.seller_id else v_conv.buyer_id end;

  -- The side picked in the composer decides who pays and who delivers. It is
  -- never inferred from the conversation, which only knows who started it.
  if coalesce(p_i_am_selling, true) then
    v_payer := v_other;
    v_payee := v_uid;
  else
    v_payer := v_uid;
    v_payee := v_other;
  end if;
  if v_payer = v_payee then
    return json_build_object('error', 'An offer needs two different people');
  end if;

  if p_product_id is not null then
    -- The linked product must belong to the seller of THIS offer (the payee),
    -- not to whoever happens to be the conversation's seller column.
    if not exists (
      select 1 from public.products
       where id = p_product_id and seller_id = v_payee
    ) then
      return json_build_object('error', 'That product is not sold by the seller');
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

  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set status = 'superseded', closed_at = now(), updated_at = now()
   where conversation_id = p_conversation
     and status::text = 'pending';

  -- buyer = the person who pays, seller = the person who delivers. The escrow
  -- routines, the notification copy and the card all read these same two ids.
  insert into public.deals
    (buyer_id, seller_id, amount, status, title, note, conversation_id,
     delivery_days, product_id, created_by, payer_id, payee_id, expires_at,
     created_at, updated_at)
  values
    (v_payer, v_payee, p_amount, 'pending',
     trim(p_title), nullif(trim(coalesce(p_note, '')), ''), p_conversation,
     p_delivery_days, p_product_id, v_uid, v_payer, v_payee,
     now() + interval '48 hours', now(), now())
  returning id into v_id;

  if p_supersedes is not null then
    update public.deals set superseded_by = v_id where id = p_supersedes;
  end if;

  v_title := case when p_supersedes is null then 'New offer' else 'Counter-offer' end;
  v_body := trim(p_title) || ' — ' || p_amount::text || ' ETB. '
    || case when p_i_am_selling then 'You pay, they deliver.'
            else 'You deliver, they pay.' end
    || ' Open the chat to accept, decline or counter.';

  -- The bell row keeps its wording and must not send the generic card that
  -- opens '/notifications': the card below opens this offer in the chat.
  perform set_config('sg.suppress_push', '1', true);
  insert into public.notifications (user_id, title, body)
  values (v_other, v_title, v_body);
  perform set_config('sg.suppress_push', '0', true);

  -- The sender's picture and name make the card look like a chat card.
  select nullif(trim(full_name), '')
    into v_name
    from public.profiles
   where id = v_uid;

  begin
    select avatar_url into v_avatar from public.profiles where id = v_uid;

    perform public.push_notify_event(
      v_other, false,
      coalesce(v_name, v_title),
      v_body,
      '/chat/' || p_conversation::text,
      'offer',
      v_avatar
    );
  exception when others then
    perform set_config('sg.suppress_push', '0', true);
  end;

  return json_build_object(
    'success', true,
    'deal_id', v_id,
    'buyer_id', v_payer,
    'seller_id', v_payee,
    'payer_id', v_payer,
    'payee_id', v_payee,
    'expires_at', now() + interval '48 hours'
  );
end;
$$;

revoke all on function public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid, boolean) from public;
grant execute on function public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid, boolean) to authenticated;
