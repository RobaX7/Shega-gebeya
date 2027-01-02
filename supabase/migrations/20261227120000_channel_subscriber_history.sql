-- Daily subscriber counts for the channel statistics card.
-- One row per channel per day. The edge function upserts today's count
-- whenever statistics are read; the card shows a trend once two or more
-- days exist for that channel.

create table if not exists public.transfer_channel_subscriber_history (
  chat_id bigint not null,
  day date not null,
  subscribers bigint not null,
  created_at timestamptz not null default now(),
  primary key (chat_id, day)
);

create index if not exists transfer_channel_subscriber_history_chat_day_idx
  on public.transfer_channel_subscriber_history (chat_id, day);

alter table public.transfer_channel_subscriber_history enable row level security;
revoke all on table public.transfer_channel_subscriber_history from public, anon, authenticated;