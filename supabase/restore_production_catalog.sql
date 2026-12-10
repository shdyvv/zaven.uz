-- ===== supabase\migrations\20261207000002_admin_catalog_table_privileges.sql =====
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

-- ===== supabase\migrations\20261208000003_restore_demo_products.sql =====
-- Restore the eight sample products previously supplied by src/data/mockData.ts.
-- This is idempotent and skips samples already present by slug or SKU.
begin;

with seed as (
  select *
  from jsonb_to_recordset($demo_products$[
  {
    "id": "demo-prod-1",
    "slug": "sensorli-led-stol-chirogi-zaven-lux",
    "sku": "ZVN-LED-101",
    "name": "Sensorli akkumulyatorli LED stol chirogʻi (3 xil yorugʻlik rejimi)",
    "category_id": "cat-gadgets",
    "price": 165000,
    "sale_price": 129000,
    "cost_price": 78000,
    "stock": 24,
    "low_stock_threshold": 5,
    "status": "active",
    "short_description": "Koʻzni charchatmaydigan, USB Type-C orqali quvvatlanuvchi ixcham stol chirogʻi.",
    "description": "ZAVEN tomonidan keltirilgan ushbu zamonaviy LED stol chirogʻi oʻqish, ishlash va tungi yoritish uchun juda qulay. Ichki 2400 mA/soat akkumulyatori elektr oʻchganda ham 6–8 soatgacha barqaror ishlashni taʼminlaydi.",
    "features": [
      "3 xil rang harorati: iliq, tabiiy va sovuq oq yorugʻlik",
      "Sensorli tugma orqali yorugʻlik kuchini ravon sozlash (dimmer)",
      "Buklanuvchan korpus — joy kam egallaydi",
      "USB Type-C kabeli toʻplamda mavjud"
    ],
    "specifications": [
      {
        "label": "Quvvat manbai",
        "value": "Ichki akkumulyator (2400 mAh) / USB 5V"
      },
      {
        "label": "Material",
        "value": "Mustahkam ABS plastik va alyuminiy"
      },
      {
        "label": "Quvvati",
        "value": "7 Vt"
      },
      {
        "label": "Ishlab chiqarilgan mamlakat",
        "value": "Xitoy (ZAVEN sifat nazorati)"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80",
      "https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": true,
    "is_popular": true,
    "is_recommended": true,
    "sold_count": 84,
    "created_at": "2025-01-10T09:00:00Z",
    "updated_at": "2025-02-15T12:00:00Z"
  },
  {
    "id": "demo-prod-2",
    "slug": "magsafe-tez-quvvatlovchi-powerbank-10000",
    "sku": "ZVN-PWR-204",
    "name": "Magnitli simsiz Powerbank 10 000 mAh (22.5W tez quvvatlash)",
    "category_id": "cat-phone",
    "price": 245000,
    "sale_price": 199000,
    "cost_price": 125000,
    "stock": 18,
    "low_stock_threshold": 6,
    "status": "active",
    "short_description": "Telefon orqasiga magnit orqali yopishuvchi va simli PD 22.5W tez quvvatlovchi ixcham batareya.",
    "description": "Kundalik harakatda kabelsiz qulay quvvatlash uchun moʻljangan ixcham Powerbank. Raqamli LED displeyda qolgan foiz aniq koʻrinib turadi. Ham simsiz (15W), ham Type-C kabeli orqali (22.5W) tez quvvatlaydi.",
    "features": [
      "Aniq foizni koʻrsatuvchi raqamli LED ekran",
      "Yigʻiladigan metall tirgak (telefonni stolga qoʻyib video koʻrish uchun)",
      "Qizib ketish va qisqa tutashuvdan himoya tizimi",
      "Choʻntakbop yupqa oʻlcham"
    ],
    "specifications": [
      {
        "label": "Sigʻimi",
        "value": "10 000 mA/soat"
      },
      {
        "label": "Simli chiqish quvvati",
        "value": "22.5W (USB-C PD / QC 3.0)"
      },
      {
        "label": "Simsiz quvvatlash",
        "value": "15W Max"
      },
      {
        "label": "Ogʻirligi",
        "value": "195 gramm"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?auto=format&fit=crop&w=900&q=80",
      "https://images.unsplash.com/photo-1585338107529-13afc5f02586?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": true,
    "is_popular": true,
    "is_recommended": true,
    "sold_count": 112,
    "created_at": "2025-01-12T10:30:00Z",
    "updated_at": "2025-02-18T14:20:00Z"
  },
  {
    "id": "demo-prod-3",
    "slug": "oshxona-uchun-aylanuvchi-ziravorlar-organayzeri",
    "sku": "ZVN-HOM-309",
    "name": "Oshxona uchun 360° aylanuvchi koʻp funksiyali organayzer patnis",
    "category_id": "cat-home",
    "price": 89000,
    "sale_price": null,
    "cost_price": 45000,
    "stock": 35,
    "low_stock_threshold": 8,
    "status": "active",
    "short_description": "Ziravorlar, souslar va kosmetika vositalarini tartibli saqlash uchun 360 daraja aylanuvchi taglik.",
    "description": "Shkaf ichidagi eng orqa qismda turgan buyumlarni ham bir harakat bilan olish imkonini beradi. Sirpanmaydigan silikon qoplamasi idishlarning tushib ketishini oldini oladi.",
    "features": [
      "360 daraja ravon va shovqinsiz aylanish mexanizmi",
      "Sirpanishga qarshi maxsus ichki yuza",
      "Yuvish va tozalash juda oson",
      "Oshxona, vannaxona yoki muzlatkich ichida foydalanish mumkin"
    ],
    "specifications": [
      {
        "label": "Diametri",
        "value": "28 sm"
      },
      {
        "label": "Balandligi",
        "value": "6.5 sm"
      },
      {
        "label": "Material",
        "value": "Qalin oziq-ovqatga xavfsiz PET/ABS plastik"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1584622650111-993a426fbf0a?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": false,
    "is_popular": true,
    "is_recommended": true,
    "sold_count": 67,
    "created_at": "2025-01-15T11:00:00Z",
    "updated_at": "2025-02-10T09:15:00Z"
  },
  {
    "id": "demo-prod-4",
    "slug": "harorat-korsatkichli-vakuum-termos-500ml",
    "sku": "ZVN-GFT-402",
    "name": "Aqlli LED harorat ekranli zanglamas poʻlat termos (500 ml)",
    "category_id": "cat-gifts",
    "price": 115000,
    "sale_price": 85000,
    "cost_price": 48000,
    "stock": 4,
    "low_stock_threshold": 5,
    "status": "active",
    "short_description": "Qopqogʻiga tegilganda ichimlik haroratini koʻrsatuvchi zamonaviy vakuumli termos.",
    "description": "Issiq choy yoki qahvani 12 soatgacha issiq, salqin ichimliklarni esa uzoq vaqt muzdek saqlaydi. Ichki qismi SUS 304 markali oziq-ovqat poʻlatidan ishlangan va choy barglari uchun maxsus toʻrli filtrga ega.",
    "features": [
      "Sensorli LED qopqoq — ichimlik haroratini darhol koʻrsatadi",
      "SUS 304 zanglamas tibbiy poʻlat kolba",
      "Choy damlash uchun olinadigan metall filtr-setka",
      "Sovgʻa qilishga tayyor chiroyli quti"
    ],
    "specifications": [
      {
        "label": "Hajmi",
        "value": "500 ml"
      },
      {
        "label": "Material",
        "value": "SUS 304 zanglamas poʻlat"
      },
      {
        "label": "Haroratni saqlash",
        "value": "12 soatgacha"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": false,
    "is_popular": true,
    "is_recommended": false,
    "sold_count": 143,
    "created_at": "2025-01-08T08:00:00Z",
    "updated_at": "2025-02-19T16:40:00Z"
  },
  {
    "id": "demo-prod-5",
    "slug": "elektr-mini-blender-va-maydalagich-usb",
    "sku": "ZVN-HOM-512",
    "name": "Simsiz akkumulyatorli oshxona mini-maydalagichi (250 ml)",
    "category_id": "cat-home",
    "price": 135000,
    "sale_price": 109000,
    "cost_price": 62000,
    "stock": 19,
    "low_stock_threshold": 5,
    "status": "active",
    "short_description": "Sarimsoq, piyoz, koʻkat, yongʻoq va bolalar ovqatini 10 soniyada maydalovchi yordamchi.",
    "description": "Katta kombaynni ishlatish shart boʻlmagan kundalik oz miqdordagi mahsulotlarni tez va oson maydalaydi. Bir tugmani bosish orqali ishlaydi, barcha qismlari oson ajraladi va yuviladi.",
    "features": [
      "3 ta oʻtkir zanglamas poʻlat tigʻ",
      "Simsiz qulay ishlash (USB orqali quvvatlanadi)",
      "Suv oʻtkazmaydigan motor bloki",
      "Hid oʻziga tortmaydigan qalin idish"
    ],
    "specifications": [
      {
        "label": "Idish hajmi",
        "value": "250 ml"
      },
      {
        "label": "Quvvati",
        "value": "30 Vt"
      },
      {
        "label": "Tigʻlar soni",
        "value": "3 ta (zanglamas poʻlat)"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1570222094114-d054a817e56b?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": true,
    "is_popular": false,
    "is_recommended": true,
    "sold_count": 51,
    "created_at": "2025-01-25T13:00:00Z",
    "updated_at": "2025-02-17T10:00:00Z"
  },
  {
    "id": "demo-prod-6",
    "slug": "gan-65w-tez-quvvatlash-adapteri-3-portli",
    "sku": "ZVN-PHN-608",
    "name": "GaN 65W ultra-tez quvvatlash adapteri (2x Type-C + 1x USB-A)",
    "category_id": "cat-phone",
    "price": 210000,
    "sale_price": null,
    "cost_price": 118000,
    "stock": 14,
    "low_stock_threshold": 4,
    "status": "active",
    "short_description": "Noutbuk, planshet va smartfonni bir vaqtning oʻzida tez quvvatlovchi GaN texnologiyali blok.",
    "description": "Yangi avlod Galliy Nitrid (GaN) mikrochiplari tufayli oddiy quvvatlagichlardan 40% kichikroq va kamroq qiziydi. Bir vaqtning oʻzida 3 ta qurilmani xavfsiz quvvatlay oladi.",
    "features": [
      "65W gacha yuqori quvvat — MacBook va ultrabuklarni ham quvvatlaydi",
      "3 ta port: 2 ta USB Type-C va 1 ta USB-A",
      "Aqlli quvvat taqsimlash tizimi",
      "Yevropa standartidagi mustahkam vilka"
    ],
    "specifications": [
      {
        "label": "Maksimal quvvat",
        "value": "65 Vt"
      },
      {
        "label": "Portlar",
        "value": "USB-C1 (65W), USB-C2 (33W), USB-A (30W)"
      },
      {
        "label": "Texnologiya",
        "value": "GaN Pro III"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1583863788434-e58a36330cf0?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": true,
    "is_popular": false,
    "is_recommended": true,
    "sold_count": 39,
    "created_at": "2025-02-01T09:30:00Z",
    "updated_at": "2025-02-18T11:20:00Z"
  },
  {
    "id": "demo-prod-7",
    "slug": "avtomobil-uchun-simsiz-changyutgich-pro",
    "sku": "ZVN-AUT-701",
    "name": "Avtomobil va uy uchun ixcham simsiz qoʻl changyutgichi",
    "category_id": "cat-auto",
    "price": 230000,
    "sale_price": 185000,
    "cost_price": 110000,
    "stock": 3,
    "low_stock_threshold": 5,
    "status": "active",
    "short_description": "Avtomobil oʻrindiqlari, klaviatura va tor joylarni tozalash uchun kuchli mini-changyutgich.",
    "description": "Ikki tomonlama ishlaydi: changni tortib olish va havoni puflash funksiyasiga ega. Yuviladigan HEPA filtri mayda chang zarralarini ham ushlab qoladi.",
    "features": [
      "3 xil maxsus uchlik (choʻtkali, uzun tor va puflash uchligi)",
      "Yuvib qayta ishlatiladigan HEPA filtr",
      "4000 mA/soat sigʻimli batareya",
      "Bardoshli saqlash xaltachasi bilan"
    ],
    "specifications": [
      {
        "label": "Tortish kuchi",
        "value": "9000 Pa"
      },
      {
        "label": "Ishlash vaqti",
        "value": "25–30 daqiqa"
      },
      {
        "label": "Ogʻirligi",
        "value": "360 gramm"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1558317374-067fb5f30001?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": false,
    "is_popular": true,
    "is_recommended": false,
    "sold_count": 73,
    "created_at": "2025-01-19T15:00:00Z",
    "updated_at": "2025-02-19T09:00:00Z"
  },
  {
    "id": "demo-prod-8",
    "slug": "ultrasonik-havo-namlagich-va-aroma-diffuzor",
    "sku": "ZVN-GFT-805",
    "name": "Tungi chiroqli ultratovushli havo namlagich va aroma-diffuzor (400 ml)",
    "category_id": "cat-gifts",
    "price": 149000,
    "sale_price": null,
    "cost_price": 79000,
    "stock": 0,
    "low_stock_threshold": 4,
    "status": "out_of_stock",
    "short_description": "Xona havosini meʼyoriy namlikda saqlovchi, sokin ishlovchi zamonaviy namlagich.",
    "description": "Quruq iqlim va isitish mavsumida xona hamda ofis havosini namlantirish uchun aʼlo tanlov. Suv tugaganda avtomatik oʻchish tizimi mavjud.",
    "features": [
      "Shovqinsiz ultratovush texnologiyasi (25 dB dan past)",
      "Suv qolmaganda avtomatik xavfsiz oʻchish",
      "Mayin tungi yoritish chirogʻi",
      "Xushboʻy efir moylari bilan ishlash imkoni"
    ],
    "specifications": [
      {
        "label": "Suv idishi hajmi",
        "value": "400 ml"
      },
      {
        "label": "Tavsiya etilgan xona maydoni",
        "value": "15–25 m²"
      },
      {
        "label": "Ulanish",
        "value": "USB Type-C"
      }
    ],
    "translations": {},
    "images": [
      "https://images.unsplash.com/photo-1608571423902-eed4a5ad8108?auto=format&fit=crop&w=900&q=80"
    ],
    "is_new": false,
    "is_popular": false,
    "is_recommended": true,
    "sold_count": 62,
    "created_at": "2025-01-05T10:00:00Z",
    "updated_at": "2025-02-14T18:00:00Z"
  }
]$demo_products$::jsonb) as p(id text, slug text, sku text, name text, category_id text, price bigint, sale_price bigint, cost_price bigint, stock integer, low_stock_threshold integer, status text, short_description text, description text, features jsonb, specifications jsonb, translations jsonb, images jsonb, is_new boolean, is_popular boolean, is_recommended boolean, sold_count integer, created_at timestamptz, updated_at timestamptz)
)
insert into public.products (id, slug, sku, name, category_id, price, sale_price, cost_price, stock, low_stock_threshold, status, short_description, description, features, specifications, translations, images, is_new, is_popular, is_recommended, sold_count, created_at, updated_at)
select id, slug, sku, name, category_id, price, sale_price, cost_price, stock, low_stock_threshold, status, short_description, description, features, specifications, translations, images, is_new, is_popular, is_recommended, sold_count, created_at, updated_at
from seed s
where not exists (
  select 1 from public.products existing
  where lower(existing.slug) = lower(s.slug)
     or lower(existing.sku) = lower(s.sku)
)
on conflict do nothing;

commit;
notify pgrst, 'reload schema';

-- ===== supabase\migrations\20261209000001_reactivate_demo_products.sql =====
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
