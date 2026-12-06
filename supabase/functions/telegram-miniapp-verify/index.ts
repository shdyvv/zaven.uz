import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  CUSTOMER_ORDER_SELECT_COLUMNS,
  formatUzbekPhoneFromE164,
  getTelegramCorsHeaders,
  issueTelegramSessionToken,
  normalizeUzbekPhoneE164,
  verifyTelegramInitData,
} from '../_shared/telegramAuth.ts';

const BOT_TOKEN =
  (Deno.env.get('TELEGRAM_CUSTOMER_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
const SESSION_SECRET = (Deno.env.get('TELEGRAM_SESSION_SECRET') || '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
const ALLOWED_ORIGIN = (Deno.env.get('TELEGRAM_MINI_APP_URL') || '').trim();
const EXTRA_ALLOWED_ORIGINS = (Deno.env.get('TELEGRAM_ALLOWED_ORIGINS') || '').trim();

const jsonResponse = (body: unknown, status: number, headers: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  const corsHeaders = getTelegramCorsHeaders(req, ALLOWED_ORIGIN, EXTRA_ALLOWED_ORIGINS);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, corsHeaders);
  }
  if (!BOT_TOKEN || SESSION_SECRET.length < 32 || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse(
      { ok: false, error: 'Server configuration incomplete' },
      500,
      corsHeaders
    );
  }

  const body = await req.json().catch(() => null);
  const initData = typeof body?.initData === 'string' ? body.initData.trim() : '';
  if (!initData) {
    return jsonResponse({ ok: false, error: 'initData is required' }, 400, corsHeaders);
  }

  let verified: Awaited<ReturnType<typeof verifyTelegramInitData>>;
  try {
    verified = await verifyTelegramInitData(initData, BOT_TOKEN);
  } catch {
    return jsonResponse(
      { ok: false, error: 'Telegram initData tekshiruvi bajarilmadi.' },
      401,
      corsHeaders
    );
  }
  if (!verified.ok) {
    return jsonResponse({ ok: false, error: verified.error }, 401, corsHeaders);
  }

  const tgUserId = verified.user.id;
  const profileName =
    [verified.user.first_name, verified.user.last_name].filter(Boolean).join(' ').trim() ||
    'ZAVEN Mijoz';
  const telegramUsername = verified.user.username ? `@${verified.user.username}` : null;

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Read verified bot contact-consent state (if user shared phone in bot)
  const { data: identityRow, error: identityError } = await supabaseAdmin
    .from('telegram_bot_identities')
    .select('phone_e164, phone_shared_at, linked_auth_user_id')
    .eq('telegram_user_id', tgUserId)
    .maybeSingle();

  if (identityError) {
    return jsonResponse(
      { ok: false, error: 'Telegram identity maʼlumotini o‘qib bo‘lmadi.' },
      500,
      corsHeaders
    );
  }

  if (!identityRow?.phone_shared_at) {
    return jsonResponse(
      { ok: false, error: 'Avval Telegram botda /start bosib, telefon raqamingizni ulashing.' },
      403,
      corsHeaders
    );
  }

  const normalizedBotPhone = normalizeUzbekPhoneE164(identityRow.phone_e164);
  if (!normalizedBotPhone) {
    return jsonResponse(
      { ok: false, error: 'Telegram botda O‘zbekiston (+998) telefon raqamingizni qayta ulashing.' },
      403,
      corsHeaders
    );
  }
  const formattedBotPhone = formatUzbekPhoneFromE164(normalizedBotPhone);

  // 2. Resolve customer strictly by verified telegram_user_id (never by phone or name alone)
  const { data: existingCustomer, error: lookupError } = await supabaseAdmin
    .from('customers')
    .select('*')
    .eq('telegram_user_id', tgUserId)
    .maybeSingle();

  if (lookupError) {
    return jsonResponse(
      { ok: false, error: 'Mijoz profilini o‘qib bo‘lmadi.' },
      500,
      corsHeaders
    );
  }

  let customerRow = existingCustomer;

  if (customerRow) {
    if (customerRow.is_blocked || customerRow.is_deleted) {
      return jsonResponse(
        {
          ok: false,
          error:
            customerRow.blocked_reason ||
            'Hisobingizga kirish cheklangan. Doʻkon maʼmuriyatiga murojaat qiling.',
        },
        403,
        corsHeaders
      );
    }

    // Keep verified bot phone / username in sync without overwriting user-edited name or addresses
    const patch: Record<string, unknown> = {};
    if (!customerRow.telegram_verified) patch.telegram_verified = true;
    if (telegramUsername && customerRow.telegram_username !== telegramUsername) {
      patch.telegram_username = telegramUsername;
    }
    if (formattedBotPhone && !String(customerRow.phone || '').trim()) {
      patch.phone = formattedBotPhone;
    }

    if (Object.keys(patch).length > 0) {
      const { data: updated, error: updateError } = await supabaseAdmin
        .from('customers')
        .update(patch)
        .eq('id', customerRow.id)
        .select('*')
        .maybeSingle();
      if (!updateError && updated) {
        customerRow = updated;
      }
    }
  } else {
    const newCustomerId = `tg-${tgUserId}`;
    const now = new Date().toISOString();
    const { data: inserted, error: insertError } = await supabaseAdmin
      .from('customers')
      .insert({
        id: newCustomerId,
        auth_user_id: null,
        full_name: profileName,
        phone: formattedBotPhone,
        email: null,
        email_verified: false,
        telegram_user_id: tgUserId,
        telegram_verified: true,
        telegram_username: telegramUsername,
        addresses: [],
        order_count: 0,
        total_spent: 0,
        is_blocked: false,
        is_deleted: false,
        created_at: now,
      })
      .select('*')
      .maybeSingle();

    if (insertError?.code === '23505') {
      // Concurrent first-open race: re-read the single unique customer row.
      const retry = await supabaseAdmin
        .from('customers')
        .select('*')
        .eq('telegram_user_id', tgUserId)
        .maybeSingle();
      if (retry.error || !retry.data) {
        return jsonResponse(
          { ok: false, error: 'Mijoz profilini tiklab bo‘lmadi.' },
          500,
          corsHeaders
        );
      }
      customerRow = retry.data;
    } else if (insertError || !inserted) {
      return jsonResponse(
        { ok: false, error: 'Mijoz profilini yaratib bo‘lmadi.' },
        500,
        corsHeaders
      );
    } else {
      customerRow = inserted;
    }
  }

  // Recheck after the insert-race path as well, before issuing any session.
  if (!customerRow || customerRow.is_blocked || customerRow.is_deleted) {
    return jsonResponse(
      {
        ok: false,
        error:
          customerRow?.blocked_reason ||
          'Hisobingizga kirish cheklangan. Doʻkon maʼmuriyatiga murojaat qiling.',
      },
      403,
      corsHeaders
    );
  }

  // 3. Fetch only this verified Telegram customer's non-deleted orders
  const { data: orderRows, error: ordersError } = await supabaseAdmin
    .from('orders')
    .select(CUSTOMER_ORDER_SELECT_COLUMNS)
    .eq('telegram_user_id', tgUserId)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .limit(200);

  if (ordersError) {
    return jsonResponse(
      { ok: false, error: 'Buyurtmalar tarixini yuklab bo‘lmadi.' },
      500,
      corsHeaders
    );
  }

  // 4. Issue short-lived server-signed Mini App customer session token
  //    (Never creates synthetic Auth emails, magic links, or admin privileges.)
  const { token: sessionToken, expiresAt } = await issueTelegramSessionToken(
    tgUserId,
    String(customerRow.id),
    SESSION_SECRET
  );

  return jsonResponse(
    {
      ok: true,
      sessionBridgeConfigured: true,
      sessionToken,
      expiresAt,
      telegramUser: {
        id: tgUserId,
        firstName: verified.user.first_name,
        lastName: verified.user.last_name || null,
        username: telegramUsername,
        photoUrl: verified.user.photo_url || null,
      },
      phoneShared: Boolean(identityRow?.phone_shared_at),
      hasExplicitAccountLink: Boolean(identityRow?.linked_auth_user_id),
      customer: customerRow,
      orders: orderRows || [],
    },
    200,
    corsHeaders
  );
});
