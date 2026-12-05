import { isSupabaseConfigured, supabase } from './supabase';

export interface TelegramWebAppObject {
  initData: string;
  colorScheme?: 'light' | 'dark';
  ready: () => void;
  expand: () => void;
}

export interface VerifiedTelegramMiniAppState {
  ok: boolean;
  telegramUser?: {
    id: number;
    firstName: string;
    lastName: string | null;
    username: string | null;
  };
  phoneShared?: boolean;
  hasExplicitAccountLink?: boolean;
  sessionBridgeConfigured?: boolean;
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

export const isTelegramMiniApp = (): boolean => Boolean(getTelegramInitData());

export const initTelegramMiniAppUi = (): void => {
  if (typeof window === 'undefined') return;
  try {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
  } catch {
    // The app can also run in a regular browser.
  }
};

/** Verifies Telegram's signed initData on the trusted Edge Function. */
export const verifyTelegramMiniAppInitData = async (): Promise<VerifiedTelegramMiniAppState> => {
  const initData = getTelegramInitData();
  if (!initData) return { ok: false, error: 'Telegram Mini App initData mavjud emas.' };
  if (!isSupabaseConfigured || !supabase) return { ok: false, error: 'Supabase ulanmagan.' };
  initTelegramMiniAppUi();
  try {
    const { data, error } = await supabase.functions.invoke('telegram-miniapp-verify', {
      body: { initData },
    });
    if (error || !data?.ok) {
      return {
        ok: false,
        error:
          (typeof data?.error === 'string' && data.error) ||
          error?.message ||
          'Telegram imzosi serverda tasdiqlanmadi.',
      };
    }
    return data as VerifiedTelegramMiniAppState;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Telegram tekshiruvida tarmoq xatoligi yuz berdi.',
    };
  }
};
