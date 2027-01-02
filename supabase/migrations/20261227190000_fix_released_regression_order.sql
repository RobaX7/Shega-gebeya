-- Fix trigger ordering: mark the deal delivered before the transfer update that can auto-release it.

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

create or replace function public.transfer_apply_chat_event(
  p_event            text,
  p_chat_id          bigint,
  p_chat_title       text default null,
  p_actor_tg_id      bigint default null,
  p_actor_username   text default null,
  p_actor_name       text default null,
  p_subject_tg_id    bigint default null,
  p_subject_username text default null,
  p_subject_name     text default null,
  p_old_status       text default null,
  p_new_status       text default null,
  p_raw              jsonb default '{}'::jsonb
)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t   public.transfer_offers;
  v_d   public.deals;
  v_s   public.transfer_settings;
  v_n   int := 0;
  v_review_hours int;
  v_verified boolean;
  v_ok boolean;
begin
  if p_chat_id is null then
    return json_build_object('success', true, 'applied', 0);
  end if;
  select * into v_s from public.transfer_settings where id = true;

  for v_t in
    select t.* from public.transfer_offers t
      join public.deals d on d.id = t.deal_id
     where t.asset_chat_id = p_chat_id
       and d.status::text in ('paid', 'delivered', 'disputed')
       and t.status not in ('released', 'refunded', 'cancelled', 'superseded')
     for update of t
  loop
    select * into v_d from public.deals where id = v_t.deal_id for update;
    insert into public.transfer_chat_events
      (deal_id, chat_id, chat_title, event, actor_tg_id, actor_username,
       actor_name, subject_tg_id, subject_username, subject_name,
       old_status, new_status, raw)
    values
      (v_t.deal_id, p_chat_id, p_chat_title, p_event, p_actor_tg_id,
       p_actor_username, p_actor_name, p_subject_tg_id, p_subject_username,
       p_subject_name, p_old_status, p_new_status, p_raw);

    if p_event in ('bot_removed', 'bot_left', 'bot_access_lost') then
      if v_t.status not in ('held', 'released', 'refunded', 'cancelled', 'superseded') then
        update public.transfer_offers
           set status = 'held',
               bot_removed_at = now(),
               bot_removed_by = p_actor_tg_id,
               bot_removed_action = coalesce(p_old_status, '?') || ' -> ' || coalesce(p_new_status, '?'),
               updated_at = now()
         where id = v_t.id;
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'bot_removed_frozen',
                jsonb_build_object('actor', p_actor_tg_id, 'actor_username', p_actor_username,
                                   'old', p_old_status, 'new', p_new_status,
                                   'reason', 'The bot lost access. Money stays in escrow for admin review.'));
        insert into public.notifications (user_id, title, body)
        values (v_d.seller_id, 'Transfer frozen — MelaSeek lost bot access',
                'The MelaSeek bot was removed from "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '". Money stays in escrow. MelaSeek support will review the account and the log. Do not pay or refund by hand.');
        insert into public.notifications (user_id, title, body)
        values (v_d.buyer_id, 'Transfer frozen — MelaSeek lost bot access',
                'The MelaSeek bot was removed from "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '". Money stays in escrow. MelaSeek support will check the live owner and the log. Nothing is refunded or paid automatically.');
      end if;
    end if;

    -- Only treat the owner change as a real transfer when the subject is the
    -- locked buyer AND different from the creator at payment.
    v_ok := (p_event = 'owner_changed'
             and p_new_status = 'creator'
             and p_subject_tg_id is not null
             and v_t.buyer_telegram_id is not null
             and p_subject_tg_id = v_t.buyer_telegram_id
             and (v_t.creator_at_payment is null or v_t.creator_at_payment <> v_t.buyer_telegram_id)
             and (v_t.seller_telegram_id is null or v_t.seller_telegram_id <> v_t.buyer_telegram_id));

    if v_ok then
      v_verified := v_t.buyer_creator_seen_at is null;
      if v_verified then
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'buyer_locked_id_seen_as_creator',
                jsonb_build_object('buyer_telegram_id', p_subject_tg_id,
                                   'username', p_subject_username,
                                   'chat_id', p_chat_id,
                                   'at', now()));
      end if;

      v_review_hours := case when v_t.risk = 'high'
                             then coalesce(v_s.high_risk_review_hours, 120)
                             else coalesce(v_s.review_hours, 24) end;

      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = v_t.deal_id and status::text = 'paid';
      end if;

      update public.transfer_offers
         set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()),
             verified_creator_id = p_subject_tg_id,
             asset_chat_title = coalesce(p_chat_title, asset_chat_title),
             status = case when status in ('transfer_pending', 'ownership_verified')
                           then 'review_window' else status end,
             transfer_verified_at = case when status in ('transfer_pending', 'ownership_verified')
                                         then coalesce(transfer_verified_at, now()) else transfer_verified_at end,
             review_started_at = case when status in ('transfer_pending', 'ownership_verified')
                                      then now() else review_started_at end,
             review_deadline = case when status in ('transfer_pending', 'ownership_verified')
                                    then now() + make_interval(hours => v_review_hours) else review_deadline end,
             last_check = jsonb_build_object('reason', 'Live owner is the locked buyer Telegram id.',
                                             'stage', 'transfer', 'via', 'chat_member', 'at', now()),
             last_check_at = now(),
             updated_at = now()
       where id = v_t.id;

      if v_verified then
        insert into public.notifications (user_id, title, body)
        values (v_d.buyer_id, 'Transfer verified — review window is open',
                '"' || coalesce(p_chat_title, v_t.asset_ref) ||
                '" is now owned by your locked Telegram account. The money is not paid yet. The review window is open.');
        insert into public.notifications (user_id, title, body)
        values (v_d.seller_id, 'Transfer verified by MelaSeek',
                'The buyer of "' || coalesce(p_chat_title, v_t.asset_ref) ||
                '" is now the owner. The review window is open. The money stays in escrow until it ends.');
      end if;
    elsif p_event = 'owner_changed'
          and p_new_status = 'creator'
          and p_subject_tg_id is not null
          and v_t.buyer_telegram_id is not null
          and p_subject_tg_id = v_t.buyer_telegram_id then
      -- Same account on both sides: freeze instead of releasing.
      if v_t.status not in ('held', 'released', 'refunded', 'cancelled', 'superseded') then
        update public.transfer_offers
           set status = 'held', updated_at = now()
         where id = v_t.id;
        insert into public.transfer_audit (deal_id, action, detail)
        values (v_t.deal_id, 'held_same_account',
                jsonb_build_object('buyer_telegram_id', p_subject_tg_id,
                                   'creator_at_payment', v_t.creator_at_payment,
                                   'reason', 'Buyer account equals seller account; no real transfer.'));
      end if;
    end if;

    v_n := v_n + 1;
  end loop;

  if v_n = 0 then
    insert into public.transfer_chat_events
      (chat_id, chat_title, event, actor_tg_id, actor_username, actor_name,
       subject_tg_id, subject_username, subject_name, old_status, new_status, raw)
    values
      (p_chat_id, p_chat_title, p_event, p_actor_tg_id, p_actor_username,
       p_actor_name, p_subject_tg_id, p_subject_username, p_subject_name,
       p_old_status, p_new_status, p_raw);
  end if;

  return json_build_object('success', true, 'applied', v_n);
end;
$$;

revoke all on function public.transfer_apply_chat_event(text,bigint,text,bigint,text,text,bigint,text,text,text,text,jsonb) from public, anon, authenticated;
grant execute on function public.transfer_apply_chat_event(text,bigint,text,bigint,text,text,bigint,text,text,text,text,jsonb) to service_role;

create or replace function public.transfer_watch_apply(
  p_deal             uuid,
  p_chat_id          bigint,
  p_chat_title       text,
  p_creator_id       bigint,
  p_bot_ok           boolean,
  p_creator_username text default null,
  p_creator_name     text default null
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
  v_status text;
  v_real_change boolean;
begin
  select * into v_t from public.transfer_offers where deal_id = p_deal for update;
  if v_t.id is null then
    return json_build_object('error', 'Transfer not found');
  end if;
  select * into v_d from public.deals where id = p_deal for update;
  if v_d.id is null then
    return json_build_object('error', 'Deal not found');
  end if;
  select * into v_s from public.transfer_settings where id = true;

  update public.transfer_offers
     set last_watch_at = now(),
         asset_chat_id = coalesce(p_chat_id, asset_chat_id),
         asset_chat_title = coalesce(p_chat_title, asset_chat_title),
         watch_failures = case when p_bot_ok then 0 else watch_failures + 1 end,
         updated_at = now()
   where id = v_t.id;

  if not p_bot_ok then
    if v_t.status not in ('held', 'released', 'refunded', 'cancelled', 'superseded') then
      update public.transfer_offers
         set status = 'held',
             bot_removed_at = coalesce(bot_removed_at, now()),
             bot_removed_action = 'backup watch could not read the chat as admin',
             updated_at = now()
       where id = v_t.id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'bot_access_lost_frozen',
              jsonb_build_object('chat_id', p_chat_id, 'reason', 'backup watch: bot is not an admin or chat is gone'));
      insert into public.notifications (user_id, title, body)
      values (v_d.seller_id, 'Transfer frozen — MelaSeek lost bot access',
              'The backup check could not read "' || v_t.asset_ref ||
              '". Money stays in escrow for support review. Nothing is paid or refunded automatically.');
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Transfer frozen — MelaSeek lost bot access',
              'The backup check could not read "' || v_t.asset_ref ||
              '". MelaSeek support will check the live owner and the log. Nothing is paid or refunded automatically.');
    end if;
    return json_build_object('success', true, 'status', 'held', 'reason', 'bot cannot read the chat');
  end if;

  v_real_change := (p_creator_id is not null
    and v_t.buyer_telegram_id is not null
    and p_creator_id = v_t.buyer_telegram_id
    and (v_t.creator_at_payment is null or v_t.creator_at_payment <> v_t.buyer_telegram_id)
    and (v_t.seller_telegram_id is null or v_t.seller_telegram_id <> v_t.buyer_telegram_id));

  if v_real_change then
    if v_t.buyer_creator_seen_at is null then
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'buyer_locked_id_seen_as_creator',
              jsonb_build_object('buyer_telegram_id', p_creator_id,
                                 'username', p_creator_username,
                                 'chat_id', p_chat_id, 'at', now()));
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Your account is now the owner',
              '"' || v_t.asset_ref || '" now belongs to your locked Telegram account. The review window continues.');
    end if;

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
       set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()),
           verified_creator_id = p_creator_id,
           status = case when status in ('transfer_pending', 'ownership_verified')
                         then 'review_window' else status end,
           transfer_verified_at = case when status in ('transfer_pending', 'ownership_verified')
                                       then coalesce(transfer_verified_at, now()) else transfer_verified_at end,
           review_started_at = case when status in ('transfer_pending', 'ownership_verified')
                                    then coalesce(review_started_at, now()) else review_started_at end,
           review_deadline = case when status in ('transfer_pending', 'ownership_verified')
                                  then now() + make_interval(hours => v_review_hours) else review_deadline end,
           last_check = jsonb_build_object('reason', 'Backup watch: locked buyer is the live creator.',
                                           'stage', 'transfer', 'via', 'watch', 'at', now()),
           last_check_at = now(),
           updated_at = now()
     where id = v_t.id;
  elsif p_creator_id is not null
        and v_t.buyer_telegram_id is not null
        and p_creator_id = v_t.buyer_telegram_id then
    -- Same account on both sides: freeze, never release.
    if v_t.status not in ('held', 'released', 'refunded', 'cancelled', 'superseded') then
      update public.transfer_offers
         set status = 'held', updated_at = now()
       where id = v_t.id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'held_same_account',
              jsonb_build_object('buyer_telegram_id', p_creator_id,
                                 'creator_at_payment', v_t.creator_at_payment,
                                 'reason', 'Buyer account equals seller account; no real transfer.'));
    end if;
  end if;

  select status into v_status from public.transfer_offers where id = v_t.id;
  return json_build_object('success', true, 'status', v_status,
                           'buyer_is_creator', p_creator_id is not null and p_creator_id = v_t.buyer_telegram_id);
end;
$$;

revoke all on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) from public, anon, authenticated;
grant execute on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) to service_role;
