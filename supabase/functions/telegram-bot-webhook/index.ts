import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  formatUzbekPhoneFromE164,
  normalizeHttpsOrigin,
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

const sendStoreWelcomeMessage = async (chatId: number, text: string): Promise<void> => {
  try {
    const sent = await telegramApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text,
      // Remove the contact-sharing keyboard before attaching the inline Mini App button.
      reply_markup: { remove_keyboard: true },
    });
    const messageId = sent?.result?.message_id;
    if (!messageId) throw new Error('Telegram did not return a message id');

    await telegramApi('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: {
        inline_keyboard: [[{
          text: OPEN_STORE_INLINE_BUTTON_TEXT,
          web_app: { url: MINI_APP_URL },
        }]],
      },
    });
  } catch (error) {
    console.error('Telegram store welcome button warning:', error instanceof Error ? error.message : 'unknown');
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
    const menuOk = await safeTelegramApi('setChatMenuButton', {
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });
    return Response.json({
      ok: Boolean(deleteOk && menuOk),
      deleteCommandsOk: deleteOk,
      menuButtonOk: menuOk,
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
  const clickableProfileName = buildClickableTelegramMention(fromId, profileName);
  const username =
    typeof message.from.username === 'string' && message.from.username.trim()
      ? `@${message.from.username.trim()}`
      : null;

  const isStartCommand =
    typeof message.text === 'string' && /^\/start(?:\s|$)/i.test(message.text.trim());
  const hasContact = Boolean(message.contact);

  if (!isStartCommand && !hasContact) {
    return new Response('OK');
  }

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const claimStatus = await claimWebhookUpdate(
    supabaseAdmin,
    update.update_id,
    fromId,
    isStartCommand ? 'start' : 'contact'
  );
  if (claimStatus === 'duplicate') {
    return new Response('OK');
  }

  if (isStartCommand) {
    await safeTelegramApi('setChatMenuButton', {
      chat_id: chatId,
      menu_button: {
        type: 'web_app',
        text: OPEN_STORE_BUTTON_TEXT,
        web_app: { url: MINI_APP_URL },
      },
    });

    const { data: savedIdentity, error: identityLookupError } = await supabaseAdmin
      .from('telegram_bot_identities')
      .select('phone_shared_at')
      .eq('telegram_user_id', fromId)
      .maybeSingle();

    if (identityLookupError) {
      console.error('Telegram identity lookup error:', identityLookupError.code || identityLookupError.message);
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: 'Hozir telefon raqamingiz holatini tekshira olmadim. Iltimos, birozdan so‘ng /start ni qayta bosing.',
      });
      return new Response('OK');
    }

    if (savedIdentity?.phone_shared_at) {
      await sendStoreWelcomeMessage(
        chatId,
        `🎉 <b>Xush kelibsiz, ${clickableProfileName}!</b>\n\n🛍️ ZAVEN do‘koniga kirib, xaridni boshlashingiz mumkin.`
      );
      return new Response('OK');
    }

    await sendOptionalSticker(chatId, WELCOME_STICKER_ID);

    await safeTelegramApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: `✨ Assalomu alaykum, ${clickableProfileName}!\n\n📱 Xaridni boshlash uchun quyidagi tugma orqali telefon raqamingizni ulashing.`,
      reply_markup: {
        keyboard: [[{ text: `📱 ${CONTACT_BUTTON_TEXT}`, request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });

    return new Response('OK');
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

    const phoneE164 = normalizePhoneE164(String(message.contact.phone_number || ''));
    if (!phoneE164) {
      await safeTelegramApi('sendMessage', {
        chat_id: chatId,
        text: `Telefon raqami aniqlanmadi. Iltimos, «${CONTACT_BUTTON_TEXT}» tugmasini qayta bosing.`,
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
