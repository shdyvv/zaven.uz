-- Add private, per-admin text input state for channel setup and list searches.
begin;

alter table public.telegram_bot_admin_sessions
  add column if not exists payload text;

alter table public.telegram_bot_admin_sessions
  drop constraint if exists telegram_bot_admin_sessions_action_check;

alter table public.telegram_bot_admin_sessions
  add constraint telegram_bot_admin_sessions_action_check
  check (action in ('broadcast_message', 'search_orders', 'search_users', 'add_channel'));

commit;

notify pgrst, 'reload schema';
