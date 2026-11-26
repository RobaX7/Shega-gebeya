-- Atomic, idempotent, ledgered wallet deposits.
-- Called only by the wallet-deposit-verify edge function (service role).

create table if not exists public.wallet_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  txn_id text not null,
  reference text,
  status text not null default 'completed',
  created_at timestamptz not null default now()
);

create unique index if not exists wallet_deposits_txn_id_uidx on public.wallet_deposits (txn_id);
create index if not exists wallet_deposits_user_idx on public.wallet_deposits (user_id);

alter table public.wallet_deposits enable row level security;

drop policy if exists wallet_deposits_self_read on public.wallet_deposits;
create policy wallet_deposits_self_read on public.wallet_deposits
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

-- Clients must never be able to credit themselves.
revoke insert, update, delete on public.wallet_deposits from anon, authenticated;

create or replace function public.credit_wallet_deposit(
  p_user uuid,
  p_amount numeric,
  p_txn_id text,
  p_reference text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deposit_id uuid;
  v_balance numeric;
begin
  if p_user is null then raise exception 'missing user'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount'; end if;
  if p_txn_id is null or length(btrim(p_txn_id)) = 0 then raise exception 'invalid txn id'; end if;

  -- Idempotency: the unique index on txn_id makes a replay a no-op.
  insert into public.wallet_deposits (user_id, amount, txn_id, reference)
  values (p_user, p_amount, btrim(p_txn_id), p_reference)
  on conflict (txn_id) do nothing
  returning id into v_deposit_id;

  if v_deposit_id is null then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;

  update public.profiles
     set balance = coalesce(balance, 0) + p_amount
   where id = p_user
  returning balance into v_balance;

  if v_balance is null then raise exception 'profile not found'; end if;

  -- Immutable ledger row for every credit.
  execute $q$
    insert into public.wallet_transactions (user_id, amount, type, reason)
    values ($1, $2, 'credit', $3)
  $q$ using p_user, p_amount, 'CBE deposit ' || btrim(p_txn_id);

  return jsonb_build_object('ok', true, 'balance', v_balance, 'deposit_id', v_deposit_id);
end;
$$;

revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text) from public;
revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text) from anon;
revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text) from authenticated;
