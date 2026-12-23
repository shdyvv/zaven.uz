import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  formatUzbekPhoneFromE164,
  normalizeHttpsOrigin,
  normalizeUzbekPhoneE164,
  timingSafeEqualString,
} from '../_shared/telegramAuth.ts';

const BOT_TOKEN =
  (Deno.env.get('TELEGRAM_CUSTOMER_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
const WEBHOOK_SECRET = (Deno.env.get('TELEGRAM_WEBHOOK_SECRET') || '').trim();
const MINI_APP_URL = (Deno.env.get('TELEGRAM_MINI_APP_URL') || '').trim();
const WELCOME_STICKER_ID = (Deno.env.get('TELEGRAM_WELCOME_STICKER_ID') || '').trim();
const SUCCESS_STICKER_ID = (Deno.env.get('TELEGRAM_SUCCESS_STICKER_ID') || '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
const BOT_ADMIN_IDS = new Set(
  (Deno.env.get('TELEGRAM_BOT_ADMIN_IDS') || '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => /^\d+$/.test(value))
);

const CONTACT_BUTTON_TEXT = 'Raqamimni ulashish';
const OPEN_STORE_BUTTON_TEXT = 'Ilovani ochish';
const OPEN_STORE_INLINE_BUTTON_TEXT = '📱 Ilovani ochish';

const escapeHtml = (value: unknown): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const describeError = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const value = error as Record<string, unknown>;
    return [value.message, value.code, value.details, value.hint]
      .filter((part) => typeof part === 'string' && part.length > 0)
      .join(' · ') || JSON.stringify(error);
  }
  return String(error || 'Noma’lum xatolik');
};

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const buildClickableTelegramMention = (userId: number, displayName: string): string =>
  `<a href="tg://user?id=${userId}">${escapeHtml(displayName)}</a>`;

const telegramApi = async (method: string, payload: Record<string, unknown>) => {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) {
    throw new Error(data?.description || `Telegram API ${method} failed (${response.status})`);
  }
  return data;
};

const safeTelegramApi = async (
  method: string,
  payload: Record<string, unknown>
): Promise<boolean> => {
  try {
    await telegramApi(method, payload);
    return true;
  } catch (error) {
    console.error(`Telegram API ${method} warning:`, describeError(error));
    return false;
  }
};

type AdminChannel = { id: string; channel_id: string; title: string; join_url: string; is_enabled: boolean };

const isRootBotAdmin = (userId: number): boolean => BOT_ADMIN_IDS.has(String(userId));

const isBotAdmin = async (
  userId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<boolean> => {
  if (isRootBotAdmin(userId)) return true;
  try {
    const { data, error } = await supabaseAdmin
      .from('telegram_bot_admins')
      .select('telegram_user_id')
      .eq('telegram_user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return Boolean(data);
  } catch (error) {
    console.error('Telegram admin lookup warning:', describeError(error));
    return false;
  }
};

const sendAdminMenu = async (chatId: number, messageId?: number, isRootAdmin = false): Promise<void> => {
  const keyboard = [
    [{ text: '📊 Statistika', callback_data: 'adm:stats' }, { text: '🛍 Buyurtmalar', callback_data: 'adm:orders' }],
    [{ text: '👥 Foydalanuvchilar', callback_data: 'adm:users' }],
    [{ text: '📢 Majburiy obuna kanallari', callback_data: 'adm:channels' }],
    [{ text: '📣 Hammaga xabar', callback_data: 'adm:broadcast' }],
  ];
  if (isRootAdmin) keyboard.push([{ text: '🛡 Adminlar', callback_data: 'adm:admins' }]);
  const payload = {
    chat_id: chatId,
    text: '🛠 <b>ZAVEN · Boshqaruv</b>\n━━━━━━━━━━━━━━\nKerakli bo‘limni tanlang.',
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: keyboard,
    },
  };
  if (messageId) {
    const edited = await safeTelegramApi('editMessageText', { ...payload, message_id: messageId });
    if (edited) return;
  }
  await safeTelegramApi('sendMessage', payload);
};

const answerCallback = async (callbackId: string, text?: string, showAlert = false): Promise<void> => {
  await safeTelegramApi('answerCallbackQuery', {
    callback_query_id: callbackId,
    ...(text ? { text, show_alert: showAlert } : {}),
  });
};

const getChannelMembership = async (chatId: number, channelId: string): Promise<boolean> => {
  try {
    const result = await telegramApi('getChatMember', { chat_id: channelId, user_id: chatId });
    const member = result.result;
    return ['creator', 'administrator', 'member'].includes(member?.status) ||
      (member?.status === 'restricted' && member?.is_member === true);
  } catch {
    return false;
  }
};

const loadEnabledChannels = async (supabaseAdmin: ReturnType<typeof createClient>): Promise<AdminChannel[]> => {
  const { data, error } = await supabaseAdmin
    .from('telegram_required_channels')
    .select('id,channel_id,title,join_url,is_enabled')
    .eq('is_enabled', true)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []) as AdminChannel[];
};

const sendSubscriptionPrompt = async (
  chatId: number,
  channels: AdminChannel[],
  missing: AdminChannel[]
): Promise<void> => {
  const buttons = missing.map((channel) => [{ text: `📢 ${channel.title}`, url: channel.join_url }]);
  buttons.push([{ text: '✅ Obunani tekshirish', callback_data: 'sub:check' }]);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: `🛍 <b>ZAVEN · Xush kelibsiz</b>\n━━━━━━━━━━━━━━\n📢 Do‘kondan foydalanish uchun kanal${channels.length === 1 ? 'ga' : 'larga'} obuna bo‘ling.\n\n1. Quyidagi kanalni oching.\n2. Obuna bo‘ling.\n3. <b>Obunani tekshirish</b> tugmasini bosing.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: buttons },
  });
};

const sendStartFlow = async (
  chatId: number,
  fromId: number,
  profileName: string,
  clickableProfileName: string,
  supabaseAdmin: ReturnType<typeof createClient>,
  subscriptionConfirmed = false
): Promise<void> => {
  const channels = await loadEnabledChannels(supabaseAdmin);
  const checks = await Promise.all(channels.map(async (channel) => ({
    channel,
    member: await getChannelMembership(fromId, channel.channel_id),
  })));
  const missing = checks.filter((item) => !item.member).map((item) => item.channel);
  if (missing.length) {
    await sendSubscriptionPrompt(chatId, channels, missing);
    return;
  }

  const { data: savedIdentity, error } = await supabaseAdmin
    .from('telegram_bot_identities')
    .select('phone_shared_at')
    .eq('telegram_user_id', fromId)
    .maybeSingle();
  if (error) {
    console.error('Telegram identity lookup error:', error.code || error.message);
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Telefon raqamingiz holatini tekshirishda xatolik bo‘ldi. Birozdan so‘ng /start ni qayta bosing.',
    });
    return;
  }

  if (savedIdentity?.phone_shared_at) {
    await sendStoreWelcomeMessage(
      chatId,
      `🎉 <b>Xush kelibsiz, ${clickableProfileName || escapeHtml(profileName)}!</b>\n\n🛍️ ZAVEN do‘koniga kirib, xaridni boshlashingiz mumkin.`
    );
    return;
  }

  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text: `✨ Assalomu alaykum, ${clickableProfileName || escapeHtml(profileName)}!\n\n📱 Xaridni boshlash uchun quyidagi tugma orqali telefon raqamingizni ulashing.`,
    reply_markup: {
      keyboard: [[{ text: `📱 ${CONTACT_BUTTON_TEXT}`, request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
  if (subscriptionConfirmed) {
    await sendStoreWelcomeMessage(chatId, '✅ Obuna tasdiqlandi. ZAVEN ilovasini ochishingiz mumkin.');
  }
  await sendOptionalSticker(chatId, WELCOME_STICKER_ID);
};

const showAdminStats = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<void> => {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const dayStart = new Date(`${day}T00:00:00+05:00`).toISOString();
  const dayEnd = new Date(new Date(dayStart).getTime() + 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabaseAdmin.rpc('telegram_admin_metrics', {
    p_day_start: dayStart,
    p_day_end: dayEnd,
  });
  const stats = Array.isArray(data) ? data[0] : data;
  if (error || !stats) {
    console.error('Telegram admin metrics failed:', describeError(error || 'No metrics returned'));
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: '⚠️ Statistika hozir ochilmadi.\n\nBirozdan so‘ng qayta urinib ko‘ring.',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
    });
    return;
  }
  const statusCounts = (stats.status_counts || {}) as Record<string, number>;
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: [
      '📊 <b>ZAVEN · Statistika</b>',
      '━━━━━━━━━━━━━━',
      '',
      '👥 <b>Auditoriya</b>',
      `• Bot foydalanuvchilari: <b>${stats.users_total}</b> · bugun ${stats.users_today}`,
      `• Mijoz profillari: <b>${stats.customers_total}</b>`,
      '',
      '📦 <b>Buyurtmalar</b>',
      `• Jami: <b>${stats.orders_total}</b> · bugun ${stats.orders_today}`,
      `• Jarayonda: <b>${stats.processing_orders}</b>`,
      `• Bugun: yangi ${statusCounts.new || 0} · tasdiqlangan ${statusCounts.confirmed || 0} · yetkazilgan ${statusCounts.delivered || 0} · bekor ${statusCounts.cancelled || 0}`,
      `• Yetkazilganlar summasi: <b>${Number(stats.delivered_total || 0).toLocaleString('uz-UZ')} so‘m</b>`,
      '',
      '🛍 <b>Do‘kon</b>',
      `• Mahsulotlar: <b>${stats.products_total}</b> · toifalar: <b>${stats.categories_total}</b>`,
      `• Majburiy kanallar: <b>${stats.channels_total}</b>`,
    ].join('\n'),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
  });
};

const orderStatusTitle = (status: string): string => ({
  new: 'Yangi', confirmed: 'Tasdiqlangan', preparing: 'Tayyorlanmoqda',
  shipped: 'Yo‘lda', delivered: 'Yetkazilgan', cancelled: 'Bekor qilingan',
}[status] || status);

const showAdminOrders = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>, offset = 0, search = ''): Promise<void> => {
  const pageSize = 3;
  let query = supabaseAdmin
    .from('orders')
    .select('order_number,customer_name,customer_phone,status,total_amount,created_at,items,region,address,payment_method_label,is_deleted', { count: 'exact' })
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });
  const safeSearch = search.trim().replace(/[^\p{L}\p{N}\s@+._-]/gu, ' ').replace(/\s+/g, ' ').slice(0, 80);
  if (safeSearch) query = query.or(`order_number.ilike.*${safeSearch}*,customer_name.ilike.*${safeSearch}*,customer_phone.ilike.*${safeSearch}*`);
  const { data, error, count } = await query.range(offset, offset + pageSize - 1);
  if (error) throw error;
  const rows = data || [];
  const total = Number(count || 0);
  const text = rows.length
    ? `🛍 <b>${search ? `Qidiruv: “${escapeHtml(search)}” · ` : ''}Buyurtmalar · ${offset + 1}–${offset + rows.length} / ${total}</b>\n\n` + rows.map((order, index) => {
        const items = (Array.isArray(order.items) ? order.items : [])
          .map((item: Record<string, unknown>) => `${escapeHtml(item.name || item.productName || 'Mahsulot')} × ${Number(item.quantity || item.qty || 1)}`)
          .join(', ');
        const date = new Date(order.created_at).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', dateStyle: 'short', timeStyle: 'short' });
        const location = [order.region, order.address].filter(Boolean).join(' · ');
        return `<b>${offset + index + 1}. #${escapeHtml(order.order_number)}</b> · ${escapeHtml(orderStatusTitle(order.status))}\n` +
          `👤 ${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_phone)}\n` +
          `📦 ${escapeHtml(items || 'Mahsulot maʼlumoti yo‘q')}\n` +
          `📍 ${escapeHtml(location || 'Manzil kiritilmagan')}\n` +
          `💳 ${escapeHtml(order.payment_method_label || 'To‘lov usuli ko‘rsatilmagan')} · <b>${Number(order.total_amount || 0).toLocaleString('uz-UZ')} so‘m</b>\n` +
          `🕒 ${escapeHtml(date)}`;
      }).join('\n\n──────────────\n\n')
    : search ? 'Qidiruvga mos buyurtma topilmadi.' : offset ? 'Bu sahifada buyurtma qolmagan.' : 'Hozircha buyurtmalar yo‘q.';
  const keyboard: Array<Array<Record<string, string>>> = [];
  const pageButtons: Array<Record<string, string>> = [];
  if (offset > 0) pageButtons.push({ text: '⬅️ Oldingi', callback_data: `adm:orders:${Math.max(offset - pageSize, 0)}` });
  if (offset + rows.length < total) pageButtons.push({ text: 'Keyingi ➡️', callback_data: `adm:orders:${offset + pageSize}` });
  if (pageButtons.length) keyboard.push(pageButtons);
  keyboard.push([{ text: '🔎 Qidirish', callback_data: 'adm:search:orders' }]);
  keyboard.push([{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboard },
  });
};

const showAdminUsers = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>, offset = 0, search = ''): Promise<void> => {
  let query = supabaseAdmin
    .from('telegram_bot_users')
    .select('telegram_user_id,first_name,last_name,username,last_seen_at')
    .order('last_seen_at', { ascending: false });
  const safeSearch = search.trim().replace(/[^\p{L}\p{N}\s@+._-]/gu, ' ').replace(/\s+/g, ' ').slice(0, 80);
  if (safeSearch) {
    const term = safeSearch.replace(/^@/, '');
    const filters = [`first_name.ilike.*${term}*`, `last_name.ilike.*${term}*`, `username.ilike.*${term}*`];
    if (/^\d{1,15}$/.test(safeSearch)) filters.push(`telegram_user_id.eq.${safeSearch}`);
    query = query.or(filters.join(','));
  }
  const { data, error } = await query.range(offset, offset + 9);
  if (error) throw error;
  const rows = data || [];
  const text = rows.length
    ? `👥 <b>${search ? `Qidiruv: “${escapeHtml(search)}” · ` : ''}Bot foydalanuvchilari · ${offset + 1}–${offset + rows.length}</b>\n\n` + rows.map((user) =>
        `👤 <b>${escapeHtml([user.first_name, user.last_name].filter(Boolean).join(' ') || 'Nomsiz')}</b>` +
        `${user.username ? ` · @${escapeHtml(user.username)}` : ''}\n` +
        `🆔 <code>${escapeHtml(user.telegram_user_id)}</code> · 📅 ${new Date(user.last_seen_at).toLocaleDateString('uz-UZ')}`
      ).join('\n\n')
    : search ? 'Qidiruvga mos foydalanuvchi topilmadi.' : 'Hali foydalanuvchilar yo‘q.';
  let countQuery = supabaseAdmin.from('telegram_bot_users').select('telegram_user_id', { count: 'exact', head: true });
  if (safeSearch) {
    const term = safeSearch.replace(/^@/, '');
    const filters = [`first_name.ilike.*${term}*`, `last_name.ilike.*${term}*`, `username.ilike.*${term}*`];
    if (/^\d{1,15}$/.test(safeSearch)) filters.push(`telegram_user_id.eq.${safeSearch}`);
    countQuery = countQuery.or(filters.join(','));
  }
  const { count, error: countError } = await countQuery;
  if (countError) throw countError;
  const total = Number(count || 0);
  const keyboard: Array<Array<Record<string, string>>> = [];
  const pageButtons: Array<Record<string, string>> = [];
  if (offset > 0) pageButtons.push({ text: '⬅️ Oldingi', callback_data: `adm:users:${Math.max(offset - 10, 0)}` });
  if (offset + rows.length < total) pageButtons.push({ text: 'Keyingi ➡️', callback_data: `adm:users:${offset + 10}` });
  if (pageButtons.length) keyboard.push(pageButtons);
  keyboard.push([{ text: '🔎 Qidirish', callback_data: 'adm:search:users' }]);
  keyboard.push([{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboard },
  });
};

const showAdminAdmins = async (
  chatId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const { data: rows, error } = await supabaseAdmin
    .from('telegram_bot_admins')
    .select('telegram_user_id,added_by_telegram_user_id,created_at')
    .order('created_at', { ascending: true });
  if (error) throw error;
  const ids = (rows || []).map((row) => String(row.telegram_user_id));
  const profiles = ids.length
    ? await supabaseAdmin.from('telegram_bot_users')
      .select('telegram_user_id,first_name,last_name,username')
      .in('telegram_user_id', ids)
    : { data: [], error: null };
  if (profiles.error) throw profiles.error;
  const profileById = new Map((profiles.data || []).map((profile) => [String(profile.telegram_user_id), profile]));
  const dynamicLines = (rows || []).map((row) => {
    const id = String(row.telegram_user_id);
    const profile = profileById.get(id);
    const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'Telegram admin';
    return `• ${escapeHtml(name)}${profile?.username ? ` · @${escapeHtml(profile.username)}` : ''}\n<code>${id}</code>`;
  });
  const envLines = [...BOT_ADMIN_IDS].map((id) => `• Asosiy admin (server sozlamasi) · <code>${escapeHtml(id)}</code>`);
  const body = [...envLines, ...dynamicLines].join('\n\n') || 'Adminlar ro‘yxati bo‘sh.';
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: `🛡 <b>Bot adminlari</b>\n\n${body}\n\n` +
      (isRootBotAdmin(chatId)
        ? 'Qo‘shish: <code>/admin_qosh TELEGRAM_ID</code>\nO‘chirish: <code>/admin_ochir TELEGRAM_ID</code>'
        : 'Adminlarni faqat asosiy admin boshqaradi.'),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
  });
};

const showAdminChannels = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from('telegram_required_channels')
    .select('id,channel_id,title,join_url,is_enabled')
    .order('created_at', { ascending: true });
  if (error) throw error;
  const channels = (data || []) as AdminChannel[];
  const keyboard: Array<Array<Record<string, string>>> = channels.map((channel) => ([
    { text: `${channel.is_enabled ? '🟢' : '⚪'} ${channel.title}`, callback_data: `adm:toggle:${channel.id}` },
    { text: '🗑', callback_data: `adm:delete:${channel.id}` },
  ]));
  keyboard.push([{ text: '➕ Kanal qo‘shish', callback_data: 'adm:addchannel' }]);
  keyboard.push([{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: channels.length
      ? '📢 <b>Majburiy obuna kanallari</b>\n━━━━━━━━━━━━━━\n🟢 Faol · ⚪ O‘chiq\n\nHolatni o‘zgartirish uchun kanal nomini bosing. 🗑 Kanalni ro‘yxatdan olib tashlaydi.'
      : '📢 <b>Majburiy obuna kanallari</b>\n━━━━━━━━━━━━━━\nHozircha kanal qo‘shilmagan. Boshlash uchun quyidagi tugmani bosing.',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboard },
  });
};

const startAdminInput = async (
  chatId: number,
  adminId: number,
  action: 'search_orders' | 'search_users' | 'add_channel',
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const { error } = await supabaseAdmin.from('telegram_bot_admin_sessions').upsert({
    telegram_user_id: adminId,
    action,
    payload: null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'telegram_user_id' });
  if (error) throw error;
  const text = action === 'search_orders'
    ? '🔎 Buyurtmani raqami, mijoz ismi yoki telefonidan qidiring. Qidiruv matnini yuboring. Bekor qilish: /bekor'
    : action === 'search_users'
      ? '🔎 Foydalanuvchini ism, @username yoki Telegram ID bilan qidiring. Qidiruv matnini yuboring. Bekor qilish: /bekor'
      : '📢 Kanalga botni administrator qiling. Keyin bitta xabarda kanal ID yoki @username va taklif havolasini yuboring.\n\nOchiq kanal: <code>@kanal https://t.me/kanal</code>\nYopiq kanal: <code>-1001234567890 https://t.me/+taklif</code>\n\nBekor qilish: /bekor';
  await safeTelegramApi('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML' });
};

const getAdminSearch = async (adminId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<string> => {
  const { data, error } = await supabaseAdmin.from('telegram_bot_admin_sessions')
    .select('payload').eq('telegram_user_id', adminId).maybeSingle();
  if (error) throw error;
  return String(data?.payload || '');
};

const startBroadcastDraft = async (
  chatId: number,
  adminId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const { error } = await supabaseAdmin.from('telegram_bot_admin_sessions').upsert({
    telegram_user_id: adminId,
    action: 'broadcast_message',
    payload: null,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'telegram_user_id' });
  if (error) throw error;
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: '📣 Xabar tayyorlash\n━━━━━━━━━━━━━━\nBarcha bot foydalanuvchilariga yubormoqchi bo‘lgan matningizni yozing. Avval uni ko‘rib chiqasiz, keyin tasdiqlaysiz.\n\nBekor qilish uchun /bekor yuboring.',
  });
};

const hasPendingAdminInput = async (
  adminId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<boolean> => {
  try {
    const { data, error } = await supabaseAdmin.from('telegram_bot_admin_sessions')
      .select('action').eq('telegram_user_id', adminId).maybeSingle();
    if (error) throw error;
    return ['broadcast_message', 'search_orders', 'search_users', 'add_channel'].includes(String(data?.action || ''));
  } catch (error) {
    console.error('Telegram broadcast session lookup warning:', describeError(error));
    return false;
  }
};

const handleBroadcastDraftText = async (
  chatId: number,
  adminId: number,
  text: string,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  if (/^\/bekor(?:@\w+)?$/i.test(text.trim())) {
    await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', adminId);
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: '✖️ Xabar tayyorlash bekor qilindi.' });
    return;
  }
  const message = text.trim();
  if (!message || message.length > 3500) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: '⚠️ Xabar uzunligi 1–3500 belgi bo‘lsin.\nMatnni qayta yuboring yoki /bekor bosing.',
    });
    return;
  }
  const { data, error } = await supabaseAdmin.from('telegram_bot_broadcasts').insert({
    created_by_telegram_user_id: adminId,
    message,
    status: 'draft',
  }).select('id').single();
  if (error) throw error;
  const clear = await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', adminId);
  if (clear.error) throw clear.error;
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: `📣 Xabarni ko‘rib chiqish\n━━━━━━━━━━━━━━\n\n${message}\n\nBarcha bot foydalanuvchilariga yuboraymi?`,
    reply_markup: {
      inline_keyboard: [[
        { text: '✅ Ha, yuborish', callback_data: `adm:broadcast:send:${data.id}` },
        { text: '✖️ Bekor qilish', callback_data: `adm:broadcast:cancel:${data.id}` },
      ]],
    },
  });
};

const processBroadcastBatch = async (
  chatId: number,
  adminId: number,
  broadcastId: string,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const { data: job, error: loadError } = await supabaseAdmin.from('telegram_bot_broadcasts')
    .select('id,created_by_telegram_user_id,message,status,max_telegram_user_id,last_telegram_user_id,sent_count,failed_count,total_count')
    .eq('id', broadcastId).maybeSingle();
  if (loadError) throw loadError;
  if (!job || String(job.created_by_telegram_user_id) !== String(adminId) || job.status !== 'sending') {
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Xabar yuborish vazifasi topilmadi yoki bekor qilingan.' });
    return;
  }
  let query = supabaseAdmin.from('telegram_bot_users')
    .select('telegram_user_id')
    .lte('telegram_user_id', job.max_telegram_user_id)
    .order('telegram_user_id', { ascending: true })
    .limit(101);
  if (job.last_telegram_user_id !== null) query = query.gt('telegram_user_id', job.last_telegram_user_id);
  const { data: users, error: usersError } = await query;
  if (usersError) throw usersError;
  const batch = users || [];
  const hasMore = batch.length > 100;
  const recipients = batch.slice(0, 100);
  let sent = Number(job.sent_count || 0);
  let failed = Number(job.failed_count || 0);
  for (let index = 0; index < recipients.length; index += 20) {
    const group = recipients.slice(index, index + 20);
    const outcomes = await Promise.all(group.map(async (user) => {
      try {
        await telegramApi('sendMessage', { chat_id: Number(user.telegram_user_id), text: job.message });
        return true;
      } catch (error) {
        console.error('Telegram broadcast delivery failed:', describeError(error));
        return false;
      }
    }));
    sent += outcomes.filter(Boolean).length;
    failed += outcomes.filter((ok) => !ok).length;
    if (index + 20 < recipients.length) await pause(1000);
  }
  const lastId = recipients.length ? String(recipients[recipients.length - 1].telegram_user_id) : job.last_telegram_user_id;
  const status = hasMore ? 'sending' : 'completed';
  const { error: updateError } = await supabaseAdmin.from('telegram_bot_broadcasts').update({
    status,
    last_telegram_user_id: lastId,
    sent_count: sent,
    failed_count: failed,
    updated_at: new Date().toISOString(),
  }).eq('id', broadcastId);
  if (updateError) throw updateError;
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: status === 'completed'
      ? `✅ Xabar yuborish tugadi.\nYetkazildi: ${sent} · Yetkazilmadi: ${failed} · Jami: ${job.total_count}`
      : `📣 Yuborish davom etmoqda.\nYetkazildi: ${sent} · Yetkazilmadi: ${failed} · Jami: ${job.total_count}\nKeyingi 100 tasini yuborish uchun davom ettiring.`,
    reply_markup: status === 'sending'
      ? { inline_keyboard: [[{ text: 'Davom ettirish', callback_data: `adm:broadcast:continue:${broadcastId}` }, { text: 'To‘xtatish', callback_data: `adm:broadcast:stop:${broadcastId}` }]] }
      : { inline_keyboard: [[{ text: '⬅️ Admin menyu', callback_data: 'adm:home' }]] },
  });
};

const handleBroadcastCallback = async (
  data: string,
  chatId: number,
  adminId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const [, , action, broadcastId] = data.split(':');
  if (action === 'start') return await startBroadcastDraft(chatId, adminId, supabaseAdmin);
  if (!broadcastId) return;
  const { data: job, error } = await supabaseAdmin.from('telegram_bot_broadcasts')
    .select('id,created_by_telegram_user_id,message,status')
    .eq('id', broadcastId).maybeSingle();
  if (error) throw error;
  if (!job || String(job.created_by_telegram_user_id) !== String(adminId)) {
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Bu xabar vazifasini faqat uni boshlagan admin boshqaradi.' });
    return;
  }
  if (action === 'cancel') {
    const { error: cancelError } = await supabaseAdmin.from('telegram_bot_broadcasts')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', broadcastId).eq('status', 'draft');
    if (cancelError) throw cancelError;
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: '✖️ Ommaviy xabar bekor qilindi.' });
    return;
  }
  if (action === 'send') {
    const { data: maxUser, error: maxError } = await supabaseAdmin.from('telegram_bot_users')
      .select('telegram_user_id').order('telegram_user_id', { ascending: false }).limit(1).maybeSingle();
    if (maxError) throw maxError;
    const { count, error: countError } = await supabaseAdmin.from('telegram_bot_users')
      .select('telegram_user_id', { count: 'exact', head: true });
    if (countError) throw countError;
    if (!maxUser || !count) {
      await supabaseAdmin.from('telegram_bot_broadcasts').update({ status: 'completed' }).eq('id', broadcastId);
      await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Bot foydalanuvchilari topilmadi; xabar yuborilmadi.' });
      return;
    }
    const { error: beginError } = await supabaseAdmin.from('telegram_bot_broadcasts').update({
      status: 'sending', max_telegram_user_id: String(maxUser.telegram_user_id), total_count: count,
      updated_at: new Date().toISOString(),
    }).eq('id', broadcastId).eq('status', 'draft');
    if (beginError) throw beginError;
  }
  if (action === 'send' || action === 'continue') return await processBroadcastBatch(chatId, adminId, broadcastId, supabaseAdmin);
  if (action === 'stop') {
    const { error: stopError } = await supabaseAdmin.from('telegram_bot_broadcasts').update({
      status: 'cancelled', updated_at: new Date().toISOString(),
    }).eq('id', broadcastId).eq('status', 'sending');
    if (stopError) throw stopError;
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: `Yuborish to‘xtatildi. Yetkazildi: ${job.sent_count ?? 0}.` });
  }
};

const handlePendingBroadcastText = async (
  chatId: number,
  adminId: number,
  text: string,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const { data: session, error } = await supabaseAdmin.from('telegram_bot_admin_sessions')
    .select('action').eq('telegram_user_id', adminId).maybeSingle();
  if (error) throw error;
  if (!session?.action) return;
  if (session.action === 'broadcast_message') {
    await handleBroadcastDraftText(chatId, adminId, text, supabaseAdmin);
    return;
  }
  if (/^\/bekor(?:@\w+)?$/i.test(text.trim())) {
    const { error: clearError } = await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', adminId);
    if (clearError) throw clearError;
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Amal bekor qilindi.' });
    return;
  }
  if (session.action === 'search_orders' || session.action === 'search_users') {
    const search = text.trim().replace(/[^\p{L}\p{N}\s@+._-]/gu, ' ').replace(/\s+/g, ' ').slice(0, 80);
    if (search.length < 2) {
      await safeTelegramApi('sendMessage', { chat_id: chatId, text: '🔎 Qidiruv uchun kamida 2 ta belgi yuboring.\nBekor qilish uchun /bekor yuboring.' });
      return;
    }
    const { error: updateError } = await supabaseAdmin.from('telegram_bot_admin_sessions')
      .update({ payload: search, updated_at: new Date().toISOString() }).eq('telegram_user_id', adminId);
    if (updateError) throw updateError;
    if (session.action === 'search_orders') await showAdminOrders(chatId, supabaseAdmin, 0, search);
    else await showAdminUsers(chatId, supabaseAdmin, 0, search);
    return;
  }
  if (session.action === 'add_channel') {
    await addRequiredChannel(chatId, adminId, `/kanal_qosh ${text.trim()}`, supabaseAdmin);
  }
};

const handleAdminCallback = async (
  callback: Record<string, any>,
  chatId: number,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  const data = String(callback.data || '');
  const messageId = Number(callback.message?.message_id) || undefined;
  const callbackId = String(callback.id || '');
  const adminId = Number(callback.from?.id);
  if (data === 'sub:check') {
    await answerCallback(callbackId);
    const first = String(callback.from?.first_name || 'Mijoz');
    const last = String(callback.from?.last_name || '').trim();
    const profileName = [first, last].filter(Boolean).join(' ');
    const username = String(callback.from?.username || '').trim();
    const clickable = buildClickableTelegramMention(adminId, profileName);
    const channels = await loadEnabledChannels(supabaseAdmin);
    const checks = await Promise.all(channels.map(async (channel) => ({
      channel,
      member: await getChannelMembership(adminId, channel.channel_id),
    })));
    const missing = checks.filter((item) => !item.member).map((item) => item.channel);
    if (missing.length) {
      await sendSubscriptionPrompt(chatId, channels, missing);
      return;
    }
    const { error } = await supabaseAdmin.from('telegram_bot_users').upsert({
      telegram_user_id: adminId,
      first_name: first,
      last_name: last || null,
      username: username || null,
      last_seen_at: new Date().toISOString(),
    }, { onConflict: 'telegram_user_id' });
    if (error) console.error('Telegram user tracking warning:', error.code || error.message);
    await sendStartFlow(chatId, adminId, profileName, clickable, supabaseAdmin, true);
    return;
  }

  if (!(await isBotAdmin(adminId, supabaseAdmin))) {
    await answerCallback(callbackId, 'Bu bo‘lim faqat admin uchun.', true);
    return;
  }
  if (data === 'adm:admins' && !isRootBotAdmin(adminId)) {
    await answerCallback(callbackId, 'Adminlar ro‘yxatini faqat asosiy admin ko‘ra oladi.', true);
    return;
  }
  const acknowledgement = answerCallback(callbackId);
  try {
    if (data === 'adm:home') return await sendAdminMenu(chatId, messageId, isRootBotAdmin(adminId));
    if (data === 'adm:broadcast') return await handleBroadcastCallback('adm:broadcast:start', chatId, adminId, supabaseAdmin);
    if (data.startsWith('adm:broadcast:')) return await handleBroadcastCallback(data, chatId, adminId, supabaseAdmin);
    if (data === 'adm:stats') return await showAdminStats(chatId, supabaseAdmin);
    if (data === 'adm:orders') {
      const { error } = await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', adminId);
      if (error) throw error;
      return await showAdminOrders(chatId, supabaseAdmin);
    }
    if (/^adm:orders:\d+$/.test(data)) return await showAdminOrders(chatId, supabaseAdmin, Number(data.split(':')[2]), await getAdminSearch(adminId, supabaseAdmin));
    if (data === 'adm:users') {
      const { error } = await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', adminId);
      if (error) throw error;
      return await showAdminUsers(chatId, supabaseAdmin);
    }
    if (/^adm:users:\d+$/.test(data)) return await showAdminUsers(chatId, supabaseAdmin, Number(data.split(':')[2]), await getAdminSearch(adminId, supabaseAdmin));
    if (data === 'adm:search:orders') return await startAdminInput(chatId, adminId, 'search_orders', supabaseAdmin);
    if (data === 'adm:search:users') return await startAdminInput(chatId, adminId, 'search_users', supabaseAdmin);
    if (data === 'adm:addchannel') return await startAdminInput(chatId, adminId, 'add_channel', supabaseAdmin);
    if (data === 'adm:channels') return await showAdminChannels(chatId, supabaseAdmin);
    if (data === 'adm:admins') return await showAdminAdmins(chatId, supabaseAdmin);
    if (data === 'adm:addhelp') {
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Kanalga botni administrator qilib qo‘shing, so‘ng «Kanal qo‘shish» tugmasini bosing. Ochiq kanal uchun @username va t.me havolasini, yopiq kanal uchun -100… ID va t.me/+taklif havolasini yuboring.',
        parse_mode: 'HTML',
      });
      return;
    }
    const [, action, id] = data.split(':');
    if (action === 'toggle' && id) {
      const { data: channel, error } = await supabaseAdmin.from('telegram_required_channels')
        .select('is_enabled').eq('id', id).maybeSingle();
      if (error || !channel) throw error || new Error('Kanal topilmadi');
      const result = await supabaseAdmin.from('telegram_required_channels')
        .update({ is_enabled: !channel.is_enabled, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (result.error) throw result.error;
      return await showAdminChannels(chatId, supabaseAdmin);
    }
    if (action === 'delete' && id) {
      const result = await supabaseAdmin.from('telegram_required_channels').delete().eq('id', id);
      if (result.error) throw result.error;
      return await showAdminChannels(chatId, supabaseAdmin);
    }
  } catch (error) {
    const details = describeError(error);
    console.error('Telegram admin callback error:', details);
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `⚠️ Amal bajarilmadi.\n\n${details.slice(0, 500)}${details.length > 500 ? '…' : ''}`,
    });
  } finally {
    await acknowledgement;
  }
};

const addRequiredChannel = async (
  chatId: number,
  fromId: number,
  text: string,
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  if (!(await isBotAdmin(fromId, supabaseAdmin))) {
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Bu buyruq faqat admin uchun.' });
    return;
  }
  const [, channelId, suppliedUrl] = text.trim().split(/\s+/);
  let parsedUrl: URL | null = null;
  try { parsedUrl = suppliedUrl ? new URL(suppliedUrl) : null; } catch { parsedUrl = null; }
  const validInviteUrl = Boolean(parsedUrl && parsedUrl.protocol === 'https:' &&
    ['t.me', 'telegram.me'].includes(parsedUrl.hostname.toLowerCase()) &&
    /^\/(?:[A-Za-z0-9_]{5,}|\+[A-Za-z0-9_-]+|joinchat\/[A-Za-z0-9_-]+)\/?$/.test(parsedUrl.pathname));
  if (!channelId || !suppliedUrl || !validInviteUrl || !/^(?:@[A-Za-z][A-Za-z0-9_]{4,31}|-100\d{5,})$/.test(channelId)) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Formatni tekshiring. Ochiq: <code>@kanal https://t.me/kanal</code>\nYopiq: <code>-1001234567890 https://t.me/+taklif</code>\nKanalga botni administrator qiling. Bekor qilish: /bekor',
      parse_mode: 'HTML',
    });
    return;
  }
  try {
    const chat = await telegramApi('getChat', { chat_id: channelId });
    if (!['channel', 'supergroup'].includes(chat.result?.type)) throw new Error('Bu Telegram kanal yoki superguruh emas.');
    const bot = await telegramApi('getMe', {});
    const botMember = await telegramApi('getChatMember', { chat_id: channelId, user_id: bot.result.id });
    if (!['creator', 'administrator'].includes(botMember.result?.status)) {
      throw new Error('Botga kanal administratori huquqini bering.');
    }
    const result = await supabaseAdmin.from('telegram_required_channels').upsert({
      channel_id: String(chat.result.id),
      title: String(chat.result.title || channelId),
      join_url: `https://t.me${parsedUrl!.pathname}${parsedUrl!.search}`,
      is_enabled: true,
      added_by_telegram_user_id: fromId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'channel_id' });
    if (result.error) throw result.error;
    await supabaseAdmin.from('telegram_bot_admin_sessions').delete().eq('telegram_user_id', fromId);
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: `✅ «${String(chat.result.title || channelId)}» kanali majburiy obunaga qo‘shildi.` });
    await showAdminChannels(chatId, supabaseAdmin);
  } catch (error) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `Kanal qo‘shilmadi: ${error instanceof Error ? error.message : 'Telegram API xatosi'}`,
    });
  }
};

const manageBotAdmin = async (
  chatId: number,
  fromId: number,
  text: string,
  action: 'add' | 'remove',
  supabaseAdmin: ReturnType<typeof createClient>
): Promise<void> => {
  if (!isRootBotAdmin(fromId)) {
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Adminlarni faqat asosiy admin boshqarishi mumkin.' });
    return;
  }
  const targetId = text.trim().split(/\s+/)[1] || '';
  if (!/^\d{1,20}$/.test(targetId)) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: action === 'add'
        ? 'Format: /admin_qosh TELEGRAM_ID\nIDni ko‘rish uchun botda /myid yuboring.'
        : 'Format: /admin_ochir TELEGRAM_ID',
    });
    return;
  }
  if (BOT_ADMIN_IDS.has(targetId)) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Bu ID serverdagi asosiy adminlar ro‘yxatida. Uni bot ichidan o‘chirib bo‘lmaydi; Edge Function Secrets ichidagi TELEGRAM_BOT_ADMIN_IDS ni o‘zgartiring.',
    });
    return;
  }
  if (action === 'add') {
    const { error } = await supabaseAdmin.from('telegram_bot_admins').upsert({
      telegram_user_id: targetId,
      added_by_telegram_user_id: fromId,
    }, { onConflict: 'telegram_user_id' });
    if (error) {
      console.error('Telegram admin add error:', error.code || error.message);
      await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Admin qo‘shilmadi. telegram_bot_admins migratsiyasini tekshiring.' });
      return;
    }
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: `✅ <code>${escapeHtml(targetId)}</code> bot admini qilindi.` , parse_mode: 'HTML' });
    return;
  }
  const { error, count } = await supabaseAdmin.from('telegram_bot_admins')
    .delete({ count: 'exact' }).eq('telegram_user_id', targetId);
  if (error) {
    console.error('Telegram admin removal error:', error.code || error.message);
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Admin o‘chirilmadi. Qayta urinib ko‘ring.' });
    return;
  }
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: count ? `✅ <code>${escapeHtml(targetId)}</code> adminlikdan olindi.` : 'Bu ID dinamik adminlar ro‘yxatida topilmadi.',
    parse_mode: 'HTML',
  });
};

const sendStoreWelcomeMessage = async (chatId: number, text: string): Promise<void> => {
  const sent = await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    text,
    reply_markup: {
      inline_keyboard: [[{
        text: OPEN_STORE_INLINE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      }]],
    },
  });
  if (!sent) {
    console.error('Failed to send verified Telegram welcome with Mini App button');
  }
};

const sendOptionalSticker = async (
  chatId: number,
  stickerId: string,
  replyMarkup?: Record<string, unknown>
): Promise<boolean> => {
  if (!stickerId) return false;
  return safeTelegramApi('sendSticker', {
    chat_id: chatId,
    sticker: stickerId,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
};

const claimWebhookUpdate = async (
  supabaseAdmin: ReturnType<typeof createClient>,
  updateId: unknown,
  telegramUserId: number,
  updateKind: string
): Promise<'claimed' | 'duplicate'> => {
  const numericId = Number(updateId);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    return 'claimed';
  }
  const { error } = await supabaseAdmin.from('telegram_webhook_updates').insert({
    update_id: numericId,
    telegram_user_id: telegramUserId,
    update_kind: updateKind,
  });

  if (!error) return 'claimed';
  if (error.code === '23505') return 'duplicate';

  console.error('Webhook update deduplication warning:', error.code || error.message);
  return 'claimed';
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  if (
    !BOT_TOKEN ||
    WEBHOOK_SECRET.length < 32 ||
    !SUPABASE_URL ||
    !SUPABASE_SERVICE_ROLE_KEY ||
    !normalizeHttpsOrigin(MINI_APP_URL)
  ) {
    return new Response('Bot server configuration incomplete', { status: 500 });
  }

  const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!timingSafeEqualString(incomingSecret, WEBHOOK_SECRET)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const update = await req.json().catch(() => null);
  if (!update || typeof update !== 'object') return new Response('Bad Request', { status: 400 });

  if (update.action === 'configure_bot_menu') {
    const deleteOk = await safeTelegramApi('deleteMyCommands', {});
    const commandsOk = await safeTelegramApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Do‘konni ochish' },
        { command: 'admin', description: 'Admin boshqaruvi' },
        { command: 'admin_qosh', description: 'Botga admin qo‘shish' },
        { command: 'admin_ochir', description: 'Bot adminini o‘chirish' },
        { command: 'kanal_qosh', description: 'Majburiy kanal qo‘shish' },
        { command: 'myid', description: 'Telegram ID raqamimni ko‘rish' },
      ],
    });
    const menuOk = await safeTelegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });
    return Response.json({
      ok: Boolean(deleteOk && commandsOk && menuOk),
      deleteCommandsOk: deleteOk,
      commandsOk,
      menuButtonOk: menuOk,
    });
  }

  const message = update.message;
  const callback = update.callback_query;
  const actor = callback?.from || message?.from;
  const chat = callback?.message?.chat || message?.chat;
  if (!chat?.id || !actor?.id) return new Response('OK');
  if (chat.type && chat.type !== 'private') return new Response('OK');

  const chatId = Number(chat.id);
  const fromId = Number(actor.id);
  const firstName = typeof actor.first_name === 'string' && actor.first_name.trim()
    ? actor.first_name.trim()
    : 'Mijoz';
  const lastName = typeof actor.last_name === 'string' && actor.last_name.trim()
    ? actor.last_name.trim()
    : null;
  const profileName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const clickableProfileName = buildClickableTelegramMention(fromId, profileName);
  const username =
    typeof actor.username === 'string' && actor.username.trim()
      ? actor.username.trim()
      : null;

  const isStartCommand =
    typeof message?.text === 'string' && /^\/start(?:\s|$)/i.test(message.text.trim());
  const isMyIdCommand = /^\/myid(?:@\w+)?$/i.test(typeof message?.text === 'string' ? message.text.trim() : '');
  const hasContact = Boolean(message?.contact);
  const text = typeof message?.text === 'string' ? message.text.trim() : '';
  const isAdminCommand = /^\/admin(?:@\w+)?$/i.test(text);
  const isAddChannelCommand = /^\/kanal_qosh(?:@\w+)?\b/i.test(text);
  const isAddAdminCommand = /^\/admin_qosh(?:@\w+)?\b/i.test(text);
  const isRemoveAdminCommand = /^\/admin_ochir(?:@\w+)?\b/i.test(text);
  const isFreeText = Boolean(text && (!text.startsWith('/') || /^\/bekor(?:@\w+)?$/i.test(text)));
  if (!callback && !isStartCommand && !hasContact && !isAdminCommand && !isAddChannelCommand &&
    !isAddAdminCommand && !isRemoveAdminCommand && !isMyIdCommand && !isFreeText) {
    return new Response('OK');
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Only inspect ordinary text from a known admin with a pending admin input.
  // This keeps normal customer messages out of webhook deduplication storage.
  if (!callback && isFreeText && (!(await isBotAdmin(fromId, supabaseAdmin)) || !(await hasPendingAdminInput(fromId, supabaseAdmin)))) {
    return new Response('OK');
  }

  const claimStatus = await claimWebhookUpdate(
    supabaseAdmin,
    update.update_id,
    fromId,
    callback ? 'callback' : isStartCommand ? 'start' : hasContact ? 'contact' : 'message'
  );
  if (claimStatus === 'duplicate') {
    return new Response('OK');
  }

  if (callback) {
    await handleAdminCallback(callback, chatId, supabaseAdmin);
    return new Response('OK');
  }

  if (isMyIdCommand) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: `Telegram ID raqamingiz: <code>${fromId}</code>\nUni Supabase Edge Function Secrets ichidagi <code>TELEGRAM_BOT_ADMIN_IDS</code> qiymatiga kiriting.`,
      parse_mode: 'HTML',
    });
    return new Response('OK');
  }

  if (isAdminCommand) {
    if (await isBotAdmin(fromId, supabaseAdmin)) await sendAdminMenu(chatId, undefined, isRootBotAdmin(fromId));
    else await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Bu menyu faqat admin uchun.' });
    return new Response('OK');
  }

  if (isAddChannelCommand) {
    await addRequiredChannel(chatId, fromId, text, supabaseAdmin);
    return new Response('OK');
  }

  if (isAddAdminCommand || isRemoveAdminCommand) {
    await manageBotAdmin(chatId, fromId, text, isAddAdminCommand ? 'add' : 'remove', supabaseAdmin);
    return new Response('OK');
  }

  if (isFreeText) {
    try {
      await handlePendingBroadcastText(chatId, fromId, text, supabaseAdmin);
    } catch (error) {
      const details = describeError(error);
      console.error('Telegram broadcast draft error:', details);
      await safeTelegramApi('sendMessage', { chat_id: chatId, text: `Xabar tayyorlanmadi: ${details.slice(0, 400)}` });
    }
    return new Response('OK');
  }

  if (!isStartCommand && !hasContact) return new Response('OK');

  if (isStartCommand) {
    const now = new Date().toISOString();
    // Set the menu while loading the welcome data so the reply does not wait for it.
    const menuUpdate = safeTelegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });
    const [trackingResult, channels] = await Promise.all([supabaseAdmin.from('telegram_bot_users').upsert({
      telegram_user_id: fromId,
      first_name: firstName,
      last_name: lastName,
      username,
      last_seen_at: now,
    }, { onConflict: 'telegram_user_id' }), loadEnabledChannels(supabaseAdmin)]);
    const trackingError = trackingResult.error;
    if (trackingError) {
      console.error('Telegram user tracking warning:', trackingError.code || trackingError.message);
    }

    const memberships = await Promise.all(channels.map((channel) => getChannelMembership(fromId, channel.channel_id)));
    const missing = channels.filter((_, index) => !memberships[index]);
    if (missing.length) await sendSubscriptionPrompt(chatId, channels, missing);
    else await sendStartFlow(chatId, fromId, profileName, clickableProfileName, supabaseAdmin);
    await menuUpdate;
    return new Response('OK');
  }

  if (hasContact) {
    const channels = await loadEnabledChannels(supabaseAdmin);
    const memberships = await Promise.all(channels.map((channel) => getChannelMembership(fromId, channel.channel_id)));
    const missing = channels.filter((_, index) => !memberships[index]);
    if (missing.length) {
      await sendSubscriptionPrompt(chatId, channels, missing);
      return new Response('OK');
    }
  }

  if (hasContact) {
    const contactUserId =
      message.contact.user_id !== undefined && message.contact.user_id !== null
        ? Number(message.contact.user_id)
        : NaN;

    if (!Number.isSafeInteger(contactUserId) || contactUserId !== fromId) {
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: [
          'Kechirasiz, boshqa shaxsning kontakti qabul qilinmaydi.',
          '',
          `Iltimos, «${CONTACT_BUTTON_TEXT}» tugmasi orqali faqat oʻzingizning telefon raqamingizni yuboring.`,
        ].join('\n'),
        reply_markup: {
          keyboard: [[{ text: CONTACT_BUTTON_TEXT, request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
      return new Response('OK');
    }

    const phoneE164 = normalizeUzbekPhoneE164(String(message.contact.phone_number || ''));
    if (!phoneE164) {
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: `Faqat O‘zbekiston (+998) raqami qabul qilinadi. Iltimos, «${CONTACT_BUTTON_TEXT}» tugmasi orqali +998 raqamingizni yuboring.`,
        reply_markup: {
          keyboard: [[{ text: CONTACT_BUTTON_TEXT, request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
      return new Response('OK');
    }

    const now = new Date().toISOString();
    const { error: upsertError } = await supabaseAdmin
      .from('telegram_bot_identities')
      .upsert(
        {
          telegram_user_id: fromId,
          first_name: firstName,
          last_name: lastName,
          username,
          phone_e164: phoneE164,
          phone_shared_at: now,
          updated_at: now,
        },
        { onConflict: 'telegram_user_id' }
      );

    if (upsertError) {
      console.error('telegram_bot_identities upsert error:', upsertError.code || upsertError.message);
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: '⚠️ Ma’lumotni hozir saqlab bo‘lmadi.\n\nBirozdan so‘ng /start yuborib qayta urinib ko‘ring.',
      });
      return new Response('OK');
    }

    const formattedPhone = formatUzbekPhoneFromE164(phoneE164);
    if (formattedPhone) {
      await supabaseAdmin
        .from('customers')
        .update({
          phone: formattedPhone,
          telegram_verified: true,
          ...(username ? { telegram_username: username } : {}),
        })
        .eq('telegram_user_id', fromId)
        .eq('is_deleted', false);
    }

    await safeTelegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });

    await sendOptionalSticker(chatId, SUCCESS_STICKER_ID, { remove_keyboard: true });
    await sendStoreWelcomeMessage(
      chatId,
      `🎉 <b>Xush kelibsiz, ${clickableProfileName}!</b>\n\n✅ Telefon raqamingiz tasdiqlandi.\n🛍️ ZAVEN do‘koniga kirib, xaridni boshlashingiz mumkin.`
    );
  }

  return new Response('OK');
});
