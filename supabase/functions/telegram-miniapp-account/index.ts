import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';
import {
  CUSTOMER_ORDER_SELECT_COLUMNS,
  formatUzbekPhoneFromE164,
  getTelegramCorsHeaders,
  normalizeUzbekPhoneE164,
  verifyTelegramSessionToken,
} from '../_shared/telegramAuth.ts';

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

const sanitizeAddresses = (value: unknown) => {
  if (!Array.isArray(value)) return null;
  if (value.length > 20) return null;
  const cleaned = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const region = typeof item.region === 'string' ? item.region.trim() : '';
    const addressLine =
      typeof item.addressLine === 'string' ? item.addressLine.trim() : '';
    if (!id || !title || !region || !addressLine) return null;

    const district =
      typeof item.district === 'string' && item.district.trim()
        ? item.district.trim()
        : undefined;

    let locationCoordinates:
      | { lat: number; lng: number; accuracyMeters?: number }
      | undefined;
    if (item.locationCoordinates && typeof item.locationCoordinates === 'object') {
      const coords = item.locationCoordinates as Record<string, unknown>;
      if (
        typeof coords.lat === 'number' &&
        Number.isFinite(coords.lat) &&
        typeof coords.lng === 'number' &&
        Number.isFinite(coords.lng)
      ) {
        locationCoordinates = {
          lat: coords.lat,
          lng: coords.lng,
          ...(typeof coords.accuracyMeters === 'number' &&
          Number.isFinite(coords.accuracyMeters)
            ? { accuracyMeters: coords.accuracyMeters }
            : {}),
        };
      }
    }

    cleaned.push({
      id: id.slice(0, 64),
      title: title.slice(0, 120),
      region: region.slice(0, 120),
      ...(district ? { district: district.slice(0, 120) } : {}),
      addressLine: addressLine.slice(0, 300),
      ...(locationCoordinates ? { locationCoordinates } : {}),
      isDefault: Boolean(item.isDefault),
    });
  }
  return cleaned;
};

Deno.serve(async (req) => {
  const corsHeaders = getTelegramCorsHeaders(req, ALLOWED_ORIGIN, EXTRA_ALLOWED_ORIGINS);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, corsHeaders);
  }
  if (SESSION_SECRET.length < 32 || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse(
      { ok: false, error: 'Server configuration incomplete' },
      500,
      corsHeaders
    );
  }

  const sessionToken = req.headers.get('x-telegram-session')?.trim() || '';
  const verified = await verifyTelegramSessionToken(sessionToken, SESSION_SECRET);
  if (!verified.ok) {
    return jsonResponse({ ok: false, error: verified.error }, 401, corsHeaders);
  }

  const { telegramUserId } = verified.session;
  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Always check live block/delete status on every request
  const { data: customerRow, error: customerError } = await supabaseAdmin
    .from('customers')
    .select('*')
    .eq('telegram_user_id', telegramUserId)
    .eq('id', verified.session.customerId)
    .maybeSingle();

  if (customerError) {
    return jsonResponse(
      { ok: false, error: 'Mijoz profilini tekshirib bo‘lmadi.' },
      500,
      corsHeaders
    );
  }
  if (!customerRow || customerRow.is_blocked || customerRow.is_deleted) {
    return jsonResponse(
      {
        ok: false,
        error:
          customerRow?.blocked_reason ||
          'Hisobingiz faol emas yoki bloklangan.',
      },
      403,
      corsHeaders
    );
  }

  const body = await req.json().catch(() => null);
  const action = typeof body?.action === 'string' ? body.action : 'get_account';

  if (action === 'get_account') {
    const { data: orders, error: ordersError } = await supabaseAdmin
      .from('orders')
      .select(CUSTOMER_ORDER_SELECT_COLUMNS)
      .eq('telegram_user_id', telegramUserId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(200);

    if (ordersError) {
      return jsonResponse(
        { ok: false, error: 'Buyurtmalarni yuklab bo‘lmadi.' },
        500,
        corsHeaders
      );
    }

    return jsonResponse(
      { ok: true, customer: customerRow, orders: orders || [] },
      200,
      corsHeaders
    );
  }

  if (action === 'update_profile') {
    const updates =
      body?.updates && typeof body.updates === 'object'
        ? (body.updates as Record<string, unknown>)
        : null;
    if (!updates) {
      return jsonResponse(
        { ok: false, error: 'Yangilanadigan maʼlumotlar kiritilmagan.' },
        400,
        corsHeaders
      );
    }

    const patch: Record<string, unknown> = {};

    if (updates.fullName !== undefined) {
      const fullName =
        typeof updates.fullName === 'string' ? updates.fullName.trim() : '';
      if (fullName.length < 2 || fullName.length > 120) {
        return jsonResponse(
          { ok: false, error: 'Ism kamida 2 ta belgidan iborat bo‘lishi kerak.' },
          400,
          corsHeaders
        );
      }
      patch.full_name = fullName;
    }

    if (updates.phone !== undefined) {
      const phone =
        typeof updates.phone === 'string' ? updates.phone.trim() : '';
      const normalizedPhone = normalizeUzbekPhoneE164(phone);
      if (!normalizedPhone) {
        return jsonResponse(
          { ok: false, error: 'Faqat O‘zbekiston (+998) telefon raqami qabul qilinadi.' },
          400,
          corsHeaders
        );
      }
      patch.phone = formatUzbekPhoneFromE164(normalizedPhone);
    }

    if (updates.telegramUsername !== undefined) {
      if (updates.telegramUsername === null || updates.telegramUsername === '') {
        patch.telegram_username = null;
      } else if (typeof updates.telegramUsername === 'string') {
        const clean = updates.telegramUsername.trim().replace(/^@+/, '');
        if (!/^[A-Za-z0-9_]{5,32}$/.test(clean)) {
          return jsonResponse(
            { ok: false, error: 'Telegram username formati noto‘g‘ri.' },
            400,
            corsHeaders
          );
        }
        patch.telegram_username = `@${clean}`;
      }
    }

    if (updates.addresses !== undefined) {
      const sanitized = sanitizeAddresses(updates.addresses);
      if (!sanitized) {
        return jsonResponse(
          { ok: false, error: 'Manzillar ro‘yxati noto‘g‘ri formatda.' },
          400,
          corsHeaders
        );
      }
      patch.addresses = sanitized;
    }

    if (Object.keys(patch).length === 0) {
      return jsonResponse({ ok: true, customer: customerRow }, 200, corsHeaders);
    }

    const { data: savedCustomer, error: saveError } = await supabaseAdmin
      .from('customers')
      .update(patch)
      .eq('id', customerRow.id)
      .eq('telegram_user_id', telegramUserId)
      .select('*')
      .maybeSingle();

    if (saveError || !savedCustomer) {
      return jsonResponse(
        { ok: false, error: 'Profil maʼlumotlarini saqlab bo‘lmadi.' },
        500,
        corsHeaders
      );
    }

    return jsonResponse({ ok: true, customer: savedCustomer }, 200, corsHeaders);
  }

  return jsonResponse({ ok: false, error: 'Noto‘g‘ri amal turi.' }, 400, corsHeaders);
});
