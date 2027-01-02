-- Fix: declined deals no longer block sending a new offer for the same asset.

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
       or (v_pc.asset_chat_id is not null and t.asset_chat_id = v_pc.asset_chat_id)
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
    elsif new.status::text = 'superseded' then
      update public.transfer_offers set status = 'superseded', updated_at = now()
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
    elsif new.status::text = 'declined' then
      update public.transfer_offers set status = 'declined', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    elsif new.status::text = 'expired' then
      update public.transfer_offers set status = 'expired', updated_at = now()
       where deal_id = new.id and status not in ('released', 'refunded');
    elsif new.status::text = 'closed' then
      update public.transfer_offers set status = 'closed', updated_at = now()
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

-- Repair stale rows: copy terminal deal status into transfer_offers.
update public.transfer_offers t
   set status = d.status::text, updated_at = now()
  from public.deals d
 where t.deal_id = d.id
   and d.status::text in ('declined', 'cancelled', 'expired', 'closed', 'superseded')
   and t.status is distinct from d.status::text;
