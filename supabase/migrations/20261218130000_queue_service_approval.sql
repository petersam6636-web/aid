CREATE TABLE public.queue_service_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id UUID NOT NULL REFERENCES public.service_queues(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.project(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX queue_service_requests_one_pending_per_queue
  ON public.queue_service_requests (queue_id)
  WHERE status = 'pending';

CREATE INDEX queue_service_requests_customer_status_idx
  ON public.queue_service_requests (customer_id, status, created_at DESC);

CREATE INDEX queue_service_requests_project_status_idx
  ON public.queue_service_requests (project_id, status, created_at DESC);

ALTER TABLE public.queue_service_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.queue_service_requests FROM anon, authenticated;
GRANT SELECT ON public.queue_service_requests TO authenticated;
GRANT ALL ON public.queue_service_requests TO service_role;

CREATE POLICY "Queue participants can read service requests"
  ON public.queue_service_requests
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR owner_id = auth.uid());

CREATE OR REPLACE FUNCTION public.complete_queue_service_request(
  p_request_id UUID,
  p_customer_id UUID,
  p_approved BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  request_row public.queue_service_requests%ROWTYPE;
  changed_rows INTEGER;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'This operation is not authorized.';
  END IF;

  SELECT *
  INTO request_row
  FROM public.queue_service_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND
    OR request_row.customer_id <> p_customer_id
    OR request_row.status <> 'pending'
  THEN
    RAISE EXCEPTION 'The service request is no longer available.';
  END IF;

  IF p_approved THEN
    UPDATE public.service_queues
    SET served = TRUE,
        served_at = now()
    WHERE id = request_row.queue_id
      AND user_id = request_row.customer_id
      AND project_id = request_row.project_id
      AND served = FALSE
      AND cancelled = FALSE;

    GET DIAGNOSTICS changed_rows = ROW_COUNT;
    IF changed_rows <> 1 THEN
      RAISE EXCEPTION 'This queue entry can no longer be served.';
    END IF;
  END IF;

  UPDATE public.queue_service_requests
  SET status = CASE WHEN p_approved THEN 'approved' ELSE 'declined' END,
      responded_at = now()
  WHERE id = request_row.id;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_queue_service_request(UUID, UUID, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_queue_service_request(UUID, UUID, BOOLEAN)
  TO service_role;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication
    WHERE pubname = 'supabase_realtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'queue_service_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime
      ADD TABLE public.queue_service_requests;
  END IF;
END;
$$;
