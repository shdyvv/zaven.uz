-- Private state for bot admin management and confirmed mass messages.
begin;

create table if not exists public.telegram_bot_admins (
  telegram_user_id bigint primary key,
  added_by_telegram_user_id bigint not null,
  created_at timestamptz not null default now()
);

create table if not exists public.telegram_bot_admin_sessions (
  telegram_user_id bigint primary key,
  action text not null check (action in ('broadcast_message')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.telegram_bot_broadcasts (
  id uuid primary key default gen_random_uuid(),
  created_by_telegram_user_id bigint not null,
  message text not null check (length(message) between 1 and 3500),
  status text not null default 'draft'
    check (status in ('draft', 'sending', 'completed', 'cancelled')),
  max_telegram_user_id bigint,
  last_telegram_user_id bigint,
  sent_count integer not null default 0 check (sent_count >= 0),
  failed_count integer not null default 0 check (failed_count >= 0),
  total_count integer not null default 0 check (total_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_telegram_bot_broadcasts_creator_created
  on public.telegram_bot_broadcasts (created_by_telegram_user_id, created_at desc);

alter table public.telegram_bot_admins enable row level security;
alter table public.telegram_bot_admin_sessions enable row level security;
alter table public.telegram_bot_broadcasts enable row level security;

revoke all on table public.telegram_bot_admins from public, anon, authenticated;
revoke all on table public.telegram_bot_admin_sessions from public, anon, authenticated;
revoke all on table public.telegram_bot_broadcasts from public, anon, authenticated;

grant select, insert, update, delete on table public.telegram_bot_admins to service_role;
grant select, insert, update, delete on table public.telegram_bot_admin_sessions to service_role;
grant select, insert, update, delete on table public.telegram_bot_broadcasts to service_role;

comment on table public.telegram_bot_broadcasts is
  'Admin-confirmed Telegram broadcast jobs; private to the trusted webhook service role.';

commit;

notify pgrst, 'reload schema';
