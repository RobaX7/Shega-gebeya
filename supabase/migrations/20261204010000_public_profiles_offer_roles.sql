-- ============================================================================
-- Public profiles read through ONE source of truth, and offers that fund
-- ============================================================================
--
-- Two live bugs are fixed here.
--
-- 1. "Deleted account". public.profiles is RLS-protected with
--       profiles_self_read: using (auth.uid() = id or is_admin(auth.uid()))
--    so a direct PostgREST read of another person's row returns an EMPTY SET,
--    not an error. The chat header read that empty set as "the account does
--    not exist" and rendered "Deleted account" with an empty avatar, while the
--    inbox (a SECURITY DEFINER RPC) still had the real name and picture.
--    Fix: one definer function pair that returns only public columns for any
--    signed-in caller. The private columns (email, phone, balance, role) are
--    never returned, so no new row policy is needed and none is added.
--
-- 2. "Wallet update was blocked — no funds were taken." The guard
--    profiles_guard_self_update() was re-created in 20261202010000 WITHOUT the
--    'shega.wallet_rpc' transaction flag that 20261129000000 added, and it also
--    silently rewrote any row whose id is not auth.uid(). So accept_deal()'s
--    debit of the payer was reverted by the trigger, the post-write check saw
--    an unchanged balance and raised exactly that message. The exemption is
--    restored here, ahead of the "other row" rule, so trusted money routines
--    can debit the payer (who is not always the caller) while a browser PATCH
--    still cannot touch balance, role or another account.

-- ============================================================================
-- 1. Profile guard: trusted wallet routines may move money again
-- ============================================================================
create or replace function public.profiles_guard_self_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old jsonb := to_jsonb(old);
  v_new jsonb := to_jsonb(new);
  v_editable text[] := array['full_name', 'phone', 'avatar_url', 'username', 'bio', 'updated_at', 'username_changed_at'];
  v_key text;
  v_uid uuid := auth.uid();
begin
  -- service role (no auth.uid()) and admins keep full control.
  if v_uid is null or public.is_admin(v_uid) then
    return new;
  end if;

  -- Trusted, server-side money routines (escrow lock, release, refund, wallet
  -- payments) set this transaction-local flag before touching profiles. They
  -- must be able to debit/credit a row that is not auth.uid() — the payer of an
  -- offer is often the other participant. A browser PATCH cannot set a
  -- transaction-local setting, so this is not reachable from the client.
  if coalesce(current_setting('shega.wallet_rpc', true), '') = '1' then
    return new;
  end if;

  -- Never let one account edit another row, whatever the policy says.
  if v_uid <> old.id then
    return old;
  end if;

  if new.username is distinct from old.username then
    if new.username is null or new.username !~ '^[a-z][a-z0-9_]{2,19}$' then
      raise exception 'Usernames need 3-20 lowercase letters, numbers or underscores, and must start with a letter';
    end if;
    if exists (
      select 1 from public.profiles p
       where p.id <> old.id and lower(p.username) = lower(new.username)
    ) then
      raise exception 'That username is already taken';
    end if;
    if old.username is not null
       and coalesce(old.username_changed_at, old.created_at) > now() - interval '30 days' then
      raise exception 'You can change your username on %',
        to_char(coalesce(old.username_changed_at, old.created_at) + interval '30 days', 'DD Mon YYYY');
    end if;
    new.username_changed_at := now();
  else
    new.username_changed_at := old.username_changed_at;
  end if;

  if new.full_name is not null and (char_length(new.full_name) < 2 or char_length(new.full_name) > 40) then
    raise exception 'A display name needs 2 to 40 characters';
  end if;

  if new.bio is not null and char_length(new.bio) > 160 then
    raise exception 'A bio can be at most 160 characters';
  end if;

  -- Re-snapshot after the normalisation above.
  v_new := to_jsonb(new);

  for v_key in select jsonb_object_keys(v_old) loop
    if not (v_key = any(v_editable)) then
      v_new := jsonb_set(v_new, array[v_key], v_old -> v_key, true);
    end if;
  end loop;

  return jsonb_populate_record(null::public.profiles, v_new);
end;
$$;

drop trigger if exists profiles_guard_self_update on public.profiles;
create trigger profiles_guard_self_update
  before update on public.profiles
  for each row execute function public.profiles_guard_self_update();

-- ============================================================================
-- 2. The one public profile source of truth (single + batch)
-- ============================================================================
-- Only public fields. A deleted account is reported as is_deleted = true; a
-- row that is missing is simply absent from the batch. An empty result is
-- never "deleted" by itself — the caller decides, and the client keeps its
-- cached name/picture on any error.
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
               'is_verified',   lower(coalesce(to_jsonb(p) ->> 'username', '')) in ('shega', 'robel'),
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

create or replace function public.get_public_profile(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_row jsonb;
begin
  if auth.uid() is null then
    return jsonb_build_object('error', 'Sign in to view profiles');
  end if;
  -- Same definition as the batch call, so the header, the profile page and the
  -- lists can never disagree about a name or a picture again.
  select public.get_public_profiles(array[p_id]) -> 'profiles' -> 0 into v_row;
  if v_row is null then
    return jsonb_build_object('error', 'Profile not found', 'not_found', true);
  end if;
  return v_row;
end;
$$;

revoke all on function public.get_public_profile(uuid) from public;
grant execute on function public.get_public_profile(uuid) to authenticated;

-- ============================================================================
-- 3. Block state, in the right direction
-- ============================================================================
-- "Unblock" means *I* blocked *them*. Nothing else (they blocked me, a stale
-- row, an RLS-empty read) may show "Unblock".
create or replace function public.get_block_state(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return jsonb_build_object('i_blocked', false, 'they_blocked', false);
  end if;
  return jsonb_build_object(
    'i_blocked', exists (
      select 1 from public.user_blocks b
       where b.blocker = v_uid and b.blocked = p_user
    ),
    'they_blocked', exists (
      select 1 from public.user_blocks b
       where b.blocker = p_user and b.blocked = v_uid
    )
  );
end;
$$;

revoke all on function public.get_block_state(uuid) from public;
grant execute on function public.get_block_state(uuid) to authenticated;

-- ============================================================================
-- 4. Offers: every row has a creator and a real payer/payee
-- ============================================================================
-- Legacy rows are the historical seller-created, buyer-paid shape.
do $$
begin
  perform set_config('shega.deal_rpc', '1', true);

  update public.deals
     set payer_id = coalesce(payer_id, buyer_id),
         payee_id = coalesce(payee_id, seller_id)
   where payer_id is null or payee_id is null;

  update public.deals
     set created_by = coalesce(created_by, payee_id, seller_id)
   where created_by is null;
end $$;

-- ============================================================================
-- 5. accept_deal: one atomic, idempotent funding step on the approved path
-- ============================================================================
-- Roles come only from the offer (created_by / payer_id / payee_id). Either
-- participant may accept, but never the creator. The payer is always the one
-- debited, whoever tapped: a browser never writes a balance.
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

  -- Symmetric participant check: both conversation columns count.
  if v_uid <> v_deal.buyer_id and v_uid <> v_deal.seller_id then
    return json_build_object('error', 'This is not your conversation');
  end if;
  if v_uid <> v_deal.payer_id and v_uid <> v_deal.payee_id
     and v_deal.payer_id is not null and v_deal.payee_id is not null then
    return json_build_object('error', 'This is not your offer');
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

  v_creator := coalesce(v_deal.created_by, v_deal.payee_id, v_deal.seller_id);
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
  -- The approved wallet path: the escrow routines own this flag, and the
  -- profile guard lets the debit through only inside it.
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
    raise exception 'Wallet update was blocked — no funds were taken. Please try again. (code=WALLET_GUARD)';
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
    'created_by', v_creator,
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
