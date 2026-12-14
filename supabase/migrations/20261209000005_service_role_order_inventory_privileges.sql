-- The order Edge Function inserts orders with service_role. The order trigger
-- validates/reserves products and writes stock logs/settings as its invoker.
-- Grant only the table operations required by that trusted server-side flow.
begin;

grant select on table public.products to service_role;
grant update (stock, sold_count, status, updated_at) on table public.products to service_role;
grant insert on table public.stock_logs to service_role;
grant select, update on table public.store_settings to service_role;

commit;

