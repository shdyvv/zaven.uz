-- Private data used only by the trusted Telegram bot webhook.
begin;

create table if not exists public.telegram_bot_users (
  telegram_user_id bigint primary key,
  first_name text not null default '',
  last_name text,
  username text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_telegram_bot_users_last_seen
  on public.telegram_bot_users (last_seen_at desc);

create table if not exists public.telegram_required_channels (
  id uuid primary key default gen_random_uuid(),
  channel_id text not null unique,
  title text not null,
  join_url text not null check (join_url ~ '^https://t\.me/'),
  is_enabled boolean not null default true,
  added_by_telegram_user_id bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.telegram_bot_users enable row level security;
alter table public.telegram_required_channels enable row level security;

revoke all on table public.telegram_bot_users from anon, authenticated;
revoke all on table public.telegram_required_channels from anon, authenticated;
grant select, insert, update, delete on table public.telegram_bot_users to service_role;
grant select, insert, update, delete on table public.telegram_required_channels to service_role;

commit;

notify pgrst, 'reload schema';
