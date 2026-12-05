-- Store Telegram identity and the user's explicit contact-sharing consent.
-- This table is private to trusted server functions and does not grant store access.
CREATE TABLE IF NOT EXISTS public.telegram_bot_identities (
  telegram_user_id BIGINT PRIMARY KEY,
  first_name TEXT NOT NULL DEFAULT '',
  last_name TEXT,
  username TEXT,
  phone_e164 TEXT,
  phone_shared_at TIMESTAMPTZ,
  linked_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  linked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS telegram_bot_identities_linked_auth_uidx
  ON public.telegram_bot_identities (linked_auth_user_id)
  WHERE linked_auth_user_id IS NOT NULL;

ALTER TABLE public.telegram_bot_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.telegram_bot_identities FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.telegram_bot_identities TO service_role;

COMMENT ON TABLE public.telegram_bot_identities IS
  'Private Telegram identity/contact-consent records. Never grants admin access and never auto-links by phone or name.';
