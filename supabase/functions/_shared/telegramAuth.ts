// Mini App initData is created when the app opens. A longer window lets an
// already-open app recover after the user shares their phone in the bot.
const MAX_AUTH_AGE_SECONDS = 3600;
const MAX_FUTURE_SKEW_SECONDS = 60;
const MAX_INIT_DATA_LENGTH = 16_384;
const SESSION_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const MAX_SESSION_TOKEN_LENGTH = 4096;
const SESSION_TOKEN_PREFIX = 'tgapp.v1.';
const SESSION_AUDIENCE = 'zaven-telegram-customer';
const SESSION_ROLE = 'telegram_customer';

export interface VerifiedTelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

export interface VerifiedTelegramSession {
  telegramUserId: number;
  customerId: string;
  iat: number;
  exp: number;
  aud: typeof SESSION_AUDIENCE;
  role: typeof SESSION_ROLE;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const fromBase64Url = (value: string): Uint8Array => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

export const timingSafeEqualString = (a: string, b: string): boolean => {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
};

/** Accept only Uzbekistan numbers in E.164 form (+998 followed by 9 digits). */
export const normalizeUzbekPhoneE164 = (raw: string | null | undefined): string | null => {
  const digits = String(raw || '').replace(/\D/g, '');
  return /^998\d{9}$/.test(digits) ? `+${digits}` : null;
};

export const formatUzbekPhoneFromE164 = (raw: string | null | undefined): string => {
  const normalized = normalizeUzbekPhoneE164(raw);
  if (!normalized) return '';
  const digits = normalized.slice(1);
  return `+998 ${digits.slice(3, 5)} ${digits.slice(5, 8)}-${digits.slice(8, 10)}-${digits.slice(10, 12)}`;
};

export const normalizeHttpsOrigin = (value: string): string => {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'https:' ? parsed.origin : '';
  } catch {
    return '';
  }
};

export const getTelegramCorsHeaders = (
  req: Request,
  configuredMiniAppUrl: string,
  extraAllowedOrigins = ''
): Record<string, string> => {
  const requestOrigin = (req.headers.get('origin') || '').trim();
  const allowedOrigins = new Set<string>();
  const primaryOrigin = normalizeHttpsOrigin(configuredMiniAppUrl);
  if (primaryOrigin) allowedOrigins.add(primaryOrigin);
  for (const candidate of extraAllowedOrigins.split(',')) {
    const normalized = normalizeHttpsOrigin(candidate);
    if (normalized) allowedOrigins.add(normalized);
  }
  const allowedOrigin = requestOrigin && allowedOrigins.has(requestOrigin) ? requestOrigin : '';
  return {
    ...(allowedOrigin ? { 'Access-Control-Allow-Origin': allowedOrigin } : {}),
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-telegram-session',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
};

export const verifyTelegramInitData = async (
  initData: string,
  botToken: string
): Promise<
  | { ok: true; user: VerifiedTelegramUser; authDate: number }
  | { ok: false; error: string }
> => {
  if (!initData || initData.length > MAX_INIT_DATA_LENGTH) {
    return { ok: false, error: 'Telegram initData hajmi noto‘g‘ri.' };
  }

  const params = new URLSearchParams(initData);
  const seenKeys = new Set<string>();
  for (const key of params.keys()) {
    if (seenKeys.has(key)) {
      return {
        ok: false,
        error: 'Telegram initData takroriy maydonni o‘z ichiga oladi.',
      };
    }
    seenKeys.add(key);
  }

  const receivedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(receivedHash)) {
    return { ok: false, error: 'Telegram initData imzo formati noto‘g‘ri.' };
  }

  const authDate = Number(params.get('auth_date'));
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    !Number.isInteger(authDate) ||
    authDate <= 0 ||
    nowSec - authDate > MAX_AUTH_AGE_SECONDS ||
    authDate - nowSec > MAX_FUTURE_SKEW_SECONDS
  ) {
    return {
      ok: false,
      error: 'Telegram initData muddati tugagan yoki noto‘g‘ri.',
    };
  }

  const pairs: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') pairs.push(`${key}=${value}`);
  });
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  const webAppKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretKey = await crypto.subtle.sign(
    'HMAC',
    webAppKey,
    encoder.encode(botToken)
  );
  const checkKey = await crypto.subtle.importKey(
    'raw',
    secretKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const expectedHash = toHex(
    await crypto.subtle.sign('HMAC', checkKey, encoder.encode(dataCheckString))
  );

  if (!timingSafeEqualString(expectedHash, receivedHash)) {
    return { ok: false, error: 'Telegram initData imzosi tasdiqlanmadi.' };
  }

  const rawUser = params.get('user');
  if (!rawUser) {
    return { ok: false, error: 'Telegram foydalanuvchi maʼlumoti topilmadi.' };
  }

  let parsedUser: Partial<VerifiedTelegramUser>;
  try {
    parsedUser = JSON.parse(rawUser) as Partial<VerifiedTelegramUser>;
  } catch {
    return { ok: false, error: 'Telegram foydalanuvchi maʼlumoti noto‘g‘ri.' };
  }

  if (
    !Number.isSafeInteger(parsedUser.id) ||
    !parsedUser.id ||
    parsedUser.id <= 0
  ) {
    return { ok: false, error: 'Telegram user ID noto‘g‘ri.' };
  }

  return {
    ok: true,
    authDate,
    user: {
      id: parsedUser.id,
      first_name:
        typeof parsedUser.first_name === 'string'
          ? parsedUser.first_name.trim()
          : '',
      last_name:
        typeof parsedUser.last_name === 'string' && parsedUser.last_name.trim()
          ? parsedUser.last_name.trim()
          : undefined,
      username:
        typeof parsedUser.username === 'string' && parsedUser.username.trim()
          ? parsedUser.username.trim()
          : undefined,
      photo_url:
        typeof parsedUser.photo_url === 'string' && parsedUser.photo_url.length <= 2048
          ? parsedUser.photo_url
          : undefined,
    },
  };
};

const signSessionPayload = async (
  encodedPayload: string,
  sessionSecret: string
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(sessionSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${SESSION_TOKEN_PREFIX}${encodedPayload}`)
  );
  return toBase64Url(new Uint8Array(sig));
};

export const issueTelegramSessionToken = async (
  telegramUserId: number,
  customerId: string,
  sessionSecret: string
): Promise<{ token: string; expiresAt: string }> => {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + SESSION_TTL_SECONDS;
  const payload: VerifiedTelegramSession = {
    telegramUserId,
    customerId,
    iat: nowSec,
    exp,
    aud: SESSION_AUDIENCE,
    role: SESSION_ROLE,
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const signature = await signSessionPayload(encodedPayload, sessionSecret);
  return {
    token: `${SESSION_TOKEN_PREFIX}${encodedPayload}.${signature}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
};

export const verifyTelegramSessionToken = async (
  token: string,
  sessionSecret: string
): Promise<
  | { ok: true; session: VerifiedTelegramSession }
  | { ok: false; error: string }
> => {
  if (!token || token.length > MAX_SESSION_TOKEN_LENGTH || !token.startsWith(SESSION_TOKEN_PREFIX) || !sessionSecret) {
    return { ok: false, error: 'Telegram sessiya tokeni noto‘g‘ri.' };
  }
  const rest = token.slice(SESSION_TOKEN_PREFIX.length);
  const parts = rest.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, error: 'Telegram sessiya tokeni formati noto‘g‘ri.' };
  }

  const [encodedPayload, receivedSig] = parts;
  const expectedSig = await signSessionPayload(encodedPayload, sessionSecret);
  if (!timingSafeEqualString(expectedSig, receivedSig)) {
    return { ok: false, error: 'Telegram sessiya imzosi tasdiqlanmadi.' };
  }

  let payload: Partial<VerifiedTelegramSession>;
  try {
    payload = JSON.parse(
      decoder.decode(fromBase64Url(encodedPayload))
    ) as Partial<VerifiedTelegramSession>;
  } catch {
    return { ok: false, error: 'Telegram sessiya maʼlumoti buzilgan.' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (
    payload.aud !== SESSION_AUDIENCE ||
    payload.role !== SESSION_ROLE ||
    !Number.isSafeInteger(payload.telegramUserId) ||
    !payload.telegramUserId ||
    payload.telegramUserId <= 0 ||
    typeof payload.customerId !== 'string' ||
    !payload.customerId.trim() ||
    !Number.isInteger(payload.iat) ||
    (payload.iat as number) <= 0 ||
    (payload.iat as number) > nowSec + MAX_FUTURE_SKEW_SECONDS ||
    !Number.isInteger(payload.exp) ||
    (payload.exp as number) <= nowSec ||
    (payload.exp as number) - (payload.iat as number) > SESSION_TTL_SECONDS
  ) {
    return { ok: false, error: 'Telegram sessiya muddati tugagan. Ilovani qayta oching.' };
  }

  return { ok: true, session: payload as VerifiedTelegramSession };
};

export const CUSTOMER_ORDER_SELECT_COLUMNS = [
  'id',
  'order_number',
  'customer_id',
  'telegram_user_id',
  'customer_name',
  'customer_phone',
  'customer_email',
  'customer_telegram',
  'region',
  'district',
  'address',
  'customer_note',
  'items',
  'subtotal',
  'discount_amount',
  'coupon_code',
  'delivery_fee',
  'total_amount',
  'payment_method_id',
  'payment_method_label',
  'payment_receipt_path',
  'payment_receipt_filename',
  'payment_receipt_mime',
  'payment_receipt_size',
  'payment_verification_status',
  'payment_review_note',
  'status',
  'is_deleted',
  'created_at',
  'updated_at',
].join(',');
