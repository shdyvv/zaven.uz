import { isSupabaseConfigured, supabase } from './supabase';

const TELEGRAM_SESSION_STORAGE_KEY = 'zaven_telegram_session_v1';

export interface TelegramWebAppObject {
  initData: string;
  colorScheme?: 'light' | 'dark';
  ready: () => void;
  expand: () => void;
}

export interface StoredTelegramSession {
  token: string;
  expiresAt: string;
  telegramUserId: number;
  photoUrl?: string | null;
}

export interface VerifiedTelegramMiniAppState {
  ok: boolean;
  sessionBridgeConfigured?: boolean;
  sessionToken?: string;
  expiresAt?: string;
  telegramUser?: {
    id: number;
    firstName: string;
    lastName: string | null;
    username: string | null;
    photoUrl?: string | null;
  };
  phoneShared?: boolean;
  hasExplicitAccountLink?: boolean;
  customer?: Record<string, unknown>;
  orders?: Record<string, unknown>[];
  error?: string;
}

export interface TelegramAccountResponse {
  ok: boolean;
  customer?: Record<string, unknown>;
  orders?: Record<string, unknown>[];
  error?: string;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebAppObject };
  }
}

export const getTelegramInitData = (): string => {
  if (typeof window === 'undefined') return '';
  return window.Telegram?.WebApp?.initData?.trim() || '';
};

/** Reads an untrusted ID only to discard a cached session for a different Telegram account. */
export const getTelegramInitDataUserId = (): number | null => {
  const initData = getTelegramInitData();
  if (!initData) return null;
  try {
    const rawUser = new URLSearchParams(initData).get('user');
    if (!rawUser) return null;
    const user = JSON.parse(rawUser) as { id?: unknown };
    return Number.isSafeInteger(user.id) && Number(user.id) > 0
      ? Number(user.id)
      : null;
  } catch {
    return null;
  }
};

export const isTelegramMiniApp = (): boolean => Boolean(getTelegramInitData());

export const getPublicTelegramBotUrl = (): string => {
  const envUrl = (import.meta.env.VITE_TELEGRAM_BOT_URL as string | undefined)?.trim();
  if (envUrl && /^https:\/\/t\.me\/[A-Za-z0-9_]{3,}/i.test(envUrl)) return envUrl;
  return '';
};

export const initTelegramMiniAppUi = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
  } catch {
    // The app can also run in a regular browser.
  }
};

export const getStoredTelegramSession = (): StoredTelegramSession | null => {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TELEGRAM_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTelegramSession>;
    if (
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.expiresAt !== 'string' ||
      !Number.isSafeInteger(parsed.telegramUserId)
    ) {
      return null;
    }
    const expMs = new Date(parsed.expiresAt).getTime();
    if (!Number.isFinite(expMs) || expMs <= Date.now() + 15_000) {
      window.sessionStorage.removeItem(TELEGRAM_SESSION_STORAGE_KEY);
      return null;
    }
    return parsed as StoredTelegramSession;
  } catch {
    return null;
  }
};

export const saveTelegramSession = (session: StoredTelegramSession): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      TELEGRAM_SESSION_STORAGE_KEY,
      JSON.stringify(session)
    );
  } catch {
    // Session remains usable in memory for the current view if storage is restricted.
  }
};

export const clearTelegramSession = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(TELEGRAM_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup errors.
  }
};

/** Verifies Telegram's signed initData on the trusted Edge Function. */
export const verifyTelegramMiniAppInitData =
  async (): Promise<VerifiedTelegramMiniAppState> => {
    const initData = getTelegramInitData();
    if (!initData) {
      return { ok: false, error: 'Telegram Mini App initData mavjud emas.' };
    }
    if (!isSupabaseConfigured || !supabase) {
      return { ok: false, error: 'Supabase ulanmagan.' };
    }
    initTelegramMiniAppUi();
    try {
      const { data, error } = await supabase.functions.invoke(
        'telegram-miniapp-verify',
        { body: { initData } }
      );
      if (error || !data?.ok) {
        return {
          ok: false,
          error:
            (typeof data?.error === 'string' && data.error) ||
            error?.message ||
            'Telegram imzosi serverda tasdiqlanmadi.',
        };
      }
      const result = data as VerifiedTelegramMiniAppState;
      if (
        result.sessionToken &&
        result.expiresAt &&
        result.telegramUser?.id
      ) {
        saveTelegramSession({
          token: result.sessionToken,
          expiresAt: result.expiresAt,
          telegramUserId: result.telegramUser.id,
          photoUrl: result.telegramUser.photoUrl || null,
        });
      }
      return result;
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Telegram tekshiruvida tarmoq xatoligi yuz berdi.',
      };
    }
  };

export const fetchTelegramMiniAppAccount = async (
  sessionToken: string
): Promise<TelegramAccountResponse> => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase ulanmagan.' };
  }
  try {
    const { data, error } = await supabase.functions.invoke(
      'telegram-miniapp-account',
      {
        body: { action: 'get_account' },
        headers: { 'x-telegram-session': sessionToken },
      }
    );
    if (error || !data?.ok) {
      return {
        ok: false,
        error:
          (typeof data?.error === 'string' && data.error) ||
          error?.message ||
          'Telegram hisob maʼlumotlarini yuklab bo‘lmadi.',
      };
    }
    return data as TelegramAccountResponse;
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Telegram hisobini yuklashda tarmoq xatoligi yuz berdi.',
    };
  }
};

export const updateTelegramMiniAppProfile = async (
  sessionToken: string,
  updates: Record<string, unknown>
): Promise<TelegramAccountResponse> => {
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: 'Supabase ulanmagan.' };
  }
  try {
    const { data, error } = await supabase.functions.invoke(
      'telegram-miniapp-account',
      {
        body: { action: 'update_profile', updates },
        headers: { 'x-telegram-session': sessionToken },
      }
    );
    if (error || !data?.ok) {
      return {
        ok: false,
        error:
          (typeof data?.error === 'string' && data.error) ||
          error?.message ||
          'Profil maʼlumotlarini saqlab bo‘lmadi.',
      };
    }
    return data as TelegramAccountResponse;
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Profilni saqlashda tarmoq xatoligi yuz berdi.',
    };
  }
};
