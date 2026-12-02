-- Minimal safety actions for the public profile: block and report.
-- Additive and idempotent; nothing existing is dropped.

create table if not exists public.user_blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references auth.users(id) on delete cascade,
  reported uuid not null references auth.users(id) on delete cascade,
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_reports_reported on public.user_reports(reported);

alter table public.user_blocks enable row level security;
alter table public.user_reports enable row level security;

drop policy if exists user_blocks_own on public.user_blocks;
create policy user_blocks_own on public.user_blocks
  for all using (auth.uid() = blocker) with check (auth.uid() = blocker);

drop policy if exists user_reports_insert on public.user_reports;
create policy user_reports_insert on public.user_reports
  for insert with check (auth.uid() = reporter);
drop policy if exists user_reports_read_admin on public.user_reports;
create policy user_reports_read_admin on public.user_reports
  for select using (public.is_admin(auth.uid()));

create or replace function public.block_user(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;
  if v_uid = p_user then return jsonb_build_object('error', 'You cannot block yourself'); end if;
  insert into public.user_blocks(blocker, blocked)
  values (v_uid, p_user)
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;
  delete from public.user_blocks where blocker = v_uid and blocked = p_user;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.report_user(p_user uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then return jsonb_build_object('error', 'Sign in first'); end if;
  if v_uid = p_user then return jsonb_build_object('error', 'You cannot report yourself'); end if;
  insert into public.user_reports(reporter, reported, reason)
  values (v_uid, p_user, left(coalesce(p_reason, ''), 500));
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.report_user(uuid, text) to authenticated;

-- Chat sending is left to the existing function; blocking is a mute-style
-- safety action here, visible to moderation, and does not silently drop
-- messages people already paid to send.
