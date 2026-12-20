-- Real push notifications (Firebase Cloud Messaging).
-- Device tokens live in push_tokens. Every send is logged in push_notification_log.

create table if not exists public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  token text not null unique,
  platform text not null default 'android',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;

drop policy if exists push_tokens_self_read on public.push_tokens;
create policy push_tokens_self_read on public.push_tokens
  for select using (auth.uid() = user_id or public.is_admin(auth.uid()));

drop policy if exists push_tokens_self_write on public.push_tokens;
create policy push_tokens_self_write on public.push_tokens
  for insert with check (auth.uid() = user_id);

drop policy if exists push_tokens_self_update on public.push_tokens;
create policy push_tokens_self_update on public.push_tokens
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists push_tokens_self_delete on public.push_tokens;
create policy push_tokens_self_delete on public.push_tokens
  for delete using (auth.uid() = user_id);

drop policy if exists push_tokens_admin_all on public.push_tokens;
create policy push_tokens_admin_all on public.push_tokens
  for all using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

create table if not exists public.push_notification_log (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  image_url text,
  data jsonb not null default '{}'::jsonb,
  target text not null,
  topic text,
  user_ids uuid[],
  token_count int not null default 0,
  success_count int not null default 0,
  failure_count int not null default 0,
  status text not null default 'sent',
  error text,
  sent_by uuid references public.profiles(id) on delete set null,
  sent_at timestamptz not null default now()
);

create index if not exists push_log_sent_at_idx on public.push_notification_log (sent_at desc);
create index if not exists push_log_sender_idx on public.push_notification_log (sent_by, sent_at desc);

alter table public.push_notification_log enable row level security;

drop policy if exists push_log_admin_read on public.push_notification_log;
create policy push_log_admin_read on public.push_notification_log
  for select using (public.is_admin(auth.uid()));

grant select on public.push_tokens to authenticated;
grant insert, update, delete on public.push_tokens to authenticated;
grant select on public.push_notification_log to authenticated;
