begin;

-- Table privileges are required in addition to RLS policies. Keep public
-- catalog reads governed by the existing active/visible row policies, while
-- authenticated writes remain restricted to verified store owners by RLS.
grant select on table public.categories to anon, authenticated;
grant insert, update, delete on table public.categories to authenticated;

grant select on table public.products to anon, authenticated;
grant insert, update, delete on table public.products to authenticated;

-- The production UI has these built-in categories as local fallback data.
-- Seed any missing built-ins so a product cannot reference a category ID that
-- exists only in the browser and fail the products_category_id_fkey check.
insert into public.categories
  (id, slug, name, description, icon_name, image, is_active, sort_order)
values
  ('cat-home', 'uy-rozgor-buyumlari', 'Uy-roʻzgʻor buyumlari', 'Oshxona, tartib saqlash va xonadon qulayligi uchun zamonaviy vositalar', 'Home', 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?auto=format&fit=crop&w=600&q=80', true, 1),
  ('cat-phone', 'telefon-aksessuarlari', 'Telefon aksessuarlari', 'Quvvatlagichlar, powerbanklar, tutqichlar va himoya vositalari', 'Smartphone', 'https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=600&q=80', true, 2),
  ('cat-gadgets', 'kundalik-texnika', 'Kundalik texnika', 'Har kuni asqotadigan ixcham elektronika va aqlli yoritgichlar', 'Zap', 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=600&q=80', true, 3),
  ('cat-gifts', 'sovgalar-va-foydali-jihozlar', 'Sovgʻalar va foydali jihozlar', 'Yaqinlaringiz va oʻzingiz uchun amaliy, chiroyli qadoqdagi buyumlar', 'Gift', 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=600&q=80', true, 4),
  ('cat-auto', 'avto-va-sayohat', 'Avto va sayohat buyumlari', 'Avtomobil saloni va safarlar uchun qulay organayzer hamda moslamalar', 'Compass', 'https://images.unsplash.com/photo-1449965408869-eaa3f722e40d?auto=format&fit=crop&w=600&q=80', true, 5)
on conflict do nothing;

commit;

notify pgrst, 'reload schema';
