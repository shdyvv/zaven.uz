import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  getConfiguredOwnerEmail,
  isDevDemoAuthAllowed,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';

export type AuthMode = 'supabase' | 'dev_demo' | 'unauthenticated';
type OwnerVerificationResult =
  | { allowed: true }
  | {
      allowed: false;
      reason: 'not_allowlisted' | 'email_not_verified' | 'check_failed';
      detail?: string;
    };

type OwnerAuthIdentity = {
  id?: string;
  email?: string;
  email_confirmed_at?: string | null;
};

const ownerVerificationError = (
  reason: 'not_allowlisted' | 'email_not_verified' | 'check_failed',
  detail?: string
) =>
  reason === 'check_failed'
    ? `Doʻkon egasi ruxsati tekshirilmadi. Supabase sozlamasi yoki is_store_owner tekshiruvini tekshiring.${detail ? ` (${detail})` : ''}`
    : reason === 'email_not_verified'
      ? 'Admin panelga kirish uchun Supabase Auth emailingiz tasdiqlangan boʻlishi kerak.'
      : 'Tasdiqlangan Supabase Auth emailingiz owner_allowlist jadvaliga kiritilmagan.';

interface OwnerAuthContextType {
  isOwnerAuthenticated: boolean;
  isLoadingAuth: boolean;
  ownerEmail: string | null;
  authMode: AuthMode;
  authError: string | null;
  isSupabaseReady: boolean;
  isDevPreviewAllowed: boolean;
  signInWithSupabase: (email: string, password: string) => Promise<boolean>;
  signInDevPreviewOwner: (emailInput?: string) => boolean;
  signOutOwner: () => Promise<void>;
}

const DEV_SESSION_STORAGE_KEY = 'zaven_dev_owner_session_v1';
const OWNER_AUTH_REQUEST_TIMEOUT_MS = 10_000;

const withTimeout = <T,>(
  request: PromiseLike<T>,
  timeoutMs = OWNER_AUTH_REQUEST_TIMEOUT_MS
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error('Owner huquqini tekshirish vaqti tugadi.'));
    }, timeoutMs);

    Promise.resolve(request).then(
      (value) => {
        window.clearTimeout(timeoutId);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timeoutId);
        reject(error);
      }
    );
  });

const OwnerAuthContext = createContext<OwnerAuthContextType | undefined>(
  undefined
);

export const OwnerAuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isOwnerAuthenticated, setIsOwnerAuthenticated] =
    useState<boolean>(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [ownerEmail, setOwnerEmail] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>('unauthenticated');
  const [authError, setAuthError] = useState<string | null>(null);
  const verificationSequenceRef = useRef(0);
  const manualSignInInFlightRef = useRef(false);
  const pendingVerifyTimerRef = useRef<number | null>(null);

  const allowedOwnerEmail = getConfiguredOwnerEmail();

  // Verify whether a signed-in Supabase user is the allowlisted single owner
  const verifySupabaseOwner = async (
    user: OwnerAuthIdentity
  ): Promise<OwnerVerificationResult> => {
    if (!user.id || !user.email || !supabase) {
      return { allowed: false, reason: 'check_failed' };
    }
    if (!user.email_confirmed_at) {
      return { allowed: false, reason: 'email_not_verified' };
    }
    // Match the database's RLS predicate instead of treating the frontend
    // owner-email setting as proof of database authorization. This also keeps
    // a stale frontend setting from blocking the database-authorized owner.
    try {
      const { data, error } = await withTimeout(
        supabase.rpc('is_store_owner')
      );
      if (error) {
        const detail = error.code
          ? `Supabase xato kodi: ${error.code}`
          : undefined;
        return { allowed: false, reason: 'check_failed', detail };
      }
      return data === true
        ? { allowed: true }
        : { allowed: false, reason: 'not_allowlisted' };
    } catch (error) {
      const detail =
        error instanceof Error
          ? error.message === 'Owner huquqini tekshirish vaqti tugadi.'
            ? 'Supabase tekshiruvi 10 soniyada javob bermadi'
            : error.name
          : undefined;
      return { allowed: false, reason: 'check_failed', detail };
    }
  };

  useEffect(() => {
    let isMounted = true;

    const verifySession = async (user: OwnerAuthIdentity) => {
      const sequence = ++verificationSequenceRef.current;
      const verification = await verifySupabaseOwner(user);
      if (!isMounted || sequence !== verificationSequenceRef.current) return;

      const verifiedEmail = user.email?.trim().toLowerCase() || null;
      setIsOwnerAuthenticated(verification.allowed);
      setOwnerEmail(verification.allowed ? verifiedEmail : null);
      setAuthMode(verification.allowed ? 'supabase' : 'unauthenticated');
      setAuthError(
        verification.allowed
          ? null
          : ownerVerificationError(verification.reason, verification.detail)
      );
      setIsLoadingAuth(false);
    };

    const initAuth = async () => {
      setIsLoadingAuth(true);

      // Priority 1: Real Supabase Auth session
      if (isSupabaseConfigured && supabase) {
        try {
          const {
            data: { session },
          } = await withTimeout(supabase.auth.getSession());

          if (session?.user?.email) {
            await verifySession(session.user);
            return;
          }
        } catch {
          if (isMounted) {
            setIsOwnerAuthenticated(false);
            setOwnerEmail(null);
            setAuthMode('unauthenticated');
            setAuthError(ownerVerificationError('check_failed'));
            setIsLoadingAuth(false);
          }
          return;
        }
      }

      // Priority 2: Local Dev-Only Preview Session (Strictly disabled in production builds)
      if (isDevDemoAuthAllowed) {
        try {
          const savedDevEmail = sessionStorage.getItem(DEV_SESSION_STORAGE_KEY);
          if (savedDevEmail && isMounted) {
            setIsOwnerAuthenticated(true);
            setOwnerEmail(savedDevEmail);
            setAuthMode('dev_demo');
            setIsLoadingAuth(false);
            return;
          }
        } catch {
          // Ignore storage error
        }
      }

      if (isMounted) {
        setIsOwnerAuthenticated(false);
        setOwnerEmail(null);
        setAuthMode('unauthenticated');
        setIsLoadingAuth(false);
      }
    };

    initAuth();

    // Subscribe to Supabase Auth state changes
    const configuredSupabase = supabase;
    if (isSupabaseConfigured && configuredSupabase) {
      const {
        data: { subscription },
      } = configuredSupabase.auth.onAuthStateChange((event, session) => {
        // initAuth() owns the initial getSession()/owner RPC sequence.
        if (event === 'INITIAL_SESSION') return;
        if (pendingVerifyTimerRef.current !== null) {
          window.clearTimeout(pendingVerifyTimerRef.current);
          pendingVerifyTimerRef.current = null;
        }
        const user = session?.user;
        if (user?.email) {
          // signInWithSupabase performs the authoritative allowlist check for
          // the interactive login. Avoid starting a competing RPC here.
          if (manualSignInInFlightRef.current) return;
          setIsLoadingAuth(true);
          // Supabase auth callbacks must return synchronously; defer the RPC
          // until after its internal lock has been released.
          pendingVerifyTimerRef.current = window.setTimeout(() => {
            pendingVerifyTimerRef.current = null;
            void verifySession(user);
          }, 0);
        } else {
          verificationSequenceRef.current += 1;
          setIsOwnerAuthenticated(false);
          setOwnerEmail(null);
          setAuthMode('unauthenticated');
          setAuthError(null);
          setIsLoadingAuth(false);
        }
      });

      return () => {
        isMounted = false;
        if (pendingVerifyTimerRef.current !== null) {
          window.clearTimeout(pendingVerifyTimerRef.current);
          pendingVerifyTimerRef.current = null;
        }
        subscription.unsubscribe();
      };
    }

    return () => {
      isMounted = false;
      if (pendingVerifyTimerRef.current !== null) {
        window.clearTimeout(pendingVerifyTimerRef.current);
        pendingVerifyTimerRef.current = null;
      }
    };
  }, []);

  const signInWithSupabase = async (
    email: string,
    password: string
  ): Promise<boolean> => {
    setAuthError(null);

    if (!isSupabaseConfigured || !supabase) {
      setAuthError(
        'Supabase ulanmagan. .env.local faylida VITE_SUPABASE_URL va VITE_SUPABASE_ANON_KEY qiymatlarini kiriting.'
      );
      return false;
    }

    const cleanEmail = email.trim().toLowerCase();
    verificationSequenceRef.current += 1;
    if (pendingVerifyTimerRef.current !== null) {
      window.clearTimeout(pendingVerifyTimerRef.current);
      pendingVerifyTimerRef.current = null;
    }
    manualSignInInFlightRef.current = true;
    setIsLoadingAuth(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data.session || !data.user?.email) {
        setAuthError(
          error?.message ||
            'Login yoki parol notoʻgʻri. Iltimos, qaytadan tekshiring.'
        );
        return false;
      }

      const verification = await verifySupabaseOwner(data.user);
      if (!verification.allowed) {
        // A rejected admin identity must not remain as an authenticated
        // customer session in the shared storefront Supabase client.
        await supabase.auth.signOut().catch(() => undefined);
        setIsOwnerAuthenticated(false);
        setOwnerEmail(null);
        setAuthMode('unauthenticated');
        setAuthError(
          ownerVerificationError(verification.reason, verification.detail)
        );
        return false;
      }

      setIsOwnerAuthenticated(true);
      setOwnerEmail(data.user.email.trim().toLowerCase());
      setAuthMode('supabase');
      setAuthError(null);
      return true;
    } catch {
      setAuthError(ownerVerificationError('check_failed'));
      return false;
    } finally {
      manualSignInInFlightRef.current = false;
      setIsLoadingAuth(false);
    }
  };

  const signInDevPreviewOwner = (emailInput?: string): boolean => {
    setAuthError(null);
    if (!isDevDemoAuthAllowed) {
      setAuthError(
        'Production muhitida demo kirish oʻchirilgan. Haqiqiy Supabase Owner hisobi talab qilinadi.'
      );
      return false;
    }

    const previewEmail =
      emailInput?.trim() || allowedOwnerEmail || 'owner@zaven.uz (Dev Preview)';
    try {
      sessionStorage.setItem(DEV_SESSION_STORAGE_KEY, previewEmail);
    } catch {
      // Ignore storage error
    }
    setIsOwnerAuthenticated(true);
    setOwnerEmail(previewEmail);
    setAuthMode('dev_demo');
    return true;
  };

  const signOutOwner = async (): Promise<void> => {
    try {
      sessionStorage.removeItem(DEV_SESSION_STORAGE_KEY);
    } catch {
      // Ignore
    }
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setIsOwnerAuthenticated(false);
    setOwnerEmail(null);
    setAuthMode('unauthenticated');
    setAuthError(null);
  };

  return (
    <OwnerAuthContext.Provider
      value={{
        isOwnerAuthenticated,
        isLoadingAuth,
        ownerEmail,
        authMode,
        authError,
        isSupabaseReady: isSupabaseConfigured,
        isDevPreviewAllowed: isDevDemoAuthAllowed,
        signInWithSupabase,
        signInDevPreviewOwner,
        signOutOwner,
      }}
    >
      {children}
    </OwnerAuthContext.Provider>
  );
};

export const useOwnerAuth = (): OwnerAuthContextType => {
  const context = useContext(OwnerAuthContext);
  if (!context) {
    throw new Error('useOwnerAuth must be used within an OwnerAuthProvider');
  }
  return context;
};
