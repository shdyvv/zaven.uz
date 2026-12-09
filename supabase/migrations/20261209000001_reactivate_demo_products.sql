-- Make the known built-in sample catalog visible again if it was archived or hidden.
-- Preserve each product's saved stock, prices, images, and other edited fields.
begin;

update public.products
set status = case when stock > 0 then 'active' else 'out_of_stock' end,
    updated_at = now()
where sku in (
  'ZVN-LED-101',
  'ZVN-PWR-204',
  'ZVN-HOM-309',
  'ZVN-GFT-402',
  'ZVN-HOM-512',
  'ZVN-PHN-608',
  'ZVN-AUT-701',
  'ZVN-GFT-805'
)
and status in ('hidden', 'archived', 'out_of_stock');

commit;

notify pgrst, 'reload schema';
