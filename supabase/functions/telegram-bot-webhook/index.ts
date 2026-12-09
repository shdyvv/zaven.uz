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
const OPEN_STORE_INLINE_BUTTON_TEXT = 'Do‘konni ochish';

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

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
    console.error(`Telegram API ${method} warning:`, error instanceof Error ? error.message : 'unknown');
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
    console.error('Telegram admin lookup warning:', error instanceof Error ? error.message : 'unknown');
    return false;
  }
};

const sendAdminMenu = async (chatId: number, messageId?: number, isRootAdmin = false): Promise<void> => {
  const keyboard = [
    [{ text: '📊 Statistika', callback_data: 'adm:stats' }, { text: '🛍 Buyurtmalar', callback_data: 'adm:orders' }],
    [{ text: '👥 Foydalanuvchilar', callback_data: 'adm:users' }],
    [{ text: '📢 Majburiy obuna kanallari', callback_data: 'adm:channels' }],
  ];
  if (isRootAdmin) keyboard.push([{ text: '🛡 Adminlar', callback_data: 'adm:admins' }]);
  const payload = {
    chat_id: chatId,
    text: '🛠 <b>ZAVEN bot boshqaruvi</b>\nKerakli bo‘limni tanlang:',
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

const countRows = async (supabaseAdmin: ReturnType<typeof createClient>, table: string, since?: string) => {
  let query = supabaseAdmin.from(table).select('*', { count: 'exact', head: true });
  if (since) query = query.gte('created_at', since);
  const { count, error } = await query;
  if (error) throw error;
  return count || 0;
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
    text: `🛍 <b>ZAVEN do‘konidan foydalanish uchun kanal${channels.length === 1 ? 'ga' : 'larga'} obuna bo‘ling.</b>\n\nObuna bo‘lgach, «Obunani tekshirish» tugmasini bosing.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: buttons },
  });
};

const sendStartFlow = async (
  chatId: number,
  fromId: number,
  profileName: string,
  clickableProfileName: string,
  supabaseAdmin: ReturnType<typeof createClient>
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

  await sendOptionalSticker(chatId, WELCOME_STICKER_ID);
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
};

const showAdminStats = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<void> => {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const [users, newUsers, customers, products, categories, channels, ordersResult] = await Promise.all([
    countRows(supabaseAdmin, 'telegram_bot_users'),
    countRows(supabaseAdmin, 'telegram_bot_users', today.toISOString()),
    countRows(supabaseAdmin, 'customers'),
    countRows(supabaseAdmin, 'products'),
    countRows(supabaseAdmin, 'categories'),
    countRows(supabaseAdmin, 'telegram_required_channels'),
    supabaseAdmin.from('orders').select('status,total_amount,created_at').eq('is_deleted', false),
  ]);
  if (ordersResult.error) throw ordersResult.error;
  const orders = ordersResult.data || [];
  const todayOrders = orders.filter((order) => order.created_at >= today.toISOString()).length;
  const processingOrders = orders.filter((order) => ['new', 'confirmed', 'preparing', 'shipped'].includes(order.status)).length;
  const deliveredTotal = orders
    .filter((order) => order.status === 'delivered')
    .reduce((sum, order) => sum + Number(order.total_amount || 0), 0);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: [
      '📊 <b>ZAVEN statistikasi</b>',
      '',
      `👥 Botga kirganlar: <b>${users}</b> (bugun: ${newUsers})`,
      `🧾 Mijoz profillari: <b>${customers}</b>`,
      `📦 Buyurtmalar: <b>${orders.length}</b> (bugun: ${todayOrders})`,
      `🕒 Jarayondagi buyurtmalar: <b>${processingOrders}</b>`,
      `✅ Yetkazilgan buyurtmalar summasi: <b>${deliveredTotal.toLocaleString('uz-UZ')} so‘m</b>`,
      `🛒 Mahsulotlar: <b>${products}</b> · Toifalar: <b>${categories}</b>`,
      `📢 Majburiy kanal sozlamalari: <b>${channels}</b>`,
    ].join('\n'),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
  });
};

const showAdminOrders = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from('orders')
    .select('order_number,customer_name,customer_phone,status,total_amount,created_at,items,is_deleted')
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) throw error;
  const rows = data || [];
  const text = rows.length
    ? `🛍 <b>So‘nggi ${rows.length} ta buyurtma</b>\n\n` + rows.map((order) =>
        `#${escapeHtml(order.order_number)} · ${escapeHtml(order.status)}\n` +
        `👤 ${escapeHtml(order.customer_name)} · ${escapeHtml(order.customer_phone)}\n` +
        `📋 ${(Array.isArray(order.items) ? order.items : []).map((item: Record<string, unknown>) => `${escapeHtml(item.name || item.productName || 'Mahsulot')} × ${Number(item.quantity || item.qty || 1)}`).join(', ') || 'Mahsulot maʼlumoti yo‘q'}\n` +
        `💳 ${Number(order.total_amount || 0).toLocaleString('uz-UZ')} so‘m · ${new Date(order.created_at).toLocaleDateString('uz-UZ')}`
      ).join('\n\n')
    : 'Hozircha buyurtmalar yo‘q.';
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
  });
};

const showAdminUsers = async (chatId: number, supabaseAdmin: ReturnType<typeof createClient>): Promise<void> => {
  const { data, error } = await supabaseAdmin
    .from('telegram_bot_users')
    .select('telegram_user_id,first_name,last_name,username,last_seen_at')
    .order('last_seen_at', { ascending: false })
    .limit(10);
  if (error) throw error;
  const rows = data || [];
  const text = rows.length
    ? `👥 <b>Botning so‘nggi ${rows.length} foydalanuvchisi</b>\n\n` + rows.map((user) =>
        `• ${escapeHtml([user.first_name, user.last_name].filter(Boolean).join(' ') || 'Nomsiz')}` +
        `${user.username ? ` · @${escapeHtml(user.username)}` : ''}\n` +
        `<code>${escapeHtml(user.telegram_user_id)}</code> · ${new Date(user.last_seen_at).toLocaleDateString('uz-UZ')}`
      ).join('\n\n')
    : 'Hali foydalanuvchilar yo‘q.';
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]] },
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
  keyboard.push([{ text: '➕ Kanal qo‘shish bo‘yicha yo‘riqnoma', callback_data: 'adm:addhelp' }]);
  keyboard.push([{ text: '⬅️ Bosh menyu', callback_data: 'adm:home' }]);
  await safeTelegramApi('sendMessage', {
    chat_id: chatId,
    text: channels.length
      ? '📢 <b>Majburiy obuna kanallari</b>\nKanal nomini bosib obunani yoqing/o‘chiring. 🗑 orqali ro‘yxatdan olib tashlang.'
      : '📢 Hozircha majburiy obuna kanali yo‘q.',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: keyboard },
  });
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
    await sendStartFlow(chatId, adminId, profileName, clickable, supabaseAdmin);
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
  await answerCallback(callbackId);
  try {
    if (data === 'adm:home') return await sendAdminMenu(chatId, messageId, isRootBotAdmin(adminId));
    if (data === 'adm:stats') return await showAdminStats(chatId, supabaseAdmin);
    if (data === 'adm:orders') return await showAdminOrders(chatId, supabaseAdmin);
    if (data === 'adm:users') return await showAdminUsers(chatId, supabaseAdmin);
    if (data === 'adm:channels') return await showAdminChannels(chatId, supabaseAdmin);
    if (data === 'adm:admins') return await showAdminAdmins(chatId, supabaseAdmin);
    if (data === 'adm:addhelp') {
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Kanalga botni administrator qilib qo‘shing, so‘ng yuboring:\n<code>/kanal_qosh @kanal https://t.me/kanal</code>\n\nYopiq kanal uchun kanal ID va taklif havolasidan foydalaning:\n<code>/kanal_qosh -1001234567890 https://t.me/+taklif</code>',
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
    console.error('Telegram admin callback error:', error instanceof Error ? error.message : 'unknown');
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: 'Amalni bajarishda xatolik. Supabase migratsiyasini qo‘llanganini tekshiring.' });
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
  if (!channelId || !suppliedUrl || !/^https:\/\/t\.me\//i.test(suppliedUrl)) {
    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Format: /kanal_qosh @kanal https://t.me/kanal\nYopiq kanal: /kanal_qosh -100... https://t.me/+taklif',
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
      join_url: suppliedUrl,
      is_enabled: true,
      added_by_telegram_user_id: fromId,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'channel_id' });
    if (result.error) throw result.error;
    await safeTelegramApi('sendMessage', { chat_id: chatId, text: `✅ «${String(chat.result.title || channelId)}» kanali qo‘shildi.` });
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
  if (!callback && !isStartCommand && !hasContact && !isAdminCommand && !isAddChannelCommand &&
    !isAddAdminCommand && !isRemoveAdminCommand && !isMyIdCommand) {
    return new Response('OK');
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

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

  if (!isStartCommand && !hasContact) return new Response('OK');

  if (isStartCommand) {
    const now = new Date().toISOString();
    const { error: trackingError } = await supabaseAdmin.from('telegram_bot_users').upsert({
      telegram_user_id: fromId,
      first_name: firstName,
      last_name: lastName,
      username,
      last_seen_at: now,
    }, { onConflict: 'telegram_user_id' });
    if (trackingError) {
      console.error('Telegram user tracking warning:', trackingError.code || trackingError.message);
    }

    await safeTelegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });
    const channels = await loadEnabledChannels(supabaseAdmin);
    const memberships = await Promise.all(channels.map((channel) => getChannelMembership(fromId, channel.channel_id)));
    const missing = channels.filter((_, index) => !memberships[index]);
    if (missing.length) await sendSubscriptionPrompt(chatId, channels, missing);
    else await sendStartFlow(chatId, fromId, profileName, clickableProfileName, supabaseAdmin);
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
        text: 'Maʼlumotni saqlashda vaqtincha xatolik yuz berdi. Birozdan soʻng /start bosib qayta urinib koʻring.',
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
