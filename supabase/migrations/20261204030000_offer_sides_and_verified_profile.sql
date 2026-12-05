-- ============================================================================
-- The seller pays for their own product, and the profile the chat opens
-- ============================================================================
--
-- Two live bugs are fixed here.
--
-- 1. "I picked 'I'm selling' and the person who gets the product and the money
--    is the same person." create_deal_offer() accepted a side and wrote it to
--    payer_id/payee_id, but it still copied buyer_id/seller_id from the
--    CONVERSATION. The conversation columns are just "who started the chat",
--    not who is buying, so a seller could end up with buyer_id = themselves.
--    The card then read buyer_id/seller_id for its own buttons (deliver and
--    release) while the money labels read payer/payee: one person was shown as
--    both the seller and the buyer and could release the escrow to themselves.
--
--    Fix: the offer's own side is the only source of truth. buyer_id is the
--    payer, seller_id is the payee, for every row. Pending rows (no money has
--    moved yet) are re-pointed to their payer/payee. Funded rows keep the
--    buyer_id/seller_id the escrow money actually moved against, and their
--    payer/payee labels follow the money - so release/refund behaviour is
--    unchanged and nobody is shown a role the ledger does not use.
--
-- 2. The profile behind a direct chat never asked for the person's picture.
--    get_chat_details() returned other.avatar_url, but the screen drew
--    conversations.avatar_url, which is NULL for every direct chat - so the
--    profile opened from a chat always fell back to the initial. It also had
--    no is_verified, so a verified account could not show its badge.
--    Fix: the payload now carries is_verified next to bio and avatar_url.

-- ============================================================================
-- 1. What a phone needs to show a verified badge
-- ============================================================================
-- Verification is a property of the account, not a hard-coded client list.
-- profiles.verified_at is the source when the column exists; the two official
-- usernames stay verified for deployments that have not set it yet.
create or replace function public.profile_is_verified(p public.profiles)
returns boolean
language sql
immutable
as $$
  select (to_jsonb(p) ? 'verified_at' and (to_jsonb(p) ->> 'verified_at') is not null)
      or lower(coalesce(p.username, '')) in ('shega', 'robel');
$$;

-- ============================================================================
-- 2. One offer, one payer, one payee, one seller
-- ============================================================================
do $$
begin
  perform set_config('shega.deal_rpc', '1', true);

  -- Nothing has been funded yet: the row can follow the side the offer was
  -- created with.
  update public.deals
     set buyer_id  = coalesce(payer_id, buyer_id),
         seller_id = coalesce(payee_id, seller_id),
         updated_at = now()
   where status::text = 'pending'
     and (buyer_id is distinct from coalesce(payer_id, buyer_id)
          or seller_id is distinct from coalesce(payee_id, seller_id));

  -- Money already moved against buyer_id -> seller_id. The escrow routines
  -- release/refund that exact pair, so the labels follow it instead of
  -- inventing a second truth.
  update public.deals
     set payer_id = buyer_id,
         payee_id = seller_id,
         updated_at = now()
   where status::text <> 'pending'
     and (payer_id is distinct from buyer_id or payee_id is distinct from seller_id);
end $$;

drop function if exists public.create_deal_offer(uuid, text, numeric, text, int, uuid, uuid, boolean);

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

  insert into public.notifications (user_id, title, body)
  values (
    v_other,
    case when p_supersedes is null then 'New offer' else 'Counter-offer' end,
    trim(p_title) || ' — ' || p_amount::text || ' ETB. '
      || case when p_i_am_selling then 'You pay, they deliver.'
              else 'You deliver, they pay.' end
      || ' Open the chat to accept, decline or counter.'
  );

  return json_build_object(
    'success', true,
    'deal_id', v_id,
    'buyer_id', v_payer,
    'seller_id', v_payee,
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

-- ============================================================================
-- 3. The profile opened from a direct chat: picture, bio, verified badge
-- ============================================================================
create or replace function public.get_chat_details(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_conv  public.conversations;
  v_role  text;
  v_other jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'Sign in to view this chat');
  end if;

  select * into v_conv from public.conversations where id = p_conversation;
  if v_conv is null then
    return jsonb_build_object('error', 'Chat not found');
  end if;

  if not (
    v_conv.buyer_id = v_uid or v_conv.seller_id = v_uid or v_conv.owner_id = v_uid
    or exists (select 1 from public.conversation_members m
                where m.conversation_id = p_conversation and m.user_id = v_uid)
  ) then
    return json_build_object('error', 'This chat is not yours');
  end if;

  select m.role into v_role
    from public.conversation_members m
   where m.conversation_id = p_conversation and m.user_id = v_uid
   limit 1;

  if coalesce(v_conv.kind, 'direct') = 'direct' then
    select jsonb_build_object(
             'id', p.id,
             'full_name', p.full_name,
             'username', p.username,
             'member_id', p.member_id,
             'bio', p.bio,
             'avatar_url', p.avatar_url,
             'is_verified', public.profile_is_verified(p)
           )
      into v_other
      from public.profiles p
     where p.id = case when v_conv.buyer_id = v_uid then v_conv.seller_id else v_conv.buyer_id end;
  end if;

  return jsonb_build_object(
    'id', v_conv.id,
    'kind', coalesce(v_conv.kind, 'direct'),
    'title', v_conv.title,
    'description', v_conv.description,
    'handle', v_conv.handle,
    -- A direct chat has no room photo of its own: the person's picture is the
    -- profile photo. Returning it here means no screen has to guess.
    'avatar_url', case when coalesce(v_conv.kind, 'direct') = 'direct'
                       then coalesce(v_other ->> 'avatar_url', v_conv.avatar_url)
                       else v_conv.avatar_url end,
    'owner_id', v_conv.owner_id,
    'buyer_id', v_conv.buyer_id,
    'seller_id', v_conv.seller_id,
    'my_role', v_role,
    'can_manage', public.can_manage_conversation(p_conversation, v_uid),
    'member_count', (select count(*) from public.conversation_members where conversation_id = p_conversation),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.id,
               'full_name', p.full_name,
               'username', p.username,
               'member_id', p.member_id,
               'avatar_url', p.avatar_url,
               'is_verified', public.profile_is_verified(p),
               'role', m.role
             ) order by
               case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
               p.full_name)
        from public.conversation_members m
        join public.profiles p on p.id = m.user_id
       where m.conversation_id = p_conversation
    ), '[]'::jsonb),
    'other', v_other
  );
end;
$$;

revoke all on function public.get_chat_details(uuid) from public;
grant execute on function public.get_chat_details(uuid) to authenticated;

-- The public profile pair from 20261204010000 learns the same rule, so the
-- profile page, the chat header and the thread agree about the badge.
create or replace function public.get_public_profiles(p_ids uuid[])
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
           'profiles',
           coalesce(jsonb_agg(x order by x ->> 'id'), '[]'::jsonb)
         )
    from (
      select jsonb_build_object(
               'id',            p.id,
               'full_name',     case when to_jsonb(p) ? 'full_name' then to_jsonb(p) ->> 'full_name' end,
               'username',      case when to_jsonb(p) ? 'username' then to_jsonb(p) ->> 'username' end,
               'avatar_url',    case when to_jsonb(p) ? 'avatar_url' then to_jsonb(p) ->> 'avatar_url' end,
               'bio',           case when to_jsonb(p) ? 'bio' then to_jsonb(p) ->> 'bio' end,
               'member_id',     case when to_jsonb(p) ? 'member_id' then to_jsonb(p) ->> 'member_id' end,
               'is_verified',   public.profile_is_verified(p),
               'is_deleted',    (to_jsonb(p) ->> 'deleted_at') is not null,
               -- Presence is the target's own privacy choice. A missing value
               -- means shared, exactly like the client default.
               'last_seen_at',  case
                                  when coalesce((to_jsonb(p) ->> 'show_online_status')::boolean, true)
                                    then up.last_seen_at
                                  else null
                                end
             ) as x
        from public.profiles p
        left join public.user_presence up on up.user_id = p.id
       where p.id = any(p_ids)
         and auth.uid() is not null
    ) s;
$$;

revoke all on function public.get_public_profiles(uuid[]) from public;
grant execute on function public.get_public_profiles(uuid[]) to authenticated;
