begin;

-- Table privileges are required in addition to RLS policies. Keep public
-- catalog reads governed by the existing active/visible row policies, while
-- authenticated writes remain restricted to verified store owners by RLS.
grant select on table public.categories to anon, authenticated;
grant insert, update, delete on table public.categories to authenticated;

grant select on table public.products to anon, authenticated;
grant insert, update, delete on table public.products to authenticated;

commit;

notify pgrst, 'reload schema';
