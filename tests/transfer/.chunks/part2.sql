revoke all on function public.transfer_verify_status(uuid) from public, anon;

grant execute on function public.transfer_verify_status(uuid) to authenticated;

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
    if v_d.status::text <> 'pending' then
      return json_build_object('error', 'This offer is already funded. Ownership can no longer change.');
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
      update public.transfer_offers
         set status = 'review_window',
             transfer_verified_at = now(),
             review_started_at = now(),
             review_deadline = now() + make_interval(hours => v_review_hours),
             last_check = p_detail,
             last_check_at = now(),
             updated_at = now()
       where deal_id = p_deal;
      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = p_deal;
      end if;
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

create or replace function public.transfer_start_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_s public.transfer_settings;
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    select * into v_s from public.transfer_settings where id = true;
    update public.transfer_offers
       set status = case when status = 'ownership_verified' then 'transfer_pending' else status end,
           transfer_deadline = coalesce(transfer_deadline,
             now() + make_interval(hours => coalesce(v_s.transfer_hours, 72))),
           updated_at = now()
     where deal_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_start_window on public.deals;

create trigger transfer_start_window
  after update on public.deals
  for each row execute function public.transfer_start_window();

create or replace function public.transfer_sync_deal_status()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text is distinct from old.status::text then
    if new.status::text = 'disputed' then
      update public.transfer_offers set status = 'disputed', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    elsif new.status::text = 'refunded' then
      insert into public.transfer_audit (deal_id, action, detail)
      values (new.id, 'refunded', jsonb_build_object('from', old.status));
      update public.transfer_offers set status = 'refunded', updated_at = now()
       where deal_id = new.id and status <> 'refunded';
    elsif new.status::text = 'released' then
      update public.transfer_offers set status = 'released', updated_at = now()
       where deal_id = new.id and status <> 'released';
    elsif new.status::text = 'cancelled' then
      update public.transfer_offers set status = 'cancelled', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_sync_deal_status on public.deals;

create trigger transfer_sync_deal_status
  after update on public.deals
  for each row execute function public.transfer_sync_deal_status();

alter table public.transfer_prechecks
  add column if not exists asset_chat_id    bigint,
  add column if not exists asset_chat_title text;

create or replace function public.transfer_block_unverified_release()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if new.status::text = 'released' and old.status::text <> 'released' then
    if exists (
      select 1 from public.transfer_offers t
       where t.deal_id = new.id
         and t.status not in ('release_due', 'released', 'admin_approved')
    ) then
      if not (public.is_admin(auth.uid())) then
        raise exception 'The transfer is not verified yet. The money stays in escrow.';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_block_unverified_release on public.deals;

create trigger transfer_block_unverified_release
  before update on public.deals
  for each row execute function public.transfer_block_unverified_release();

create or replace function public.settle_due_transfers()
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_row     record;
  v_held    int := 0;
  v_due     int := 0;
  v_expired int := 0;
begin
  for v_row in
    update public.transfer_offers
       set status = 'held', updated_at = now()
     where status in ('transfer_pending', 'ownership_verified')
       and transfer_deadline is not null
       and transfer_deadline < now()
    returning deal_id
  loop
    v_held := v_held + 1;
    insert into public.transfer_audit (deal_id, action, detail)
    values (v_row.deal_id, 'held_for_admin', jsonb_build_object('reason', 'transfer window ended'));
  end loop;
  for v_row in
    select d.id
      from public.deals d
      join public.transfer_offers t on t.deal_id = d.id
     where d.status::text = 'pending'
       and t.ownership_verified_at is null
       and t.ownership_deadline is not null
       and t.ownership_deadline < now()
  loop
    v_expired := v_expired + 1;
    perform set_config('shega.deal_rpc', '1', true);
    update public.deals
       set status = 'expired', closed_at = now(), updated_at = now()
     where id = v_row.id and status::text = 'pending';
    update public.transfer_offers
       set status = 'ownership_expired', updated_at = now()
     where deal_id = v_row.id and ownership_verified_at is null;
  end loop;
  for v_row in
    update public.transfer_offers t
       set status = 'release_due', release_due_at = now(), updated_at = now()
      from public.deals d
     where d.id = t.deal_id
       and t.status = 'review_window'
       and t.review_deadline is not null
       and t.review_deadline < now()
       and d.status::text in ('paid', 'delivered')
       and not exists (select 1 from public.deal_disputes dd
                        where dd.deal_id = t.deal_id and dd.status = 'open')
    returning t.deal_id, t.buyer_user
  loop
    v_due := v_due + 1;
    insert into public.notifications (user_id, title, body)
    values (v_row.buyer_user, 'Release is due',
            'The review window ended. Open the chat and confirm the transfer so the money can move.');
  end loop;
  return json_build_object('success', true, 'due', v_due, 'held', v_held, 'expired', v_expired);
end;
$$;

revoke all on function public.settle_due_transfers() from public;

grant execute on function public.settle_due_transfers() to authenticated;

create or replace function public.transfer_release_verified(
  p_deal  uuid,
  p_actor uuid,
  p_note  text default null
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
  v_d public.deals;
  v_res json;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'This deal is not a verified transfer');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_d.status::text not in ('paid', 'delivered') then
    return json_build_object('error', 'This deal is ' || v_d.status::text || ' and cannot be released');
  end if;
  if v_t.status not in ('review_window', 'release_due', 'admin_approved') then
    return json_build_object('error', 'The transfer is not verified yet. The money stays in escrow.');
  end if;
  if exists (select 1 from public.deal_disputes where deal_id = p_deal and status = 'open') then
    return json_build_object('error', 'This deal is disputed. Support decides.');
  end if;
  update public.transfer_offers
     set status = 'release_due',
         release_due_at = coalesce(release_due_at, now()),
         release_checked_at = now(),
         updated_at = now()
   where deal_id = p_deal;
  v_res := public._deal_settle(p_deal, 'release', p_actor, p_note);
  if (v_res ->> 'success')::boolean is true then
    update public.transfer_offers set status = 'released', updated_at = now() where deal_id = p_deal;
  end if;
  insert into public.transfer_audit (deal_id, actor_id, action, detail)
  values (p_deal, p_actor, 'release_verified', jsonb_build_object('result', v_res));
  return v_res;
end;
$$;

revoke all on function public.transfer_release_verified(uuid, uuid, text) from public, anon, authenticated;

create or replace function public.release_deal_escrow(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_uid  uuid := auth.uid();
  v_deal public.deals;
  v_t    public.transfer_offers;
begin
  if v_uid is null then
    return json_build_object('error', 'Please sign in');
  end if;
  select * into v_deal from public.deals where id = p_deal for update;
  if v_deal is null then
    return json_build_object('error', 'Deal not found');
  end if;
  if v_deal.buyer_id <> v_uid then
    return json_build_object('error', 'Only the buyer can release the funds');
  end if;
  if v_deal.status::text not in ('paid', 'delivered') then
    return json_build_object('error', 'This deal cannot be released');
  end if;
  select * into v_t from public.transfer_offers where deal_id = p_deal;
  if v_t.id is not null then
    return json_build_object('error',
      'MelaSeek must check the account once more before the money moves. Press "Check and release" in the transfer card.');
  end if;
  return public._deal_settle(p_deal, 'release', v_uid, null);
end;
$$;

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
  v_dup      public.transfer_offers;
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
  select * into v_dup
    from public.transfer_offers t
   where t.seller_user = v_seller
     and t.asset_type = v_asset
     and t.status not in ('released', 'refunded', 'cancelled', 'ownership_expired', 'superseded')
     and (
       public.transfer_ref_norm(t.asset_ref) = public.transfer_ref_norm(p_asset_ref)
       or (v_pc.asset_chat_id is not null and t.asset_chat_id = v_pc.asset_chat_id)
     )
   limit 1;
  if v_dup.id is not null then
    perform set_config('shega.deal_rpc', '1', true);
    delete from public.deals where id = v_deal.id;
    return json_build_object('error', 'This account is already in an open offer. Finish or cancel that offer first.');
  end if;
  insert into public.transfer_offers
    (deal_id, conversation_id, created_by, seller_user, buyer_user,
     asset_type, asset_label, asset_ref, proof_note, proof_url,
     method, risk, status, ownership_deadline, transfer_deadline,
     ownership_verified_at, last_check, last_check_at,
     asset_chat_id, asset_chat_title)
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
          else jsonb_build_object('reason', v_reason, 'stage', 'ownership', 'at', now()) end,
     v_verified,
     v_pc.asset_chat_id, v_pc.asset_chat_title)
  returning id into v_id;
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
