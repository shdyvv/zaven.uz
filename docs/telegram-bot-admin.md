# Telegram bot admin boshqaruvi

## Birinchi (asosiy) adminni sozlash

1. Telegramda botga `/myid` yuboring va chiqargan raqamli IDni oling.
2. GitHub repository → **Settings → Secrets and variables → Actions → New repository secret** bo‘limida `TELEGRAM_BOT_ADMIN_IDS` secretini yarating. Qiymat sifatida IDni kiriting. Bir nechta asosiy admin bo‘lsa, IDlarni vergul bilan ajrating.
3. Quyidagi secrets ham mavjud bo‘lishi kerak: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`, `TELEGRAM_CUSTOMER_BOT_TOKEN` (yoki `TELEGRAM_BOT_TOKEN`), `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_MINI_APP_URL`, `VITE_OWNER_EMAIL`. Workflow migrationlar va Telegram webhook Edge Function’ni `main` branchga push bo‘lganda deploy qiladi.

## Bot ichidagi boshqaruv

- `/admin` — admin menyusi.
- **Statistika** — bot foydalanuvchilari, yangi foydalanuvchilar, mijozlar, buyurtmalar va savdo summalari.
- **Buyurtmalar** — oxirgi buyurtmalar va mijoz ma’lumotlari.
- **Foydalanuvchilar** — botga kirgan so‘nggi foydalanuvchilar.
- **Adminlar** — `/admin_qosh TELEGRAM_ID` bilan admin qo‘shish va `/admin_ochir TELEGRAM_ID` bilan o‘chirish. Buni faqat asosiy admin bajara oladi.
- **Majburiy obuna kanallari** — kanalni yoqish/o‘chirish yoki o‘chirish. Qo‘shish yo‘riqnomasidagi `/kanal_qosh @kanal https://t.me/kanal` buyrug‘idan foydalaning.

Kanalga botni administrator qilib qo‘ying. Yopiq kanal uchun `-100...` kanal IDsi va `https://t.me/+...` taklif havolasini bering.
