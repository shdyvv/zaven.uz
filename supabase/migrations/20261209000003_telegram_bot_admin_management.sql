-- Telegram bot administrators are managed only by the trusted webhook.
-- The first/root admins remain configured in TELEGRAM_BOT_ADMIN_IDS.
begin;

create table if not exists public.telegram_bot_admins (
  telegram_user_id bigint primary key,
  added_by_telegram_user_id bigint not null,
  created_at timestamptz not null default now()
);

alter table public.telegram_bot_admins enable row level security;
revoke all on table public.telegram_bot_admins from public, anon, authenticated;
grant select, insert, update, delete on table public.telegram_bot_admins to service_role;

comment on table public.telegram_bot_admins is
  'Telegram bot admins granted by a root admin; accessible only to the trusted webhook service role.';

commit;

notify pgrst, 'reload schema';
