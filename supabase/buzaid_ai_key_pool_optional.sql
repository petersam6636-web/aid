-- Optional Supabase migration for multi-instance GERMINI key pool status coordination.
-- Stores ONLY safe operational metadata (slot ID, status, cooldown timestamp, counters, avg latency).
-- NEVER stores API key values, prefixes, hashes, customer info, or prompts.
-- BuzAid works immediately WITHOUT running this migration (using fast in-memory caching).

CREATE TABLE IF NOT EXISTS public.ai_key_pool_status (
  key_id text PRIMARY KEY CHECK (
    key_id IN ('KEY 1', 'KEY 2', 'KEY 3', 'KEY 4', 'KEY 5', 'KEY 6', 'KEY 7')
  ),
  status text NOT NULL DEFAULT 'healthy' CHECK (
    status IN ('healthy', 'cooldown', 'recovering', 'missing')
  ),
  cooldown_until timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_failure_category text,
  success_count bigint NOT NULL DEFAULT 0,
  failure_count bigint NOT NULL DEFAULT 0,
  rate_limit_count bigint NOT NULL DEFAULT 0,
  quota_count bigint NOT NULL DEFAULT 0,
  avg_latency_ms integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Strictly lock down to server-side service-role access only.
-- Customers and authenticated/anon browsers must never read or mutate pool status.
ALTER TABLE public.ai_key_pool_status ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ai_key_pool_status FROM anon, authenticated;
