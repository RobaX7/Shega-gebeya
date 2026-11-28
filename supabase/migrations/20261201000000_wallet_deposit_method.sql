-- Wallet deposits can now come from CBE or Telebirr. Label the ledger row with
-- the method so the two are distinguishable. The 4-arg call still works (the
-- new method parameter defaults to CBE), so existing callers are unaffected.

drop function if exists public.credit_wallet_deposit(uuid, numeric, text, text);

create or replace function public.credit_wallet_deposit(
  p_user uuid,
  p_amount numeric,
  p_txn_id text,
  p_reference text default null,
  p_method text default 'CBE'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deposit_id uuid;
  v_balance numeric;
  v_method text;
begin
  if p_user is null then raise exception 'missing user'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid amount'; end if;
  if p_txn_id is null or length(btrim(p_txn_id)) = 0 then raise exception 'invalid txn id'; end if;

  v_method := coalesce(nullif(btrim(p_method), ''), 'CBE');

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
  $q$ using p_user, p_amount, v_method || ' deposit ' || btrim(p_txn_id);

  return jsonb_build_object('ok', true, 'balance', v_balance, 'deposit_id', v_deposit_id);
end;
$$;

revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text, text) from public;
revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text, text) from anon;
revoke all on function public.credit_wallet_deposit(uuid, numeric, text, text, text) from authenticated;
