-- Real phone push for every app event.
--
-- One edge function (send-push-event) sends the Firebase messages. Three
-- database triggers call it through pg_net:
--   * a new row in public.notifications  -> sales, offers, escrow, order updates
--   * a new row in public.messages       -> direct messages (also adds a bell row)
--   * a new product or a new discount    -> one broadcast to all users
--
-- Values are kept in Supabase Vault so no key is stored in this file:
--   push_event_url   https://<project-ref>.supabase.co/functions/v1/send-push-event
--   push_event_key   the same value as the PUSH_EVENT_SECRET function secret
--   push_event_anon  the project anon key (public)
--
--   select vault.create_secret('https://<ref>.supabase.co/functions/v1/send-push-event', 'push_event_url');
--   select vault.create_secret('<random>', 'push_event_key');
--   select vault.create_secret('<anon key>', 'push_event_anon');
--
-- Without those secrets the triggers stay silent and nothing else changes.

create extension if not exists pg_net;

-- One broadcast per source every 15 minutes, so a bulk import does not spam.
create table if not exists public.push_broadcast_state (
  source text primary key,
  last_sent_at timestamptz not null default now()
);
alter table public.push_broadcast_state enable row level security;

-- Sends one push to one user, or one broadcast to every device.
create or replace function public.push_notify_event(
  p_user_id uuid,
  p_broadcast boolean,
  p_title text,
  p_body text,
  p_url text,
  p_source text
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
      'data', jsonb_build_object(
        'source', coalesce(p_source, 'app'),
        'url', coalesce(p_url, '/notifications')
      )
    ),
    timeout_milliseconds := 5000
  );
exception when others then
  -- A failed push must never block the app write that caused it.
  null;
end;
$$;

revoke all on function public.push_notify_event(uuid, boolean, text, text, text, text) from public;

-- 1. Every in-app notification becomes a phone push.
create or replace function public.push_on_notification() returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.push_notify_event(
    new.user_id, false,
    coalesce(nullif(trim(new.title), ''), 'MelaSeek'),
    coalesce(new.body, ''),
    '/notifications', 'notification'
  );
  return new;
exception when others then
  -- Never block the write that caused the push.
  return new;
end;
$$;

drop trigger if exists push_on_notification on public.notifications;
create trigger push_on_notification
after insert on public.notifications
for each row execute function public.push_on_notification();

-- 2. Direct messages: notify the other side of the chat.
create or replace function public.push_on_message() returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conv record;
  v_to uuid;
  v_name text;
begin
  select buyer_id, seller_id into v_conv from public.conversations where id = new.conversation_id;
  if not found then return new; end if;

  if new.sender_id = v_conv.buyer_id then
    v_to := v_conv.seller_id;
  else
    v_to := v_conv.buyer_id;
  end if;
  if v_to is null or v_to = new.sender_id then return new; end if;

  select coalesce(nullif(trim(full_name), ''), nullif(trim(username), ''))
    into v_name from public.profiles where id = new.sender_id;

  insert into public.notifications (user_id, title, body)
  values (
    v_to,
    'New message' || coalesce(' from ' || v_name, ''),
    left(coalesce(nullif(trim(new.content), ''), 'You have a new message'), 180)
  );
  return new;
exception when others then
  -- A chat message must always save, even when the push fails.
  return new;
end;
$$;

drop trigger if exists push_on_message on public.messages;
create trigger push_on_message
after insert on public.messages
for each row execute function public.push_on_message();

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
  v_stamp timestamptz;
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
    perform public.push_notify_event(null, true, v_title, v_body, '/products', v_source);
  end if;
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists push_on_product_insert on public.products;
create trigger push_on_product_insert
after insert on public.products
for each row execute function public.push_on_product();

drop trigger if exists push_on_product_update on public.products;
create trigger push_on_product_update
after update of price, compare_at_price, is_active, is_listed on public.products
for each row execute function public.push_on_product();

revoke all on function public.push_on_notification() from public;
revoke all on function public.push_on_message() from public;
revoke all on function public.push_on_product() from public;
