-- Home page hero images, managed in Admin → Hero images.
-- Run this once in Supabase → SQL Editor (or `supabase db push`).

create table if not exists hero_slides (
  id uuid primary key default gen_random_uuid(),
  placement text not null default 'mobile' check (placement in ('mobile','desktop')),
  image text not null,
  link text not null default '/',
  label text not null default '',
  position int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_hero_slides_placement on hero_slides(placement, position);

alter table hero_slides enable row level security;

drop policy if exists hero_slides_read on hero_slides;
create policy hero_slides_read on hero_slides for select
  using (is_active = true or is_admin(auth.uid()));

drop policy if exists hero_slides_admin on hero_slides;
create policy hero_slides_admin on hero_slides for all
  using (is_admin(auth.uid())) with check (is_admin(auth.uid()));

drop trigger if exists trg_hero_slides_updated on hero_slides;
create trigger trg_hero_slides_updated before update on hero_slides
  for each row execute function set_updated_at();
