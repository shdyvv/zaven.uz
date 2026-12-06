-- Deduplicate Telegram webhook retries without blocking intentional new /start actions.
begin;

create table if not exists public.telegram_webhook_updates (
  update_id bigint primary key,
  telegram_user_id bigint,
  update_kind text not null default 'message',
  processed_at timestamptz not null default now()
);

create index if not exists idx_telegram_webhook_updates_processed_at
  on public.telegram_webhook_updates (processed_at desc);

alter table public.telegram_webhook_updates enable row level security;
revoke all on table public.telegram_webhook_updates from public, anon, authenticated;
grant all on table public.telegram_webhook_updates to service_role;

comment on table public.telegram_webhook_updates is
  'Server-only deduplication log for Telegram webhook retries by update_id.';

commit;

notify pgrst, 'reload schema';
