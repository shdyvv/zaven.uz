import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  formatUzbekPhoneFromE164,
  timingSafeEqualString,
} from '../_shared/telegramAuth.ts';

const BOT_TOKEN =
  (Deno.env.get('TELEGRAM_CUSTOMER_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
const WEBHOOK_SECRET = (Deno.env.get('TELEGRAM_WEBHOOK_SECRET') || '').trim();
const MINI_APP_URL = (Deno.env.get('TELEGRAM_MINI_APP_URL') || '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();

const normalizePhoneE164 = (raw: string): string => {
  const digits = raw.replace(/\D/g, '');
  return digits ? `+${digits}` : '';
};

const telegramApi = async (method: string, payload: Record<string, unknown>) => {
  const response = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Telegram API ${method} failed`);
  return response.json();
};

const isValidHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  if (
    !BOT_TOKEN || WEBHOOK_SECRET.length < 32 || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY ||
    !isValidHttpsUrl(MINI_APP_URL)
  ) {
    return new Response('Bot server configuration incomplete', { status: 500 });
  }

  const incomingSecret = req.headers.get('x-telegram-bot-api-secret-token') || '';
  if (!timingSafeEqualString(incomingSecret, WEBHOOK_SECRET)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const update = await req.json().catch(() => null);
  if (!update || typeof update !== 'object') return new Response('Bad Request', { status: 400 });

  // This one-time operation is protected by the same high-entropy secret as the webhook.
  if (update.action === 'configure_bot_menu') {
    const deleteRes = await telegramApi('deleteMyCommands', {});
    const menuRes = await telegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: 'Ilovani ochish',
        web_app: { url: MINI_APP_URL },
      },
    });
    return Response.json({
      ok: Boolean(deleteRes?.ok && menuRes?.ok),
      deleteCommandsOk: Boolean(deleteRes?.ok),
      menuButtonOk: Boolean(menuRes?.ok),
    });
  }

  const message = update.message;
  if (!message?.chat?.id || !message?.from?.id) return new Response('OK');
  if (message.chat.type && message.chat.type !== 'private') return new Response('OK');

  const chatId = Number(message.chat.id);
  const fromId = Number(message.from.id);
  const firstName =
    typeof message.from.first_name === 'string' && message.from.first_name.trim()
      ? message.from.first_name.trim()
      : 'Mijoz';
  const lastName =
    typeof message.from.last_name === 'string' && message.from.last_name.trim()
      ? message.from.last_name.trim()
      : null;
  const profileName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const username =
    typeof message.from.username === 'string' && message.from.username.trim()
      ? `@${message.from.username.trim()}`
      : null;

  if (typeof message.text === 'string' && /^\/start(?:\s|$)/i.test(message.text.trim())) {
    await telegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: 'Ilovani ochish',
        web_app: { url: MINI_APP_URL },
      },
    });
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Assalomu alaykum! ZAVEN onlayn do‘koniga kirish uchun quyidagi tugma orqali telefon raqamingizni ulashing.',
      reply_markup: {
        keyboard: [[{ text: 'Raqamimni ulashish', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });
    return new Response('OK');
  }

  if (message.contact) {
    const contactUserId = Number(message.contact.user_id);
    if (!Number.isInteger(contactUserId) || contactUserId !== fromId) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Boshqa shaxsning kontakti qabul qilinmaydi. «Raqamimni ulashish» tugmasi orqali o‘z raqamingizni yuboring.',
        reply_markup: {
          keyboard: [[{ text: 'Raqamimni ulashish', request_contact: true }]],
          resize_keyboard: true,
          one_time_keyboard: true,
        },
      });
      return new Response('OK');
    }

    const phoneE164 = normalizePhoneE164(String(message.contact.phone_number || ''));
    if (!phoneE164) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Telefon raqami aniqlanmadi. «Raqamimni ulashish» tugmasini qayta bosing.',
      });
      return new Response('OK');
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const now = new Date().toISOString();
    const { error } = await supabaseAdmin.from('telegram_bot_identities').upsert(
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
    if (error) {
      await telegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Maʼlumotni saqlashda vaqtincha xatolik yuz berdi. Birozdan soʻng /start bosib qayta urinib koʻring.',
      });
      return new Response('OK');
    }

    // If a customer profile is already bound to this verified telegram_user_id,
    // refresh its phone/username without ever matching other customers by phone/name.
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

    await telegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: 'Ilovani ochish',
        web_app: { url: MINI_APP_URL },
      },
    });
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: `Salom, ${profileName}! ZAVEN onlayn do‘koniga xush kelibsiz.`,
      reply_markup: { remove_keyboard: true },
    });
    await telegramApi('sendMessage', {
      chat_id: chatId,
      text: 'Do‘konni ochish uchun quyidagi tugmani bosing:',
      reply_markup: {
        inline_keyboard: [[{ text: 'Ilovani ochish', web_app: { url: MINI_APP_URL } }]],
      },
    });
  }

  return new Response('OK');
});
