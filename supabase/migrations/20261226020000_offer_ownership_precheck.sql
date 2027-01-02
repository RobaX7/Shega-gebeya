-- ============================================================================
-- Ownership check BEFORE the offer is sent.
--
-- The seller proves the account in the offer composer. The server runs the
-- check, stores the result, and create_transfer_offer() accepts the offer only
-- when a recent pass exists for that exact account. So the "Send offer" button
-- cannot be tricked into skipping the check.
--
-- Manual review types (domain, YouTube, TikTok, Instagram, game accounts) have
-- no automatic ownership check: an admin confirms ownership.
-- ============================================================================

-- 1. Check results, written only by the transfer-verify edge function ---------
create table if not exists public.transfer_prechecks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  asset_type  text not null,
  asset_ref   text not null,   -- normalised with public.transfer_ref_norm()
  method      text not null,
  passed      boolean not null,
  reason      text,
  ciphertext  text,            -- Telegram bot token, encrypted, copied to the deal
  checked_at  timestamptz not null default now()
);

create index if not exists transfer_prechecks_lookup_idx
  on public.transfer_prechecks (user_id, asset_type, asset_ref, checked_at desc);

alter table public.transfer_prechecks enable row level security;
-- No policy: the browser can never read or write this table.
revoke all on table public.transfer_prechecks from public, anon, authenticated;

-- 2. One normal form for a link, used by both sides of the check --------------
create or replace function public.transfer_ref_norm(p_ref text)
returns text
language sql
immutable
as $$
  select lower(
    regexp_replace(
      regexp_replace(trim(coalesce(p_ref, '')), '^https?://', '', 'i'),
      '/+$', ''
    )
  );
$$;

-- 3. Create a verified-transfer offer ----------------------------------------
-- Same signature as before, so the client call and the grants do not change.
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
  v_status   text := 'ownership_pending';
  v_verified timestamptz;
  v_reason   text;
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

  -- Only these types have an automatic ownership check.
  v_auto := v_asset in ('telegram_channel', 'telegram_group', 'telegram_bot', 'discord', 'github');

  -- A seller must pass the check in the composer first. A buyer who offers to
  -- buy leaves ownership to the seller, as before.
  if v_auto and v_sender_sells then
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

    v_status   := 'ownership_verified';
    v_verified := now();
    v_reason   := coalesce(v_pc.reason, 'Ownership checked before the offer');
  end if;

  -- The shared offer path does all the conversation, side and price checks.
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

  insert into public.transfer_offers
    (deal_id, conversation_id, created_by, seller_user, buyer_user,
     asset_type, asset_label, asset_ref, proof_note, proof_url,
     method, risk, status, ownership_deadline,
     ownership_verified_at, last_check, last_check_at)
  values
    (v_deal.id, p_conversation, v_uid, v_seller, v_buyer,
     v_asset, nullif(trim(coalesce(p_asset_label, '')), ''), trim(p_asset_ref),
     nullif(trim(coalesce(p_proof_note, '')), ''), nullif(trim(coalesce(p_proof_url, '')), ''),
     v_rules ->> 'method', v_rules ->> 'risk', v_status,
     now() + make_interval(hours => coalesce(v_s.ownership_hours, 24)),
     v_verified,
     case when v_verified is null then null
          else jsonb_build_object('reason', v_reason, 'stage', 'ownership', 'at', now()) end,
     v_verified)
  returning id into v_id;

  -- The seller's bot token was already checked in the composer: the hand-over
  -- stage needs it to prove the old token was revoked.
  if v_auto and v_asset = 'telegram_bot' and coalesce(v_pc.ciphertext, '') <> '' then
    insert into public.transfer_secrets (deal_id, kind, ciphertext)
    values (v_deal.id, 'bot_token_seller', v_pc.ciphertext)
    on conflict (deal_id) do update set ciphertext = excluded.ciphertext;
  end if;

  if v_verified is not null then
    insert into public.notifications (user_id, title, body)
    values (v_buyer,
            'Ownership verified',
            'The seller proved ownership of "' || trim(p_asset_ref) || '". You can accept and pay into escrow.');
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

-- 4. Admin decision: confirm ownership of a manual-review asset ---------------
create or replace function public.admin_resolve_transfer(
  p_deal     uuid,
  p_decision text,   -- 'release' | 'refund' | 'verify_transfer' | 'reject_transfer' | 'verify_ownership'
  p_note     text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_t    public.transfer_offers;
  v_d    public.deals;
  v_res  json;
begin
  if not public.is_admin(v_uid) then
    return json_build_object('error', 'Admins only');
  end if;
  if length(trim(coalesce(p_note, ''))) < 5 then
    return json_build_object('error', 'Add a short note with the decision');
  end if;

  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t is null then
    return json_build_object('error', 'This deal is not a verified transfer');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d is null then
    return json_build_object('error', 'Deal not found');
  end if;

  if p_decision = 'verify_ownership' then
    update public.transfer_offers
       set status = 'ownership_verified',
           ownership_verified_at = coalesce(ownership_verified_at, now()),
           admin_note = p_note,
           last_check = jsonb_build_object('reason', p_note, 'stage', 'ownership', 'at', now()),
           updated_at = now()
     where deal_id = p_deal;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_verified_ownership', jsonb_build_object('note', p_note));
    insert into public.notifications (user_id, title, body)
    values (v_d.buyer_id, 'Ownership confirmed', 'MelaSeek support confirmed the seller owns "' || v_t.asset_ref || '". You can pay into escrow.');
    return json_build_object('success', true, 'message', 'Ownership confirmed by admin');
  end if;

  if p_decision = 'verify_transfer' then
    update public.transfer_offers
       set status = 'admin_approved',
           transfer_verified_at = coalesce(transfer_verified_at, now()),
           admin_note = p_note,
           updated_at = now()
     where deal_id = p_deal;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_verified_transfer', jsonb_build_object('note', p_note));
    return json_build_object('success', true, 'message', 'Transfer confirmed by admin');
  end if;

  if p_decision = 'reject_transfer' then
    update public.transfer_offers
       set status = 'held', admin_note = p_note, updated_at = now()
     where deal_id = p_deal;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_rejected_transfer', jsonb_build_object('note', p_note));
    return json_build_object('success', true, 'message', 'Transfer marked unverified — funds stay held');
  end if;

  if p_decision = 'release' then
    update public.transfer_offers
       set status = 'admin_approved',
           transfer_verified_at = coalesce(transfer_verified_at, now()),
           admin_note = p_note,
           updated_at = now()
     where deal_id = p_deal;
    v_res := public._deal_settle(p_deal, 'release', v_uid, p_note);
    if (v_res ->> 'success')::boolean is true then
      update public.transfer_offers set status = 'released', updated_at = now() where deal_id = p_deal;
    end if;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_release', jsonb_build_object('note', p_note));
    return v_res;
  end if;

  if p_decision = 'refund' then
    v_res := public._deal_settle(p_deal, 'refund', v_uid, p_note);
    if (v_res ->> 'success')::boolean is true then
      update public.transfer_offers set status = 'refunded', admin_note = p_note, updated_at = now() where deal_id = p_deal;
    end if;
    insert into public.transfer_audit (deal_id, actor_id, actor_role, action, detail)
    values (p_deal, v_uid, 'admin', 'admin_refund', jsonb_build_object('note', p_note));
    return v_res;
  end if;

  return json_build_object('error', 'Unknown decision');
end;
$$;

revoke all on function public.admin_resolve_transfer(uuid, text, text) from public;
grant execute on function public.admin_resolve_transfer(uuid, text, text) to authenticated;
