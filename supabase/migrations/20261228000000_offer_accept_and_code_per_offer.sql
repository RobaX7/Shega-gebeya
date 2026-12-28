-- Two rules for Telegram channel/group deals:
--   1. Ownership is proven by a NEW bot code for each offer. An old pass or an
--      old precheck row can never tick "ownership verified" for a new offer.
--      Each used code can verify one offer only.
--   2. The seller accepts a buyer's offer on the server. The sender can never
--      accept their own offer, so an own offer never shows "Accept offer".
-- Payment, release and same-account protections are unchanged.

-- 1. Columns ------------------------------------------------------------------
alter table public.transfer_offers
  add column if not exists seller_accepted_at timestamptz;

alter table public.transfer_verify_codes
  add column if not exists used_for_deal uuid references public.deals(id) on delete set null;

-- A seller who created the offer already accepted it. Live offers made before
-- this change are kept: their verified ownership means the seller accepted.
update public.transfer_offers
   set seller_accepted_at = coalesce(created_at, now())
 where seller_accepted_at is null
   and ownership_verified_at is not null
   and method in ('telegram_channel', 'telegram_group');

-- 2. The draft is verified only by a used, unconsumed seller code -------------
create or replace function public.transfer_draft_get(p_conversation uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_d        public.transfer_offer_drafts;
  v_c        public.transfer_verify_codes;
  v_verified boolean := false;
begin
  if v_uid is null or p_conversation is null then
    return null;
  end if;
  select * into v_d
    from public.transfer_offer_drafts
   where user_id = v_uid and conversation_id = p_conversation
   order by updated_at desc limit 1;
  if v_d.id is null then
    return null;
  end if;

  if v_d.verify_code_id is not null then
    select * into v_c from public.transfer_verify_codes where id = v_d.verify_code_id;
    if v_c.id is not null and v_c.status in ('pending', 'opened') and v_c.expires_at < now() then
      update public.transfer_verify_codes
         set status = 'expired', reason = 'expired'
       where id = v_c.id;
      v_c.status := 'expired';
    end if;
  end if;

  -- A new Telegram offer needs a new code. Only a used seller code that no
  -- offer has consumed yet counts. An old precheck pass does not count.
  -- Other platforms keep the precheck pass.
  if v_d.asset_type in ('telegram_channel', 'telegram_group') then
    select exists (
      select 1 from public.transfer_verify_codes pc
       where pc.user_id = v_uid
         and pc.role = 'seller'
         and pc.asset_type = v_d.asset_type
         and public.transfer_ref_norm(pc.asset_ref) = v_d.asset_ref_norm
         and pc.status = 'used'
         and pc.used_for_deal is null
         and pc.used_at > now() - interval '2 hours'
    ) into v_verified;
  else
    select exists (
      select 1 from public.transfer_prechecks pc
       where pc.user_id = v_uid
         and pc.asset_type = v_d.asset_type
         and pc.asset_ref = v_d.asset_ref_norm
         and pc.passed
         and pc.checked_at > now() - interval '2 hours'
    ) into v_verified;
  end if;

  return json_build_object(
    'id', v_d.id,
    'conversation_id', v_d.conversation_id,
    'side', v_d.side,
    'asset_type', v_d.asset_type,
    'asset_ref', v_d.asset_ref,
    'title', v_d.title,
    'amount', v_d.amount,
    'note', v_d.note,
    'delivery_days', v_d.delivery_days,
    'product_id', v_d.product_id,
    'counter_of', v_d.counter_of,
    'verified', v_verified,
    'verify_code_id', v_d.verify_code_id,
    'code', v_c.code,
    'expires_at', v_c.expires_at,
    'chat_title', coalesce(v_c.chat_title, v_c.asset_ref),
    'verification', v_c.status,
    'updated_at', v_d.updated_at
  );
end;
$$;

revoke all on function public.transfer_draft_get(uuid) from public, anon;
grant execute on function public.transfer_draft_get(uuid) to authenticated;

-- 3. The seller accepts a buyer's offer (server side) -------------------------
create or replace function public.transfer_accept_offer(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid uuid := auth.uid();
  v_d   public.deals;
  v_t   public.transfer_offers;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d.id is null then
    return json_build_object('error', 'Offer not found');
  end if;
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'This offer is not a verified transfer');
  end if;
  if v_t.method not in ('telegram_channel', 'telegram_group') then
    return json_build_object('error', 'This offer does not use the Telegram bot');
  end if;
  if v_t.seller_user is distinct from v_uid then
    return json_build_object('error', 'Only the seller can accept this offer');
  end if;
  -- The sender never accepts their own offer.
  if v_t.created_by is not distinct from v_uid then
    return json_build_object('error', 'The sender cannot accept their own offer');
  end if;
  if v_d.status::text <> 'pending' then
    return json_build_object('error', 'This offer is no longer pending');
  end if;
  if v_t.seller_accepted_at is not null then
    return json_build_object('success', true, 'already', true, 'message', 'Offer accepted.');
  end if;

  update public.transfer_offers
     set seller_accepted_at = now(),
         updated_at = now()
   where id = v_t.id;

  insert into public.transfer_audit (deal_id, actor_id, action, detail)
  values (p_deal, v_uid, 'seller_accepted_offer',
          jsonb_build_object('created_by', v_t.created_by));

  insert into public.notifications (user_id, title, body)
  values (v_d.buyer_id, 'The seller accepted your offer',
          'Make sure @MelaSeek_verify_bot is an admin of "' || v_t.asset_ref ||
          '". The seller verifies ownership next.');

  return json_build_object('success', true, 'message', 'Offer accepted. The seller verifies ownership next.');
end;
$$;

revoke all on function public.transfer_accept_offer(uuid) from public, anon;
grant execute on function public.transfer_accept_offer(uuid) to authenticated;

-- 4. Offer creation: Telegram ownership needs a new, unconsumed code ----------
create or replace function public.create_transfer_offer(
  p_conversation  uuid,
  p_title         text,
  p_amount        numeric,
  p_note          text default null,
  p_delivery_days int default null,
  p_supersedes    uuid default null,
  p_i_am_selling  boolean default true,
  p_asset_type    text default 'other',
  p_asset_label   text default null,
  p_asset_ref     text default null,
  p_proof_note    text default null,
  p_proof_url     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid      uuid := auth.uid();
  v_rules    json;
  v_res      json;
  v_deal     public.deals;
  v_id       uuid;
  v_asset    text := lower(trim(coalesce(p_asset_type, 'other')));
  v_seller   uuid;
  v_buyer    uuid;
  v_s        public.transfer_settings;
  v_sender_sells boolean := coalesce(p_i_am_selling, true);
  v_auto     boolean;
  v_pc       public.transfer_prechecks;
  v_code     public.transfer_verify_codes;
  v_status   text := 'ownership_pending';
  v_verified timestamptz;
  v_reason   text;
  v_chat     bigint;
  v_chat_title text;
  v_dup      public.transfer_offers;
  v_dup_deal public.deals;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  v_rules := public.transfer_asset_rules(v_asset);
  if v_rules is null then
    return json_build_object('error', 'Choose the type of thing you are transferring');
  end if;
  if length(trim(coalesce(p_asset_ref, ''))) < 2 then
    return json_build_object('error', 'Add the link or username of the account');
  end if;
  if length(coalesce(p_asset_ref, '')) > 300 then
    return json_build_object('error', 'That link is too long');
  end if;
  if length(coalesce(p_proof_note, '')) > 1000 then
    return json_build_object('error', 'Keep the note under 1000 characters');
  end if;
  if v_asset = 'other' and length(trim(coalesce(p_asset_label, ''))) < 2 then
    return json_build_object('error', 'Say what you are transferring');
  end if;
  v_auto := v_asset in ('telegram_channel', 'telegram_group', 'telegram_bot', 'discord', 'github');
  if v_auto and v_sender_sells then
    if v_asset in ('telegram_channel', 'telegram_group') then
      -- A new code for every offer. The code must be used by the creator and
      -- not yet spent on another offer.
      select * into v_code
        from public.transfer_verify_codes
       where user_id = v_uid
         and role = 'seller'
         and asset_type = v_asset
         and public.transfer_ref_norm(asset_ref) = public.transfer_ref_norm(p_asset_ref)
         and status = 'used'
         and used_for_deal is null
         and used_at > now() - interval '2 hours'
       order by used_at desc
       limit 1
       for update;
      if v_code.id is null then
        return json_build_object('error',
          'Verify ownership with a new Telegram code for this offer before you send it');
      end if;
      v_status      := 'ownership_verified';
      v_verified    := now();
      v_reason      := 'Telegram code confirmed the seller is the creator of "' ||
                       coalesce(v_code.chat_title, p_asset_ref) || '".';
      v_chat        := v_code.chat_id;
      v_chat_title  := v_code.chat_title;
    else
      select * into v_pc
        from public.transfer_prechecks
       where user_id = v_uid
         and asset_type = v_asset
         and asset_ref = public.transfer_ref_norm(p_asset_ref)
         and passed
         and checked_at > now() - interval '2 hours'
       order by checked_at desc
       limit 1;
      if v_pc.id is null then
        return json_build_object('error', 'Run the ownership check before you send this offer');
      end if;
      v_status      := 'ownership_verified';
      v_verified    := now();
      v_reason      := coalesce(v_pc.reason, 'Ownership checked before the offer');
      v_chat        := v_pc.asset_chat_id;
      v_chat_title  := v_pc.asset_chat_title;
    end if;
  end if;
  v_res := public.create_deal_offer(
    p_conversation, p_title, p_amount, p_note, p_delivery_days,
    null, p_supersedes, p_i_am_selling
  );
  if (v_res ->> 'deal_id') is null then
    return v_res;
  end if;
  select * into v_deal from public.deals where id = (v_res ->> 'deal_id')::uuid;
  select * into v_s from public.transfer_settings where id = true;
  v_seller := coalesce(v_deal.payee_id, v_deal.seller_id);
  v_buyer  := coalesce(v_deal.payer_id, v_deal.buyer_id);
  select t.* into v_dup
    from public.transfer_offers t
    join public.deals d on d.id = t.deal_id
   where t.seller_user = v_seller
     and t.asset_type = v_asset
     and t.status not in ('released', 'refunded', 'cancelled', 'ownership_expired', 'superseded',
                          'declined', 'expired', 'closed')
     and d.status::text not in ('declined', 'cancelled', 'expired', 'closed', 'released',
                               'refunded', 'superseded')
     and (
       public.transfer_ref_norm(t.asset_ref) = public.transfer_ref_norm(p_asset_ref)
       or (v_chat is not null and t.asset_chat_id = v_chat)
     )
   order by t.created_at desc
   limit 1;

  if v_dup.id is not null then
    select * into v_dup_deal from public.deals where id = v_dup.deal_id for update;
    -- The seller replacing their own unpaid offer is not an error: the old
    -- offer is closed, then the new one is sent. A funded offer is untouched.
    if v_sender_sells and v_dup.created_by = v_uid
       and v_dup_deal.status::text in ('pending', 'superseded') then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'superseded', superseded_by = v_deal.id,
             closed_at = now(), updated_at = now()
       where id = v_dup.deal_id and status::text = 'pending';
      update public.transfer_offers
         set status = 'superseded', updated_at = now()
       where id = v_dup.id;
      insert into public.transfer_audit (deal_id, actor_id, action, detail)
      values (v_dup.deal_id, v_uid, 'superseded_by_new_offer',
              jsonb_build_object('new_deal_id', v_deal.id, 'asset_ref', trim(p_asset_ref)));
    else
      perform set_config('shega.deal_rpc', '1', true);
      delete from public.deals where id = v_deal.id;
      return json_build_object('error',
        'This account is already in an open offer that cannot be replaced. Finish or cancel that offer first.');
    end if;
  end if;

  insert into public.transfer_offers
    (deal_id, conversation_id, created_by, seller_user, buyer_user,
     asset_type, asset_label, asset_ref, proof_note, proof_url,
     method, risk, status, ownership_deadline, transfer_deadline,
     ownership_verified_at, last_check, last_check_at,
     asset_chat_id, asset_chat_title, seller_accepted_at)
  values
    (v_deal.id, p_conversation, v_uid, v_seller, v_buyer,
     v_asset, nullif(trim(coalesce(p_asset_label, '')), ''), trim(p_asset_ref),
     nullif(trim(coalesce(p_proof_note, '')), ''), nullif(trim(coalesce(p_proof_url, '')), ''),
     v_rules ->> 'method', v_rules ->> 'risk', v_status,
     now() + make_interval(hours => coalesce(v_s.ownership_hours, 24)),
     case when v_verified is null then null
          else now() + make_interval(hours => coalesce(v_s.transfer_hours, 72)) end,
     v_verified,
     case when v_verified is null then null
          else jsonb_build_object('reason', v_reason, 'stage', 'ownership',
                                  'via', case when v_code.id is null then 'precheck' else 'bot_code' end,
                                  'at', now()) end,
     v_verified,
     v_chat, v_chat_title,
     case when v_sender_sells then now() else null end)
  returning id into v_id;

  -- This code is spent on this offer. It can never verify another one.
  if v_code.id is not null then
    update public.transfer_verify_codes
       set used_for_deal = v_deal.id
     where id = v_code.id;
  end if;

  if v_auto and v_asset = 'telegram_bot' and coalesce(v_pc.ciphertext, '') <> '' then
    insert into public.transfer_secrets (deal_id, kind, ciphertext)
    values (v_deal.id, 'bot_token_seller', v_pc.ciphertext)
    on conflict (deal_id) do update set ciphertext = excluded.ciphertext;
  end if;
  if v_verified is not null then
    insert into public.notifications (user_id, title, body)
    values (v_buyer,
            'Ownership verified',
            'The seller proved ownership of "' || trim(p_asset_ref) || '". Join the channel, verify with Telegram, then pay into escrow.');
  else
    insert into public.notifications (user_id, title, body)
    values (v_seller,
            'Ownership still has to be checked',
            trim(p_title) || ' needs the ownership check. Open the chat and run it.');
  end if;
  return json_build_object(
    'success', true,
    'deal_id', v_deal.id,
    'transfer_id', v_id,
    'method', v_rules ->> 'method',
    'risk', v_rules ->> 'risk',
    'ownership_verified', v_verified is not null
  );
exception when others then
  return json_build_object('error', sqlerrm);
end;
$$;

revoke all on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) from public;
grant execute on function public.create_transfer_offer(uuid, text, numeric, text, int, uuid, boolean, text, text, text, text, text) to authenticated;

-- 5. Telegram ownership is written only by a bot code ------------------------
-- A live re-check by a person can no longer tick ownership for a Telegram
-- channel or group. Only the bot code writes that pass.
create or replace function public.transfer_record_check(
  p_deal    uuid,
  p_stage   text,
  p_passed  boolean,
  p_detail  jsonb,
  p_actor   uuid default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_s public.transfer_settings;
  v_review_hours int;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t is null then
    return json_build_object('error', 'Transfer not found');
  end if;
  select * into v_d from public.deals where id = p_deal;
  select * into v_s from public.transfer_settings where id = true;

  if v_d.status::text = 'disputed' then
    return json_build_object('error', 'This deal is in dispute and frozen');
  end if;
  if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired') then
    return json_build_object('error', 'This offer is closed');
  end if;

  if p_stage = 'ownership' then
    -- Ownership cannot be "found" after the buyer already paid.
    if v_d.status::text <> 'pending' then
      return json_build_object('error', 'This offer is already funded. Ownership can no longer change.');
    end if;
    -- Telegram: a new bot code for this offer is the only proof.
    if p_passed and v_t.method in ('telegram_channel', 'telegram_group')
       and coalesce(p_detail ->> 'via', '') <> 'bot_code' then
      return json_build_object('error',
        'Ownership of a Telegram offer is proven only with a new bot code. Press Verify ownership.');
    end if;
    if p_passed then
      update public.transfer_offers
         set status = 'ownership_verified',
             ownership_verified_at = now(),
             transfer_deadline = coalesce(transfer_deadline,
               now() + make_interval(hours => coalesce(v_s.transfer_hours, 72))),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Ownership verified',
              'The seller proved ownership of "' || v_t.asset_ref || '". You can now accept and pay into escrow.');
    else
      update public.transfer_offers
         set status = 'ownership_failed',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'ownership_verified' else 'ownership_failed' end);
  end if;

  if p_stage = 'transfer' then
    if p_passed then
      v_review_hours := case when v_t.risk = 'high'
                             then coalesce(v_s.high_risk_review_hours, 120)
                             else coalesce(v_s.review_hours, 24) end;

      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = p_deal and status::text = 'paid';
      end if;

      update public.transfer_offers
         set status = 'review_window',
             transfer_verified_at = now(),
             review_started_at = now(),
             review_deadline = now() + make_interval(hours => v_review_hours),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;

      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Transfer verified — review it',
              '"' || v_t.asset_ref || '" is now in your control. Check it, or open a dispute. Funds release after the review window.');
    else
      update public.transfer_offers
         set status = 'transfer_pending',
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
    end if;
    return json_build_object('success', true, 'status', case when p_passed then 'review_window' else 'transfer_pending' end);
  end if;

  if p_stage = 'bot_token' then
    update public.transfer_offers
       set last_check = p_detail,
           last_check_at = now(),
           updated_at = now()
     where deal_id = p_deal;
    return json_build_object('success', true);
  end if;

  return json_build_object('error', 'Unknown check stage');
end;
$$;

revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from public;
revoke all on function public.transfer_record_check(uuid, text, boolean, jsonb, uuid) from authenticated, anon;

-- 6. verify_finish: the seller must accept the buyer's offer first ------------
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
  v_seller_tg bigint;
begin
  select * into v_c from public.transfer_verify_codes
   where code = upper(trim(coalesce(p_code, ''))) for update;

  if v_c.id is null then
    return json_build_object('ok', false, 'error', 'This code is not valid. Open MelaSeek and press "Verify with Telegram" again.');
  end if;
  if v_c.status = 'used' then
    return json_build_object('ok', false, 'error', 'This code was already used. Each code works one time. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'failed' then
    return json_build_object('ok', false, 'error', 'This code was closed after a failed check. Make a new one in MelaSeek.');
  end if;
  if v_c.status = 'expired' then
    if v_c.reason = 'replaced by a new code' then
      return json_build_object('ok', false, 'error', 'This code was replaced by a newer code. MelaSeek shows the newest code — use that one.');
    end if;
    if v_c.reason = 'draft cancelled' then
      return json_build_object('ok', false, 'error', 'This code was cancelled in MelaSeek. Make a new one when you are ready.');
    end if;
    return json_build_object('ok', false, 'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.expires_at < now() then
    update public.transfer_verify_codes
       set status = 'expired', reason = coalesce(reason, 'expired')
     where id = v_c.id and status in ('pending', 'opened');
    return json_build_object('ok', false, 'error', 'This code expired. A code works for 10 minutes. Make a new one in MelaSeek.');
  end if;
  if v_c.tg_user_id is not null and v_c.tg_user_id <> p_tg_id then
    return json_build_object('ok', false, 'error', 'This code is open with another Telegram account. Make a new one in MelaSeek.');
  end if;

  select * into v_t from public.transfer_offers where deal_id = v_c.deal_id;
  if v_t.id is not null then
    select * into v_d from public.deals where id = v_t.deal_id;
    if v_d.status::text in ('released', 'refunded', 'cancelled', 'expired', 'superseded') then
      return json_build_object('ok', false, 'error', 'This offer is closed. Nothing was changed.');
    end if;
    -- The seller never verifies ownership on an offer they have not accepted.
    -- An offer the seller created needs no accept: they made it themselves.
    if v_c.role = 'seller'
       and v_t.method in ('telegram_channel', 'telegram_group')
       and v_t.seller_accepted_at is null then
      return json_build_object('ok', false,
        'error', 'The seller must accept the buyer''s offer before verifying ownership.');
    end if;
  end if;

  -- Buyer, before payment: membership is enough. The seller still owns it.
  if v_c.role = 'buyer' and v_t.id is not null and v_d.status::text = 'pending' then
    if p_is_member is not true then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'buyer is not a member of the chat', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', 'This Telegram account is not a member of the channel. Join the channel with this account, then press Confirm again.');
    end if;

    -- The same MelaSeek user cannot be on both sides.
    if v_t.seller_user is not distinct from v_c.user_id then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'same MelaSeek user on both sides', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', 'The same MelaSeek account cannot be both buyer and seller.');
    end if;

    -- The buyer cannot be the channel creator before payment (the creator is the seller).
    if p_creator_id is not null and p_creator_id = p_tg_id then
      update public.transfer_verify_codes
         set status = 'failed', reason = 'buyer is the channel creator', tg_user_id = p_tg_id
       where id = v_c.id;
      return json_build_object('ok', false, 'error', 'This Telegram account is the channel creator. Use a different account to buy.');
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

  -- Refuse if the buyer is the same as the seller's account (buyer role only).
  select coalesce(v_t.seller_telegram_id,
    (select external_id::bigint from public.transfer_identity_links
      where user_id = v_t.seller_user and provider = 'telegram')) into v_seller_tg;
  if v_c.role = 'buyer' and v_seller_tg is not null and v_seller_tg = p_tg_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'buyer is the seller account', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'The buyer account cannot be the seller''s account.');
  end if;

  -- A real transfer needs a real change: the creator at payment was the seller,
  -- and the locked buyer is a different account.
  if v_c.role = 'buyer' and v_t.creator_at_payment is not null
     and v_t.creator_at_payment = v_t.buyer_telegram_id then
    update public.transfer_verify_codes
       set status = 'failed', reason = 'no ownership change', tg_user_id = p_tg_id
     where id = v_c.id;
    return json_build_object('ok', false,
      'error', 'The owner has not changed. The buyer account is the same as the seller.');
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
                    coalesce(p_chat_title, v_c.asset_ref) || '" and the seller has no admin rights.',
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
      else 'Buyer account verified. Go back to MelaSeek to finish the transfer.' end
  );
end;
$$;

revoke all on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) from public, anon, authenticated;
grant execute on function public.transfer_verify_finish(text, bigint, text, bigint, boolean, bigint, text, boolean, text) to service_role;
