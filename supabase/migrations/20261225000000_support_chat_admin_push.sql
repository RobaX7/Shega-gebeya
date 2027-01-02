-- 1) A product no longer pushes itself to every user. New stock is offered to
--    the admin as a suggested notification in Admin > Push notifications, and
--    only that approved message is sent.
-- 2) Admins get a push for every new order and every payment change.
-- 3) MelaSeek Support (username "shega") is in every user's chat list from the
--    start, so "Message seller" always has a real person to talk to.

-- ---------------------------------------------------------------- 1. products

create or replace function public.push_on_product()
returns trigger
language plpgsql
security definer
set search_path to 'public'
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

  -- A new product is never broadcast automatically (see the suggested push in
  -- the admin panel). Only a real discount change still notifies.
  if tg_op = 'INSERT' then
    return new;
  end if;

  if new.compare_at_price is not null and new.price is not null
     and new.compare_at_price > new.price
     and (old.compare_at_price is distinct from new.compare_at_price
          or (old.price >= old.compare_at_price and new.price < new.compare_at_price)) then
    v_source := 'stock';
    v_title := 'Discount! ' || left(coalesce(nullif(trim(new.name), ''), 'A product'), 60);
    v_body := 'Now ' || new.price::text || ' ETB instead of ' || new.compare_at_price::text || ' ETB.';
  else
    return new;
  end if;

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

-- ------------------------------------------------------------ 2. admin pushes

create or replace function public.notify_admins(p_title text, p_body text, p_url text, p_source text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  r record;
begin
  for r in
    select id from public.profiles
     where role::text = 'admin' and coalesce(is_disabled, false) = false
  loop
    insert into public.notifications (user_id, title, body)
    values (r.id, left(p_title, 120), left(p_body, 500));
    perform public.push_notify_event(r.id, false, left(p_title, 120), left(p_body, 500), p_url, p_source, null);
  end loop;
exception when others then
  null;
end;
$$;

create or replace function public.notify_admin_order()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_code text := upper(substr(new.id::text, 1, 8));
  v_name text;
  v_total text;
begin
  select coalesce(nullif(trim(full_name), ''), 'A customer') into v_name
    from public.profiles where id = new.user_id;
  v_total := coalesce(new.total::text, '0') || ' ETB';

  if tg_op = 'INSERT' then
    perform public.notify_admins('New order', v_name || ' placed order #' || v_code || ' · ' || v_total, '/admin/orders', 'order');
    return new;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'payment_pending' then
      perform public.notify_admins('Payment to check', v_name || ' submitted payment for #' || v_code || ' · ' || v_total, '/admin/payment-checks', 'payment');
    elsif new.status = 'paid' then
      perform public.notify_admins('Payment received', '#' || v_code || ' is paid · ' || v_total, '/admin/orders', 'payment');
    elsif new.status = 'refunded' or new.status = 'cancelled' then
      perform public.notify_admins('Order ' || new.status, '#' || v_code || ' · ' || v_total, '/admin/orders', 'order');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_admin_new_order on public.orders;
create trigger trg_admin_new_order
after insert on public.orders
for each row execute function public.notify_admin_order();

drop trigger if exists trg_admin_order_status on public.orders;
create trigger trg_admin_order_status
after update of status on public.orders
for each row execute function public.notify_admin_order();

-- --------------------------------------------------------- 3. support chat

create or replace function public.ensure_support_conversation(p_user uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_support uuid := '9d4132af-cd65-47e6-882b-3dde2d9e6c96';
begin
  if p_user is null or p_user = v_support then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return;
  end if;
  if exists (select 1 from public.conversations where buyer_id = p_user and seller_id = v_support) then
    return;
  end if;

  insert into public.conversations
    (buyer_id, seller_id, buyer_unread, seller_unread, status, last_message_at, created_at)
  values
    (p_user, v_support, 0, 0, 'active', null, now());
end;
$$;

create or replace function public.support_conversation_on_signup()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  perform public.ensure_support_conversation(new.id);
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_support_conversation on public.profiles;
create trigger trg_support_conversation
after insert on public.profiles
for each row execute function public.support_conversation_on_signup();

-- Backfill every account that has no support chat yet.
do $$
declare
  r record;
begin
  for r in
    select p.id from public.profiles p
     where p.id <> '9d4132af-cd65-47e6-882b-3dde2d9e6c96'
       and not exists (
         select 1 from public.conversations c
          where c.buyer_id = p.id and c.seller_id = '9d4132af-cd65-47e6-882b-3dde2d9e6c96'
       )
  loop
    perform public.ensure_support_conversation(r.id);
  end loop;
end;
$$;
