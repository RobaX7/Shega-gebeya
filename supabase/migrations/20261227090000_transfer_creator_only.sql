-- Proof of transfer is one thing only: the live channel creator id equals the
-- buyer Telegram id locked before payment. A seller who still holds admin rights
-- is not a blocker: the buyer is the creator, so the buyer can remove the seller
-- at any time. The check never pays. A pass only starts the normal review window.
--
-- p_seller_admin stays in the signature so the deployed bot keeps working. The
-- value is ignored.

create or replace function public.transfer_verify_finish(
  p_code         text,
  p_tg_id        bigint,
  p_tg_username  text,
  p_creator_id   bigint,
  p_seller_admin boolean,
  p_chat_id      bigint,
  p_chat_title   text,
  p_is_member    boolean default null,
  p_tg_name      text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_c  public.transfer_verify_codes;
  v_t  public.transfer_offers;
  v_d  public.deals;
  v_link json;
  v_reason text;
  v_lock json;
begin
  select * into v_c from public.transfer_verify_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;

  if v_c.id is null then
    return json_build_object('ok', false,
      'error', 'This code is not valid. Open MelaSeek and press “Verify with Telegram” again.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false,
      'error', 'This code was already used. Each code works one time. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'failed' then
    return json_build_object('ok', false,
      'error', 'This code was closed after a failed check. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'expired' then
    if v_c.reason = 'replaced by a new code' then
      return json_build_object('ok', false,
        'error', 'This code was replaced by a newer code. MelaSeek shows the newest code — use that one.');
    end if;
    if v_c.reason = 'draft cancelled' then
      return json_build_object('ok', false,
        'error', 'This code was cancelled in MelaSeek. Make a new one when you are ready.');
    end if;
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.transfer_verify_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false,
      'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false,
      'error', 'This code is open with another Telegram account. Make a new one in MelaSeek.');
  end if;

  select * into v_t from public.transfer_offers where deal_id = v_c.deal_id;
  if v_t.id is not null then
    select * into v_d from public.deals where id = v_t.deal_id;
    if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired', 'superseded') then
      return json_build_object('ok', false, 'error', 'This offer is closed. Nothing was changed.');
    end if;
  end if;

  -- Buyer, before payment: membership is enough. The seller still owns it.
  if v_c.role = 'buyer' and v_t.id is not null and v_d.status::text = 'pending' then
    if p_is_member is not true then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'buyer is not a member of the chat', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false,
        'error', 'This Telegram account is not a member of the channel. Join the channel with this account, then press Confirm again.');
    end if;

    v_lock := public.transfer_lock_buyer(
      v_t.deal_id, v_c.user_id, p_tg_id, p_tg_username, p_tg_name,
      true, p_chat_id, p_chat_title);

    if (v_lock ->> 'error') is not null then
      update public.transfer_verify_codes
         set status = 'failed', reason = v_lock ->> 'error', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', v_lock ->> 'error');
    end if;

    v_link := public.transfer_link_identity(v_c.user_id, 'telegram', p_tg_id::text, p_tg_username);
    if (v_link ->> 'error') is not null then
      return json_build_object('ok', false, 'error', v_link ->> 'error');
    end if;

    update public.transfer_verify_codes
       set status = 'used', tg_user_id = p_tg_id, used_at = now(),
           chat_id = coalesce(p_chat_id, chat_id),
           chat_title = coalesce(p_chat_title, chat_title)
     where id = v_c.id;

    return json_build_object(
      'ok', true,
      'role', 'buyer',
      'locked', true,
      'verified_id', p_tg_id,
      'username', p_tg_username,
      'chat_title', coalesce(p_chat_title, v_c.asset_ref),
      'seller_telegram_id', v_lock ->> 'seller_telegram_id',
      'message', 'Buyer account locked. Pay into escrow. The seller must transfer to this exact Telegram account.'
    );
  end if;

  if p_creator_id is null then
    return json_build_object('ok', false,
      'error', 'MelaSeek cannot read the admins of this chat. Add @MelaSeek_verify_bot as an admin, then try again.');
  end if;

  if p_creator_id <> p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed',
           reason = 'Telegram account ' || p_tg_id || ' is not the creator (' || p_creator_id || ')',
           tg_user_id = coalesce(tg_user_id, p_tg_id)
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'This Telegram account is not the creator of the channel. Switch to the account that owns it, then make a new code in MelaSeek.');
  end if;

  -- After payment the hand-over must go to the account locked before payment.
  if v_c.role = 'buyer' and v_t.id is not null
     and v_t.buyer_telegram_id is not null and v_t.buyer_telegram_id <> p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'not the locked buyer Telegram account', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'Only the Telegram account locked before payment can complete this transfer. The deal is locked to id ' ||
               v_t.buyer_telegram_id || '.');
  end if;

  -- No seller-admin rule here. The creator id is the proof.

  v_link := public.transfer_link_identity(v_c.user_id, 'telegram', p_tg_id::text, p_tg_username);
  if (v_link ->> 'error') is not null then
    return json_build_object('ok', false, 'error', v_link ->> 'error');
  end if;

  update public.transfer_verify_codes
     set status = 'used', tg_user_id = p_tg_id, used_at = now(),
         chat_id = coalesce(p_chat_id, chat_id),
         chat_title = coalesce(p_chat_title, chat_title)
   where id = v_c.id;

  if v_t.id is not null then
    update public.transfer_offers
       set asset_chat_id = coalesce(p_chat_id, asset_chat_id),
           asset_chat_title = coalesce(p_chat_title, asset_chat_title),
           verified_creator_id = p_creator_id,
           seller_telegram_id = case when v_c.role = 'seller' then p_tg_id else seller_telegram_id end,
           buyer_telegram_id = case when v_c.role = 'buyer' then p_tg_id else buyer_telegram_id end,
           buyer_tg_username = case when v_c.role = 'buyer' then p_tg_username else buyer_tg_username end,
           buyer_tg_name = case when v_c.role = 'buyer' then p_tg_name else buyer_tg_name end,
           updated_at = now()
     where deal_id = v_t.deal_id;

    if v_c.role = 'seller' then
      perform public.transfer_record_check(
        v_t.deal_id, 'ownership', true,
        jsonb_build_object(
          'reason', 'Telegram id ' || p_tg_id || ' is the creator of "' ||
                    coalesce(p_chat_title, v_c.asset_ref) || '".',
          'stage', 'ownership', 'via', 'bot_code', 'chat_id', p_chat_id),
        v_c.user_id);
    else
      perform public.transfer_record_check(
        v_t.deal_id, 'transfer', true,
        jsonb_build_object(
          'reason', 'Buyer (Telegram id ' || p_tg_id || ') is the creator of "' ||
                    coalesce(p_chat_title, v_c.asset_ref) || '".',
          'stage', 'transfer', 'via', 'bot_code', 'chat_id', p_chat_id),
        v_c.user_id);
      update public.transfer_offers
         set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now())
       where deal_id = v_t.deal_id;
    end if;
  else
    v_reason := 'Telegram id ' || p_tg_id || ' is the creator of "' ||
                coalesce(p_chat_title, v_c.asset_ref) || '".';
    insert into public.transfer_prechecks
      (user_id, asset_type, asset_ref, method, passed, reason, asset_chat_id, asset_chat_title)
    values (v_c.user_id, v_c.asset_type, public.transfer_ref_norm(v_c.asset_ref),
            v_c.asset_type, true, v_reason, p_chat_id, p_chat_title);
  end if;

  return json_build_object(
    'ok', true,
    'role', v_c.role,
    'verified_id', p_tg_id,
    'chat_title', coalesce(p_chat_title, v_c.asset_ref),
    'message', case when v_c.role = 'seller'
      then 'Ownership verified. Go back to MelaSeek — the offer can be paid now.'
      else 'Transfer verified. The review window is open. The money is not paid yet.' end
  );
end;
$$;

revoke all on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) to service_role;
