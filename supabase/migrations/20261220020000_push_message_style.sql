-- Chat push looks like a chat app: sender photo, sender name, the message.
--
-- 1. push_notify_event() takes an extra photo value (avatar address or key).
-- 2. A message still adds its old bell row ("New message from ..."), but that
--    row must not send a second, plainer push. A transaction flag does that.
-- 3. The direct push for a message carries the sender name as the title and
--    the sender photo, so the phone draws one clean card.

drop function if exists public.push_notify_event(uuid, boolean, text, text, text, text);

create or replace function public.push_notify_event(
  p_user_id uuid,
  p_broadcast boolean,
  p_title text,
  p_body text,
  p_url text,
  p_source text,
  p_image text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_key text;
  v_anon text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_event_url';
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'push_event_key';
  select decrypted_secret into v_anon from vault.decrypted_secrets where name = 'push_event_anon';
  if v_url is null or v_key is null or v_anon is null then
    return;
  end if;

  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', v_anon,
      'Authorization', 'Bearer ' || v_anon,
      'x-push-key', v_key
    ),
    body := jsonb_build_object(
      'user_id', p_user_id,
      'broadcast', p_broadcast,
      'title', p_title,
      'body', p_body,
      'image_url', p_image,
      'data', jsonb_build_object(
        'source', coalesce(p_source, 'app'),
        'url', coalesce(p_url, '/notifications'),
        'group', coalesce(p_source, 'app')
      )
    ),
    timeout_milliseconds := 5000
  );
exception when others then
  -- A failed push must never block the app write that caused it.
  null;
end;
$$;

revoke all on function public.push_notify_event(uuid, boolean, text, text, text, text, text) from public;

-- 1. Every in-app notification becomes a phone push, unless a newer trigger
--    is already sending a better card for the same event.
create or replace function public.push_on_notification() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(current_setting('sg.suppress_push', true), '') = '1' then
    return new;
  end if;
  perform public.push_notify_event(
    new.user_id, false,
    coalesce(nullif(trim(new.title), ''), 'MelaSeek'),
    coalesce(new.body, ''),
    '/notifications', 'notification', null
  );
  return new;
exception when others then
  -- Never block the write that caused the push.
  return new;
end;
$$;

-- 2. Direct messages: bell row for the app, one chat-style push for the phone.
create or replace function public.push_on_message() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv record;
  v_to uuid;
  v_name text;
  v_avatar text;
  v_body text;
begin
  select buyer_id, seller_id into v_conv from public.conversations where id = new.conversation_id;
  if not found then return new; end if;

  if new.sender_id = v_conv.buyer_id then
    v_to := v_conv.seller_id;
  else
    v_to := v_conv.buyer_id;
  end if;
  if v_to is null or v_to = new.sender_id then return new; end if;

  select coalesce(nullif(trim(full_name), ''), nullif(trim(username), '')), avatar_url
    into v_name, v_avatar
    from public.profiles where id = new.sender_id;

  v_body := left(coalesce(nullif(trim(new.content), ''), 'You have a new message'), 180);

  -- The bell row keeps its old wording. It must not push: the card below is
  -- the one the phone shows, so the user gets one notification, not two.
  perform set_config('sg.suppress_push', '1', true);
  insert into public.notifications (user_id, title, body)
  values (
    v_to,
    'New message' || coalesce(' from ' || v_name, ''),
    v_body
  );
  perform set_config('sg.suppress_push', '0', true);

  perform public.push_notify_event(
    v_to, false,
    coalesce(v_name, 'New message'),
    v_body,
    '/messages', 'message', v_avatar
  );
  return new;
exception when others then
  perform set_config('sg.suppress_push', '0', true);
  -- A chat message must always save, even when the push fails.
  return new;
end;
$$;

-- 3. New stock and new discounts: one broadcast, at most every 15 minutes.
create or replace function public.push_on_product() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_send boolean := false;
  v_source text;
  v_title text;
  v_body text;
begin
  if not coalesce(new.is_active, false) or not coalesce(new.is_listed, false) then
    return new;
  end if;
  if coalesce(new.is_banned, false) or new.approval_status = 'rejected' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_source := 'stock';
    v_title := 'New stock added!';
    v_body := left(coalesce(nullif(trim(new.name), ''), 'A new product'), 80) ||
      ' is now available on MelaSeek.';
  elsif new.compare_at_price is not null and new.price is not null
        and new.compare_at_price > new.price
        and (old.compare_at_price is distinct from new.compare_at_price
             or (old.price >= old.compare_at_price and new.price < new.compare_at_price)) then
    v_source := 'stock';
    v_title := 'Discount! ' || left(coalesce(nullif(trim(new.name), ''), 'A product'), 60);
    v_body := 'Now ' || new.price::text || ' ETB instead of ' || new.compare_at_price::text || ' ETB.';
  else
    return new;
  end if;

  -- Claim the slot: only the first product in the window sends.
  insert into public.push_broadcast_state as s (source, last_sent_at)
  values (v_source, now())
  on conflict (source) do update set last_sent_at = now()
  where s.last_sent_at < now() - interval '15 minutes'
  returning true into v_send;

  if coalesce(v_send, false) then
    perform public.push_notify_event(null, true, v_title, v_body, '/products', v_source, null);
  end if;
  return new;
exception when others then
  return new;
end;
$$;

revoke all on function public.push_on_notification() from public;
revoke all on function public.push_on_message() from public;
revoke all on function public.push_on_product() from public;
