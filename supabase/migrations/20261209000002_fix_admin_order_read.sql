-- The RPC checks the store owner explicitly. SECURITY DEFINER lets the
-- function read orders even when the caller lacks direct table SELECT grants,
-- while the owner check keeps the result private to the allowlisted owner.
create or replace function public.admin_order_page(
  archived boolean, wanted_status text, wanted_payment text, term text, page_start integer
) returns setof public.orders
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_store_owner() then
    raise exception 'Owner authorization required' using errcode = '42501';
  end if;

  return query
    select o.*
    from public.orders as o
    where o.is_deleted = archived
      and (wanted_status = 'all' or o.status = wanted_status)
      and (wanted_payment = 'all' or o.payment_verification_status = wanted_payment)
      and (
        coalesce(term, '') = ''
        or strpos(lower(o.order_number), lower(term)) > 0
        or strpos(lower(o.customer_name), lower(term)) > 0
        or strpos(lower(o.customer_phone), lower(term)) > 0
        or strpos(lower(o.customer_email), lower(term)) > 0
        or strpos(lower(o.customer_telegram), lower(term)) > 0
      )
    order by o.created_at desc, o.id desc
    offset greatest(page_start, 0)
    limit 26;
end;
$$;

revoke all on function public.admin_order_page(boolean, text, text, text, integer)
  from public, anon;
grant execute on function public.admin_order_page(boolean, text, text, text, integer)
  to authenticated;
