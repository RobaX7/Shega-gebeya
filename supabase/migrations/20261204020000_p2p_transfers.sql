-- ============================================================================
-- Direct money transfer (Send Money) — real, atomic, confirmed.
--
-- What was wrong in the app:
--   * Wallet.tsx called `send_p2p_money`, but no migration in this repo ever
--     defined it. The live copy returned `{ success: true }` while the profile
--     wallet guard silently reverted the balance (the same class of bug that
--     made escrow payments say "paid" without taking money), so the screen
--     said "Sent!" while neither balance changed.
--   * There was no confirmation step and no way to see who the money goes to
--     before it leaves the wallet.
--
-- This migration:
--   1. re-asserts the profile wallet guard exemption (idempotent — it is the
--      same function as 20261204010000, kept here so transfers work even if
--      only this migration is applied);
--   2. adds `wallet_p2p_transfers`, the receipt/ledger of every transfer with a
--      per-sender request id, so a double tap can never debit twice;
--   3. adds `resolve_transfer_recipient()` — public fields only, used by the
--      confirmation screen (never returns an email or any wallet data);
--   4. adds `send_p2p_money()` — one atomic SECURITY DEFINER call that locks
--      both wallets, moves the money, writes both ledger rows, and verifies
--      the balances really changed before it returns success. If anything is
--      off it raises, the whole call rolls back, and the client shows an
--      error instead of "Sent!".
-- ============================================================================

-- ============================================================================
-- 1. Profile guard: trusted wallet routines may write balances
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
  if v_uid is null or public.is_admin(v_uid) then
    return new;
  end if;

  -- Trusted server-side money routines (escrow, wallet payments, transfers)
  -- mark the transaction first. A browser PATCH cannot set a transaction-local
  -- setting, so this cannot be abused from the client.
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

-- The wallet split columns belong to the escrow migrations; make the transfer
-- routine safe on any deployment that somehow lacks them.
alter table public.profiles add column if not exists withdrawable_balance numeric(12,2) not null default 0;
alter table public.profiles add column if not exists locked_balance numeric(12,2) not null default 0;

-- ============================================================================
-- 2. Receipts: one row per transfer, one row per request id
-- ============================================================================
create table if not exists public.wallet_p2p_transfers (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  note text,
  request_id uuid,
  created_at timestamptz not null default now()
);

create unique index if not exists wallet_p2p_request_uidx
  on public.wallet_p2p_transfers (sender_id, request_id)
  where request_id is not null;
create index if not exists wallet_p2p_sender_idx on public.wallet_p2p_transfers (sender_id, created_at desc);
create index if not exists wallet_p2p_receiver_idx on public.wallet_p2p_transfers (receiver_id, created_at desc);

alter table public.wallet_p2p_transfers enable row level security;

drop policy if exists wallet_p2p_participants_read on public.wallet_p2p_transfers;
create policy wallet_p2p_participants_read on public.wallet_p2p_transfers
  for select using (auth.uid() = sender_id or auth.uid() = receiver_id or public.is_admin(auth.uid()));

-- Only the RPC writes transfers; a client can never mint a receipt.
revoke insert, update, delete on public.wallet_p2p_transfers from anon, authenticated;

-- ============================================================================
-- 3. Recipient lookup for the confirmation step (public fields only)
-- ============================================================================
-- Accepts a username (with or without @), an email, a 6-digit Shega member ID,
-- or a profile uuid. Returns no email, no wallet, no role — exactly what the
-- sender needs to confirm who is about to receive the money.
create or replace function public.resolve_transfer_recipient(p_input text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := auth.uid();
  v_raw text := btrim(coalesce(p_input, ''));
  v_clean text;
  v_row public.profiles;
  v_deleted boolean := false;
begin
  if v_uid is null then
    return jsonb_build_object('found', false, 'error', 'Please sign in');
  end if;
  if v_raw = '' then
    return jsonb_build_object('found', false, 'error', 'Enter a username, email or Shega ID');
  end if;

  v_clean := lower(ltrim(v_raw, '@'));

  if v_clean ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into v_row from public.profiles where id = v_clean::uuid;
  elsif position('@' in v_clean) > 0 then
    select * into v_row from public.profiles where lower(email) = v_clean;
  elsif v_clean ~ '^[0-9]{6}$' then
    select * into v_row from public.profiles where member_id = v_clean;
  else
    select * into v_row from public.profiles where lower(username) = v_clean;
    if v_row.id is null and v_clean ~ '^[0-9]{6}$' then
      select * into v_row from public.profiles where member_id = v_clean;
    end if;
  end if;

  if v_row.id is null then
    return jsonb_build_object(
      'found', false,
      'error', 'No Shega account matches that username, email or ID'
    );
  end if;

  v_deleted := (to_jsonb(v_row) ? 'deleted_at') and (to_jsonb(v_row) ->> 'deleted_at') is not null;

  if v_deleted or coalesce(v_row.is_disabled, false) then
    return jsonb_build_object(
      'found', false,
      'error', 'That account cannot receive money right now'
    );
  end if;

  return jsonb_build_object(
    'found', true,
    'id', v_row.id,
    'full_name', v_row.full_name,
    'username', v_row.username,
    'member_id', v_row.member_id,
    'avatar_url', v_row.avatar_url,
    'is_self', v_row.id = v_uid
  );
end;
$$;

revoke all on function public.resolve_transfer_recipient(text) from public;
revoke all on function public.resolve_transfer_recipient(text) from anon;
grant execute on function public.resolve_transfer_recipient(text) to authenticated;

-- ============================================================================
-- 4. The transfer itself
-- ============================================================================
-- Any old/ad-hoc copy of this function is replaced, whatever its signature was
-- (the client has only ever called these three arguments).
do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname = 'send_p2p_money'
  loop
    execute 'drop function if exists ' || r.sig;
  end loop;
end $$;

create or replace function public.send_p2p_money(
  p_recipient_input text,
  p_amount numeric,
  p_note text default null,
  p_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_amount numeric(12,2);
  v_to_id uuid;
  v_to public.profiles;
  v_from public.profiles;
  v_from_after numeric;
  v_to_after numeric;
  v_transfer public.wallet_p2p_transfers;
  v_existing public.wallet_p2p_transfers;
  v_existing_to public.profiles;
  v_from_label text;
  v_to_label text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    return jsonb_build_object('success', false, 'error', 'Please sign in');
  end if;

  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('success', false, 'error', 'Enter an amount greater than 0');
  end if;

  v_amount := round(p_amount, 2);
  if v_amount <= 0 then
    return jsonb_build_object('success', false, 'error', 'Enter an amount greater than 0');
  end if;
  if v_amount > 1000000 then
    return jsonb_build_object('success', false, 'error', 'That amount is too large for one transfer');
  end if;

  -- Idempotency: a repeated request id returns the original receipt and never
  -- debits the sender a second time.
  if p_request_id is not null then
    select * into v_existing
      from public.wallet_p2p_transfers
     where sender_id = v_uid and request_id = p_request_id;

    if v_existing.id is not null then
      select * into v_existing_to from public.profiles where id = v_existing.receiver_id;
      return jsonb_build_object(
        'success', true,
        'duplicate', true,
        'transfer_id', v_existing.id,
        'amount', v_existing.amount,
        'receiver_id', v_existing.receiver_id,
        'receiver_name', coalesce(nullif(v_existing_to.full_name, ''), 'Shega user'),
        'receiver_username', v_existing_to.username,
        'balance', (select coalesce(balance, 0) from public.profiles where id = v_uid)
      );
    end if;
  end if;

  -- Same resolver as the confirmation screen, so what was shown is what is paid.
  declare
    v_res jsonb := public.resolve_transfer_recipient(p_recipient_input);
  begin
    if not coalesce((v_res ->> 'found')::boolean, false) then
      return jsonb_build_object(
        'success', false,
        'error', coalesce(v_res ->> 'error', 'No Shega account matches that username, email or ID')
      );
    end if;
    v_to_id := (v_res ->> 'id')::uuid;
  end;

  if v_to_id = v_uid then
    return jsonb_build_object('success', false, 'error', 'You cannot send money to yourself');
  end if;

  -- Lock both wallets in a stable order so two opposite transfers can never
  -- deadlock or read a stale balance.
  perform 1
     from public.profiles
    where id in (v_uid, v_to_id)
    order by id
      for update;

  select * into v_from from public.profiles where id = v_uid;
  select * into v_to from public.profiles where id = v_to_id;

  if v_from.id is null then
    return jsonb_build_object('success', false, 'error', 'Your profile could not be loaded');
  end if;
  if v_to.id is null then
    return jsonb_build_object('success', false, 'error', 'That account cannot receive money right now');
  end if;

  if coalesce(v_from.balance, 0) < v_amount then
    return jsonb_build_object(
      'success', false,
      'error', 'Insufficient balance. Your available balance is ' || coalesce(v_from.balance, 0)::text || ' ETB'
    );
  end if;

  perform set_config('shega.wallet_rpc', '1', true);

  update public.profiles
     set balance = coalesce(balance, 0) - v_amount
   where id = v_uid
  returning balance into v_from_after;

  update public.profiles
     set balance = coalesce(balance, 0) + v_amount,
         withdrawable_balance = coalesce(withdrawable_balance, 0) + v_amount
   where id = v_to_id
  returning balance into v_to_after;

  -- Never report success unless both wallets actually moved.
  if v_from_after is distinct from coalesce(v_from.balance, 0) - v_amount
     or v_to_after is distinct from coalesce(v_to.balance, 0) + v_amount then
    raise exception 'Wallet update was blocked — no money was sent. Please try again.';
  end if;

  insert into public.wallet_p2p_transfers (sender_id, receiver_id, amount, note, request_id)
  values (v_uid, v_to_id, v_amount, v_note, p_request_id)
  returning * into v_transfer;

  v_from_label := coalesce('@' || v_from.username, nullif(v_from.full_name, ''), 'a Shega user');
  v_to_label := coalesce('@' || v_to.username, nullif(v_to.full_name, ''), 'a Shega user');

  insert into public.wallet_transactions (user_id, amount, type, reason, created_by)
  values
    (v_uid, v_amount, 'debit',
     'p2p sent — ' || v_to_label || coalesce(' — ' || v_note, ''), v_uid),
    (v_to_id, v_amount, 'credit',
     'p2p received — ' || v_from_label || coalesce(' — ' || v_note, ''), v_uid);

  insert into public.notifications (user_id, title, body)
  values (
    v_to_id,
    'Money received',
    v_from_label || ' sent you ' || v_amount::text || ' ETB' || coalesce(' — ' || v_note, '')
  );

  return jsonb_build_object(
    'success', true,
    'transfer_id', v_transfer.id,
    'amount', v_amount,
    'receiver_id', v_to_id,
    'receiver_name', coalesce(nullif(v_to.full_name, ''), 'Shega user'),
    'receiver_username', v_to.username,
    'receiver_member_id', v_to.member_id,
    'balance', v_from_after
  );
end;
$$;

revoke all on function public.send_p2p_money(text, numeric, text, uuid) from public;
revoke all on function public.send_p2p_money(text, numeric, text, uuid) from anon;
grant execute on function public.send_p2p_money(text, numeric, text, uuid) to authenticated;
