import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.46.1';

const BOT_TOKEN =
  (Deno.env.get('TELEGRAM_CUSTOMER_BOT_TOKEN') || Deno.env.get('TELEGRAM_BOT_TOKEN') || '').trim();
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '').trim();
const ALLOWED_ORIGIN = (Deno.env.get('TELEGRAM_MINI_APP_URL') || '').trim();
const MAX_AUTH_AGE_SECONDS = 300;
const MAX_FUTURE_SKEW_SECONDS = 60;
const MAX_INIT_DATA_LENGTH = 16_384;

const getCorsHeaders = (req: Request) => {
  const requestOrigin = req.headers.get('origin') || '';
  let allowedOrigin = '';
  if (ALLOWED_ORIGIN) {
    try {
      const configuredOrigin = new URL(ALLOWED_ORIGIN).origin;
      if (requestOrigin === configuredOrigin) allowedOrigin = configuredOrigin;
    } catch {
      // Invalid configuration denies browser origins.
    }
  }
  return {
    ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};

const jsonResponse = (body: unknown, status: number, headers: HeadersInit) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json' },
  });

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

const timingSafeEqualHex = (a: string, b: string): boolean => {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

interface VerifiedTelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
}

const verifyTelegramInitData = async (initData: string, botToken: string) => {
  if (!initData || initData.length > MAX_INIT_DATA_LENGTH) {
    return { ok: false as const, error: 'Telegram initData hajmi noto‘g‘ri.' };
  }
  const params = new URLSearchParams(initData);
  const seenKeys = new Set<string>();
  for (const key of params.keys()) {
    if (seenKeys.has(key)) return { ok: false as const, error: 'Telegram initData takroriy maydonni o‘z ichiga oladi.' };
    seenKeys.add(key);
  }

  const receivedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(receivedHash)) {
    return { ok: false as const, error: 'Telegram initData imzo formati noto‘g‘ri.' };
  }
  const authDate = Number(params.get('auth_date'));
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isInteger(authDate) || authDate <= 0 ||
    nowSec - authDate > MAX_AUTH_AGE_SECONDS ||
    authDate - nowSec > MAX_FUTURE_SKEW_SECONDS
  ) {
    return { ok: false as const, error: 'Telegram initData muddati tugagan yoki noto‘g‘ri.' };
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') pairs.push(`${key}=${value}`);
  });
  pairs.sort();
  const dataCheckString = pairs.join('\n');
  const encoder = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw', encoder.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const secretKey = await crypto.subtle.sign('HMAC', webAppKey, encoder.encode(botToken));
  const checkKey = await crypto.subtle.importKey(
    'raw', secretKey, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const expectedHash = toHex(
    await crypto.subtle.sign('HMAC', checkKey, encoder.encode(dataCheckString))
  );
  if (!timingSafeEqualHex(expectedHash, receivedHash)) {
    return { ok: false as const, error: 'Telegram initData imzosi tasdiqlanmadi.' };
  }

  const rawUser = params.get('user');
  if (!rawUser) return { ok: false as const, error: 'Telegram foydalanuvchi maʼlumoti topilmadi.' };
  let parsedUser: Partial<VerifiedTelegramUser>;
  try {
    parsedUser = JSON.parse(rawUser) as Partial<VerifiedTelegramUser>;
  } catch {
    return { ok: false as const, error: 'Telegram foydalanuvchi maʼlumoti noto‘g‘ri.' };
  }
  if (!Number.isSafeInteger(parsedUser.id) || !parsedUser.id || parsedUser.id <= 0) {
    return { ok: false as const, error: 'Telegram user ID noto‘g‘ri.' };
  }
  return {
    ok: true as const,
    user: {
      id: parsedUser.id,
      first_name: typeof parsedUser.first_name === 'string' ? parsedUser.first_name : '',
      last_name: typeof parsedUser.last_name === 'string' ? parsedUser.last_name : undefined,
      username: typeof parsedUser.username === 'string' ? parsedUser.username : undefined,
    },
  };
};

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, corsHeaders);
  }
  if (!BOT_TOKEN || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    return jsonResponse({ ok: false, error: 'Server configuration incomplete' }, 500, corsHeaders);
  }
  const body = await req.json().catch(() => null);
  const initData = typeof body?.initData === 'string' ? body.initData.trim() : '';
  if (!initData) return jsonResponse({ ok: false, error: 'initData is required' }, 400, corsHeaders);

  let verified: Awaited<ReturnType<typeof verifyTelegramInitData>>;
  try {
    verified = await verifyTelegramInitData(initData, BOT_TOKEN);
  } catch {
    return jsonResponse({ ok: false, error: 'Telegram initData tekshiruvi bajarilmadi.' }, 401, corsHeaders);
  }
  if (!verified.ok) return jsonResponse({ ok: false, error: verified.error }, 401, corsHeaders);

  const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: identityRow, error } = await supabaseAdmin
    .from('telegram_bot_identities')
    .select('phone_shared_at, linked_auth_user_id')
    .eq('telegram_user_id', verified.user.id)
    .maybeSingle();
  if (error) {
    return jsonResponse({ ok: false, error: 'Telegram identity maʼlumotini o‘qib bo‘lmadi.' }, 500, corsHeaders);
  }

  // No synthetic Auth user, magic link, automatic phone/name matching, or admin grant.
  // An RLS-compatible customer session still requires a reviewed OIDC/JWKS or BFF design.
  return jsonResponse({
    ok: true,
    telegramUser: {
      id: verified.user.id,
      firstName: verified.user.first_name,
      lastName: verified.user.last_name || null,
      username: verified.user.username ? `@${verified.user.username}` : null,
    },
    phoneShared: Boolean(identityRow?.phone_shared_at),
    hasExplicitAccountLink: Boolean(identityRow?.linked_auth_user_id),
    sessionBridgeConfigured: false,
  }, 200, corsHeaders);
});
