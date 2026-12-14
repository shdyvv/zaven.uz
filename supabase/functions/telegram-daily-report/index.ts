import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const BOT_TOKEN = (Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
const ADMIN_CHAT_ID = (Deno.env.get('TELEGRAM_ADMIN_CHAT_ID') || '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
const REPORT_SECRET = (Deno.env.get('TELEGRAM_WEBHOOK_SECRET') || '').trim();

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

const safeEqual = (left: string, right: string) => {
  if (!left || left.length !== right.length) return false;
  let result = 0;
  for (let i = 0; i < left.length; i += 1) result |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return result === 0;
};

const telegram = async (text: string) => {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text, parse_mode: 'HTML', disable_web_page_preview: true }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new Error(result?.description || `Telegram API error ${response.status}`);
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const suppliedSecret = req.headers.get('x-report-secret') || '';
  if (!safeEqual(suppliedSecret, REPORT_SECRET)) return json({ error: 'Unauthorized' }, 401);
  if (!BOT_TOKEN || !ADMIN_CHAT_ID || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || REPORT_SECRET.length < 32) {
    return json({ error: 'Daily report configuration is incomplete' }, 500);
  }

  try {
    const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date());
    const start = new Date(`${day}T00:00:00+05:00`).toISOString();
    const end = new Date(new Date(start).getTime() + 24 * 60 * 60 * 1000).toISOString();

    const [ordersResult, usersResult, customersResult, lowStockResult] = await Promise.all([
      db.from('orders').select('order_number,status,total_amount').eq('is_deleted', false)
        .gte('created_at', start).lt('created_at', end),
      db.from('telegram_bot_users').select('telegram_user_id', { count: 'exact', head: true })
        .gte('created_at', start).lt('created_at', end),
      db.from('customers').select('id', { count: 'exact', head: true }),
      db.from('products').select('name,stock,low_stock_threshold').eq('status', 'active')
        .order('stock', { ascending: true }).limit(2000),
    ]);
    if (ordersResult.error) throw ordersResult.error;
    if (usersResult.error) throw usersResult.error;
    if (customersResult.error) throw customersResult.error;
    if (lowStockResult.error) throw lowStockResult.error;

    const orders = ordersResult.data || [];
    const newOrders = orders.filter((order) => order.status === 'new').length;
    const gross = orders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
    const statusLabel: Record<string, string> = {
      new: 'Yangi', confirmed: 'Tasdiqlangan', preparing: 'Tayyorlanmoqda',
      shipped: 'Yo‘lda', delivered: 'Yetkazilgan', cancelled: 'Bekor qilingan',
    };
    const lowStock = (lowStockResult.data || [])
      .filter((item) => Number(item.stock) <= Number(item.low_stock_threshold))
      .slice(0, 5);
    const report = [
      `📊 <b>ZAVEN — kunlik hisobot</b>`,
      `📅 ${day} · Toshkent vaqti`,
      '',
      `🛍 Buyurtmalar: <b>${orders.length}</b> · Yangi: <b>${newOrders}</b>`,
      `💰 Bugungi buyurtmalar summasi: <b>${gross.toLocaleString('uz-UZ')} so‘m</b>`,
      `👥 Botga bugun qo‘shilganlar: <b>${usersResult.count || 0}</b>`,
      `🧾 Jami mijoz profillari: <b>${customersResult.count || 0}</b>`,
      ...(orders.length ? ['', '<b>Buyurtmalar holati</b>', ...Object.entries(statusLabel)
        .map(([status, label]) => [label, orders.filter((order) => order.status === status).length] as const)
        .filter(([, count]) => count > 0)
        .map(([label, count]) => `• ${label}: ${count}`)] : []),
      '',
      lowStock.length
        ? `<b>⚠️ Zaxirasi kam mahsulotlar</b>\n${lowStock.map((item) => `• ${String(item.name).replace(/[&<>]/g, '')}: ${item.stock} dona`).join('\n')}`
        : '✅ Zaxirasi kam mahsulot yo‘q.',
    ].join('\n');

    await telegram(report);
    return json({ ok: true, date: day, orderCount: orders.length });
  } catch (error) {
    console.error('Daily Telegram report failed:', error);
    return json({ error: 'Daily report could not be generated' }, 500);
  }
});
