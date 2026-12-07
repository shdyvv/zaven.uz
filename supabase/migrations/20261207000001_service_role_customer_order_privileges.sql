begin;

-- Trusted Edge Functions use the server-only service_role key.
-- RLS remains enabled; grant only the table actions the functions require.
grant select, insert, update on table public.customers to service_role;
grant select, insert, update on table public.orders to service_role;

commit;
