-- ============================================================================
-- Buyer join codes stay live while the deal is open.
--
-- Before this, a buyer's join code died after 10 minutes, and one failed
-- "I joined" check marked it 'failed', which closed it for good. A buyer who
-- was slow, or who tapped too early, had to make a new code every time.
--
-- Now:
--   * A buyer code that belongs to an open deal never expires (30 days).
--   * A failed check never closes it: the row goes back to 'opened', so the
--     buyer can join and press "I joined" as many times as needed.
--   * Ownership (seller) codes keep their 10 minute life and one use.
--
-- No money rule changes here: joining is a membership proof, not a payment.
-- ============================================================================

-- 1. A buyer join code is never closed by a failed check or by the clock ------
create or replace function public.transfer_join_code_keep_live()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.role <> 'buyer' or new.deal_id is null then
    return new;
  end if;
  -- A code replaced by a newer one, or cancelled by the person, stays closed.
  if coalesce(new.reason, '') in ('replaced by a new code', 'draft cancelled') then
    return new;
  end if;
  if new.status not in ('failed', 'expired') then
    return new;
  end if;
  if exists (
    select 1 from public.deals d
     where d.id = new.deal_id
       and d.status::text in ('pending', 'paid', 'delivered', 'disputed')
  ) then
    new.status := 'opened';
    new.expires_at := greatest(
      coalesce(new.expires_at, now()),
      now() + interval '1 day'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_join_code_keep_live_trg on public.transfer_verify_codes;
create trigger transfer_join_code_keep_live_trg
  before update on public.transfer_verify_codes
  for each row execute function public.transfer_join_code_keep_live();

-- 2. Revive the buyer codes that this rule already closed ---------------------
update public.transfer_verify_codes c
   set status = 'opened',
       expires_at = now() + interval '30 days'
 where c.role = 'buyer'
   and c.deal_id is not null
   and c.status in ('pending', 'opened', 'failed', 'expired')
   and coalesce(c.reason, '') not in ('replaced by a new code', 'draft cancelled')
   and exists (
     select 1 from public.deals d
      where d.id = c.deal_id
        and d.status::text in ('pending', 'paid', 'delivered', 'disputed')
   );

-- 3. New buyer codes get a long life; ownership codes keep 10 minutes ---------
create or replace function public.transfer_create_verify_code(
  p_user       uuid,
  p_deal       uuid,
  p_role       text,
  p_asset_type text,
  p_asset_ref  text
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_seller uuid;
  v_buyer  uuid;
  v_asset  text := lower(trim(coalesce(p_asset_type, '')));
  v_ref    text := trim(coalesce(p_asset_ref, ''));
  v_code   text;
  v_id     uuid;
  v_recent int;
  v_old    public.transfer_verify_codes;
  v_life   interval;
begin
  if p_user is null then
    return json_build_object('error', 'Please sign in');
  end if;
  if coalesce(p_role, '') not in ('seller', 'buyer') then
    return json_build_object('error', 'Say who is verifying');
  end if;
  if v_asset not in ('telegram_channel', 'telegram_group') then
    return json_build_object('error', 'Only Telegram channels and groups use a bot code');
  end if;
  if length(v_ref) < 2 then
    return json_build_object('error', 'Add the channel link first');
  end if;

  if p_deal is not null then
    select seller_user, buyer_user into v_seller, v_buyer
      from public.transfer_offers where deal_id = p_deal;
    if v_seller is null then
      return json_build_object('error', 'This offer is not a verified transfer');
    end if;
    if p_role = 'seller' and v_seller <> p_user then
      return json_build_object('error', 'Only the seller can verify ownership');
    end if;
    if p_role = 'buyer' and v_buyer <> p_user then
      return json_build_object('error', 'Only the buyer can link the buyer account');
    end if;
  elsif p_role = 'buyer' then
    return json_build_object('error', 'A buyer code needs an offer');
  end if;

  -- A buyer joins before payment and may need many tries: the code stays open
  -- while the deal is open. An ownership code keeps its short life.
  v_life := case when p_role = 'buyer' and p_deal is not null
                 then interval '30 days' else interval '10 minutes' end;

  -- Reuse the live code for the same person, role, offer and channel.
  select * into v_old
    from public.transfer_verify_codes
   where user_id = p_user
     and status in ('pending', 'opened')
     and expires_at > now()
     and role = p_role
     and deal_id is not distinct from p_deal
     and lower(trim(asset_ref)) = lower(v_ref)
   order by created_at desc
   limit 1;
  if v_old.id is not null then
    return json_build_object(
      'success', true,
      'id', v_old.id,
      'code', v_old.code,
      'expires_at', v_old.expires_at,
      'reused', true
    );
  end if;

  -- Six new codes in ten minutes is enough for anyone.
  select count(*) into v_recent
    from public.transfer_verify_codes
   where user_id = p_user and created_at > now() - interval '10 minutes';
  if v_recent >= 6 then
    return json_build_object('error', 'Too many codes. Wait ten minutes and try again.');
  end if;

  -- One live code per person, role and offer.
  update public.transfer_verify_codes
     set status = 'expired', reason = 'replaced by a new code'
   where user_id = p_user
     and status in ('pending', 'opened')
     and role = p_role
     and deal_id is not distinct from p_deal;
  select * into v_old from public.transfer_verify_codes
   where user_id = p_user and status = 'expired' and reason = 'replaced by a new code'
   order by created_at desc limit 1;

  v_code := public.transfer_new_code();
  begin
    insert into public.transfer_verify_codes
      (code, user_id, role, deal_id, asset_type, asset_ref, chat_id, chat_title, expires_at)
    values
      (v_code, p_user, p_role, p_deal, v_asset, v_ref,
       coalesce(v_old.chat_id, null), coalesce(v_old.chat_title, null),
       now() + v_life)
    returning id into v_id;
  exception when unique_violation then
    return json_build_object('error', 'Could not make a code. Try again.');
  end;

  return json_build_object(
    'success', true,
    'id', v_id,
    'code', v_code,
    'expires_at', (select expires_at from public.transfer_verify_codes where id = v_id)
  );
end;
$$;

revoke all on function public.transfer_create_verify_code(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.transfer_create_verify_code(uuid, uuid, text, text, text) to service_role;
