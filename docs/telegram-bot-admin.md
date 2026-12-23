# Telegram bot admin boshqaruvi

## Birinchi (asosiy) adminni sozlash

1. Telegramda botga `/myid` yuboring va chiqargan raqamli IDni oling.
2. GitHub repository → **Settings → Secrets and variables → Actions → New repository secret** bo‘limida `TELEGRAM_BOT_ADMIN_IDS` secretini yarating. Qiymat sifatida IDni kiriting. Bir nechta asosiy admin bo‘lsa, IDlarni vergul bilan ajrating.
3. Quyidagi secrets ham mavjud bo‘lishi kerak: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`, `TELEGRAM_CUSTOMER_BOT_TOKEN` (yoki `TELEGRAM_BOT_TOKEN`), `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MINI_APP_URL`, `VITE_OWNER_EMAIL`. Workflow migrationlar va Telegram webhook Edge Function’ni `main` branchga push bo‘lganda deploy qiladi.

## Bot ichidagi boshqaruv

- `/admin` — admin menyusi.
- **Statistika** — bot foydalanuvchilari, bugun qo‘shilganlar, mijozlar, buyurtmalar holati va yetkazilgan savdo summasi. Hisoblar yangi `telegram_admin_metrics` migratsiyasi orqali, PostgREST sahifa limitisiz olinadi; kun Toshkent vaqti bilan hisoblanadi.
- **Buyurtmalar** — oxirgi buyurtmalar sahifalab ko‘rsatiladi; har birida mijoz, telefon, manzil, mahsulotlar, to‘lov va holat bor.
- **Foydalanuvchilar** — botga kirgan foydalanuvchilar sahifalab ko‘rsatiladi.
- **Adminlar** — `/admin_qosh TELEGRAM_ID` bilan admin qo‘shish va `/admin_ochir TELEGRAM_ID` bilan o‘chirish. Buni faqat asosiy admin bajara oladi.
- **Majburiy obuna kanallari** — kanalni yoqish/o‘chirish yoki o‘chirish. Qo‘shish yo‘riqnomasidagi `/kanal_qosh @kanal https://t.me/kanal` buyrug‘idan foydalaning.
- **Hammaga xabar** — matn yuboring; bot avval tasdiqlash yoki bekor qilish tugmalarini beradi. Xabar foydalanuvchilarga 100 tadan bo‘lib yuboriladi; davom ettirish va to‘xtatish tugmalari bor.

## Buyurtma xabarlari va kunlik hisobot

- Yangi buyurtma saqlangach, `submit-order-receipt` bot adminlariga buyurtma tafsilotlarini yuboradi. Muvaffaqiyat yoki xato buyurtma yozuviga saqlanadi; adminlar `TELEGRAM_BOT_ADMIN_IDS` va bot ichidagi adminlar jadvalidan olinadi.
- `telegram-daily-report` har kuni 21:00 Toshkent vaqti bilan GitHub Actions orqali ishga tushadi. Workflow sirlarida `VITE_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` va `TELEGRAM_WEBHOOK_SECRET` bo‘lishi, Supabase Function secrets’da esa `TELEGRAM_BOT_TOKEN` va `TELEGRAM_ADMIN_CHAT_ID` sozlanishi kerak.
- Admin statistikasi va hisobot uchun `20261211000001_telegram_admin_metrics.sql` migratsiyasini ham `main`ga deploy qilish zarur. RPC faqat `service_role` uchun ochiq.

Kanalga botni administrator qilib qo‘ying. Yopiq kanal uchun `-100...` kanal IDsi va `https://t.me/+...` taklif havolasini bering.
