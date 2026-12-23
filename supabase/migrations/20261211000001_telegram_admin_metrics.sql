-- Exact Telegram admin statistics without PostgREST row limits.
begin;

create or replace function public.telegram_admin_metrics(
  p_day_start timestamptz,
  p_day_end timestamptz
)
returns table (
  users_total bigint,
  users_today bigint,
  customers_total bigint,
  products_total bigint,
  categories_total bigint,
  channels_total bigint,
  orders_total bigint,
  orders_today bigint,
  processing_orders bigint,
  delivered_total numeric,
  daily_order_total numeric,
  status_counts jsonb
)
language sql
security definer
set search_path = public
as $$
  select
    (select count(*) from public.telegram_bot_users),
    (select count(*) from public.telegram_bot_users u
      where u.created_at >= p_day_start and u.created_at < p_day_end),
    (select count(*) from public.customers),
    (select count(*) from public.products),
    (select count(*) from public.categories),
    (select count(*) from public.telegram_required_channels),
    (select count(*) from public.orders o where coalesce(o.is_deleted, false) = false),
    (select count(*) from public.orders o
      where coalesce(o.is_deleted, false) = false
        and o.created_at >= p_day_start and o.created_at < p_day_end),
    (select count(*) from public.orders o
      where coalesce(o.is_deleted, false) = false
        and o.status in ('new', 'confirmed', 'preparing', 'shipped')),
    (select coalesce(sum(o.total_amount), 0) from public.orders o
      where coalesce(o.is_deleted, false) = false and o.status = 'delivered'),
    (select coalesce(sum(o.total_amount), 0) from public.orders o
      where coalesce(o.is_deleted, false) = false and o.status <> 'cancelled'
        and o.created_at >= p_day_start and o.created_at < p_day_end),
    (select coalesce(jsonb_object_agg(s.status, s.amount), '{}'::jsonb)
      from (select o.status, count(*) as amount
        from public.orders o
        where coalesce(o.is_deleted, false) = false
          and o.created_at >= p_day_start and o.created_at < p_day_end
        group by o.status) s);
$$;

revoke all on function public.telegram_admin_metrics(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.telegram_admin_metrics(timestamptz, timestamptz) to service_role;

commit;
notify pgrst, 'reload schema';
