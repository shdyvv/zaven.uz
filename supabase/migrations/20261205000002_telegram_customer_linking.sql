-- =============================================================================
-- ZAVEN STAGING MIGRATION: TELEGRAM CUSTOMER & ORDER LINKING COLUMNS
-- Keeps all existing RLS policies, email verification, and owner_allowlist
-- admin boundaries untouched. Telegram Mini App reads/writes run exclusively
-- through trusted server-side BFF Edge Functions after HMAC verification.
-- =============================================================================

begin;

alter table public.customers
  add column if not exists telegram_user_id bigint,
  add column if not exists telegram_verified boolean not null default false;

create unique index if not exists idx_customers_telegram_user_id_unique
  on public.customers (telegram_user_id)
  where telegram_user_id is not null;

alter table public.orders
  add column if not exists customer_id text references public.customers(id) on delete set null,
  add column if not exists telegram_user_id bigint;

create index if not exists idx_orders_telegram_user_id_created_at
  on public.orders (telegram_user_id, created_at desc)
  where telegram_user_id is not null;

create index if not exists idx_orders_customer_id_created_at
  on public.orders (customer_id, created_at desc)
  where customer_id is not null;

comment on column public.customers.telegram_user_id is
  'Verified Telegram user ID set only by trusted Edge Functions. Unique partial index prevents duplicate customer profiles.';

comment on column public.orders.telegram_user_id is
  'Verified Telegram user ID for orders submitted via a verified Telegram Mini App session.';

commit;

notify pgrst, 'reload schema';
