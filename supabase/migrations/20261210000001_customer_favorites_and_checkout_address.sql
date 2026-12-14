begin;

alter table public.customers
  add column if not exists favorite_product_ids jsonb not null default '[]'::jsonb;

comment on column public.customers.favorite_product_ids is
  'Customer wishlist, synchronized through the verified Telegram Mini App account function.';

commit;

notify pgrst, 'reload schema';
