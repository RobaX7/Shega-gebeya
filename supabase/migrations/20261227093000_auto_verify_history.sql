-- Automatic transfer verification, a 24 hour hand-over deadline, and one
-- notification when the buyer paid and joined.
--
--  1. transfer_apply_chat_event: the chat_member owner change is the first
--     proof. It starts the review window once and never restarts it. Both
--     sides get an in-app notification. A later bot removal cannot undo it.
--  2. transfer_watch_apply: the 15 second backup does the same, and never
--     moves an existing review start or deadline.
--  3. transfer_start_window: the hand-over deadline is always 24 hours after
--     payment. settle_due_transfers already freezes a missed deadline.
--  4. transfer_paid_notice_take / transfer_paid_notice_done: the watcher sends
--     one Telegram message to the seller after the buyer paid and joined.

alter table public.transfer_offers
  add column if not exists paid_notice_at timestamptz;

-- 1. Record a chat change and react to it (server only) -----------------------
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

    -- The bot left or was removed. Never refund and never pay. Freeze.
    if p_event in ('bot_removed', 'bot_left', 'bot_access_lost') then
      if v_t.status <> 'held' then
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

    -- The locked buyer is now the creator. This one event is the proof of the
    -- transfer: record it, open the review window once, and tell both sides.
    -- A bot removal that follows cannot take this back.
    if p_event = 'owner_changed'
       and p_new_status = 'creator'
       and p_subject_tg_id is not null
       and v_t.buyer_telegram_id is not null
       and p_subject_tg_id = v_t.buyer_telegram_id then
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

      -- The review window starts once. A later event only updates the proof,
      -- so the deadline never moves back and money never gets closer by
      -- accident.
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

      if v_d.status::text = 'paid' then
        perform set_config('shega.deal_rpc', '1', true);
        update public.deals
           set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
         where id = v_t.deal_id;
      end if;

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
    end if;

    v_n := v_n + 1;
  end loop;

  -- Keep the event even when no paid deal matches, so the log is never lost.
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

-- 2. Apply one live watch result ---------------------------------------------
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
    -- A verified transfer stays verified: the owner change was already
    -- recorded. It freezes for review, but the proof is not thrown away.
    if v_t.status <> 'held' then
      update public.transfer_offers
         set status = 'held',
             bot_removed_at = coalesce(bot_removed_at, now()),
             bot_removed_action = 'backup watch could not read the chat as admin',
             updated_at = now()
       where id = v_t.id;
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'bot_access_lost_frozen',
              jsonb_build_object('chat_id', p_chat_id, 'reason', 'backup watch: bot is not an admin or chat is gone',
                                 'verified_before', v_t.buyer_creator_seen_at is not null));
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

  if p_creator_id is not null
     and v_t.buyer_telegram_id is not null
     and p_creator_id = v_t.buyer_telegram_id then
    if v_t.buyer_creator_seen_at is null then
      insert into public.transfer_audit (deal_id, action, detail)
      values (p_deal, 'buyer_locked_id_seen_as_creator',
              jsonb_build_object('buyer_telegram_id', p_creator_id,
                                 'username', p_creator_username,
                                 'chat_id', p_chat_id, 'at', now()));
      insert into public.notifications (user_id, title, body)
      values (v_d.buyer_id, 'Your account is now the owner',
              '"' || v_t.asset_ref || '" now belongs to your locked Telegram account. The review window continues.');
      insert into public.notifications (user_id, title, body)
      values (v_d.seller_id, 'Transfer verified by MelaSeek',
              'The buyer of "' || v_t.asset_ref ||
              '" is now the owner. The review window is open. The money stays in escrow until it ends.');
    end if;

    v_review_hours := case when v_t.risk = 'high'
                           then coalesce(v_s.high_risk_review_hours, 120)
                           else coalesce(v_s.review_hours, 24) end;
    update public.transfer_offers
       set buyer_creator_seen_at = coalesce(buyer_creator_seen_at, now()),
           verified_creator_id = p_creator_id,
           status = case when status in ('transfer_pending', 'ownership_verified')
                         then 'review_window' else status end,
           transfer_verified_at = case when status in ('transfer_pending', 'ownership_verified')
                                       then coalesce(transfer_verified_at, now()) else transfer_verified_at end,
           review_started_at = case when status in ('transfer_pending', 'ownership_verified')
                                    then now() else review_started_at end,
           review_deadline = case when status in ('transfer_pending', 'ownership_verified')
                                  then now() + make_interval(hours => v_review_hours) else review_deadline end,
           last_check = jsonb_build_object('reason', 'Backup watch: locked buyer is the live creator.',
                                           'stage', 'transfer', 'via', 'watch', 'at', now()),
           last_check_at = now(),
           updated_at = now()
     where id = v_t.id;

    if v_d.status::text = 'paid' then
      perform set_config('shega.deal_rpc', '1', true);
      update public.deals
         set status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
       where id = p_deal;
    end if;
  end if;

  select status into v_status from public.transfer_offers where id = v_t.id;
  return json_build_object('success', true, 'status', v_status,
                           'buyer_is_creator', p_creator_id is not null and p_creator_id = v_t.buyer_telegram_id);
end;
$$;

revoke all on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) from public, anon, authenticated;
grant execute on function public.transfer_watch_apply(uuid,bigint,text,bigint,boolean,text,text) to service_role;

-- 3. A fixed 24 hour hand-over deadline after payment -------------------------
create or replace function public.transfer_start_window()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_t public.transfer_offers;
begin
  if new.status::text = 'paid' and old.status::text = 'pending' then
    update public.transfer_offers
       set status = case when status = 'ownership_verified' then 'transfer_pending' else status end,
           -- Always 24 hours from payment. The old 72 hour setting never wins.
           transfer_deadline = now() + interval '24 hours',
           updated_at = now()
     where deal_id = new.id
    returning * into v_t;

    if v_t.method in ('telegram_channel', 'telegram_group') then
      insert into public.notifications (user_id, title, body)
      values (new.seller_id, 'Transfer within 24 hours',
              'The money is in escrow. Transfer "' || v_t.asset_ref ||
              '" to the locked buyer account within 24 hours. Do not remove @MelaSeek_verify_bot.');
      insert into public.notifications (user_id, title, body)
      values (new.buyer_id, 'Keep @MelaSeek_verify_bot in the channel',
              'The seller must transfer within 24 hours. If the deadline is missed, the deal freezes for support review.');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists transfer_start_window on public.deals;
create trigger transfer_start_window
  after update on public.deals
  for each row execute function public.transfer_start_window();

-- 4. One seller message after the buyer paid and joined ----------------------
-- The watcher claims up to 8 rows, sends one Telegram message each, then marks
-- them. The claim is skipped when it was already sent.
create or replace function public.transfer_paid_notice_take(p_limit int default 8)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_out json;
begin
  select coalesce(json_agg(row_to_json(x)), '[]'::json) into v_out
    from (
      select t.deal_id, t.asset_ref, t.asset_chat_title, t.asset_chat_id,
             t.seller_telegram_id, t.buyer_telegram_id, t.buyer_tg_username
        from public.transfer_offers t
        join public.deals d on d.id = t.deal_id
       where t.method in ('telegram_channel', 'telegram_group')
         and d.status::text in ('paid', 'delivered')
         and t.status in ('transfer_pending', 'review_window')
         and t.buyer_telegram_id is not null
         and t.paid_notice_at is null
       order by t.updated_at
       limit greatest(1, least(coalesce(p_limit, 8), 20))
    ) x;
  return v_out;
end;
$$;

revoke all on function public.transfer_paid_notice_take(int) from public, anon, authenticated;
grant execute on function public.transfer_paid_notice_take(int) to service_role;

create or replace function public.transfer_paid_notice_done(p_deal uuid)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.transfer_offers
     set paid_notice_at = now(), updated_at = now()
   where deal_id = p_deal and paid_notice_at is null;
  return json_build_object('success', true);
end;
$$;

revoke all on function public.transfer_paid_notice_done(uuid) from public, anon, authenticated;
grant execute on function public.transfer_paid_notice_done(uuid) to service_role;
