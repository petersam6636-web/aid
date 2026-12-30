-- Optional additive PostgreSQL indexes to accelerate BuzAid Fast Search & AI Search.
-- Safe to run multiple times (all statements use IF NOT EXISTS).
-- Does not alter tables, columns, or existing RLS policies.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Fast directory browse ordering & category filtering
CREATE INDEX IF NOT EXISTS idx_project_created_at_desc
  ON public.project (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_project_category
  ON public.project (category);

-- Trigram GIN indexes for fast case-insensitive partial ILIKE matching
CREATE INDEX IF NOT EXISTS idx_project_business_name_trgm
  ON public.project USING gin (business_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_project_category_trgm
  ON public.project USING gin (category gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_project_description_trgm
  ON public.project USING gin (description gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_project_location_trgm
  ON public.project USING gin (
    (
      coalesce(city, '') || ' ' ||
      coalesce(town, '') || ' ' ||
      coalesce(village, '') || ' ' ||
      coalesce(suburb, '')
    ) gin_trgm_ops
  );

-- Services & sub-services lookup and partial matching
CREATE INDEX IF NOT EXISTS idx_services_project_id
  ON public.services (project_id);

CREATE INDEX IF NOT EXISTS idx_services_name_trgm
  ON public.services USING gin (service_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_services_category_trgm
  ON public.services USING gin (category gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_service_sub_service_id
  ON public.service_sub (service_id);

CREATE INDEX IF NOT EXISTS idx_service_sub_name_trgm
  ON public.service_sub USING gin (name gin_trgm_ops);

-- Partial index for active waiting queue counts (ignores served/cancelled history)
CREATE INDEX IF NOT EXISTS idx_service_queues_active_waiting
  ON public.service_queues (project_id, service_id)
  WHERE served = false AND cancelled = false;
