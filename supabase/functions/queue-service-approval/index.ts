import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type QueueRow = {
  id: string;
  user_id: string;
  name: string;
  project_id: string;
  queue_code: string;
  pin_hash: string;
  userMode: "phone" | "phoneless";
  served: boolean;
  cancelled: boolean;
};

type RequestRow = {
  id: string;
  queue_id: string;
  project_id: string;
  customer_id: string;
  owner_id: string;
  status: "pending" | "approved" | "declined";
};

type RequestBody = {
  action?: unknown;
  queueId?: unknown;
  requestId?: unknown;
  customerName?: unknown;
  pin?: unknown;
  queueCode?: unknown;
  approve?: unknown;
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function decodeHex(value: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
  const [algorithm, iterationValue, saltHex, digestHex] = storedHash.split("$");
  if (algorithm !== "pbkdf2_sha256") return false;

  const iterations = Number(iterationValue);
  const salt = saltHex ? decodeHex(saltHex) : null;
  const expected = digestHex ? decodeHex(digestHex) : null;
  if (
    !Number.isInteger(iterations) ||
    iterations < 10_000 ||
    iterations > 500_000 ||
    !salt ||
    !expected ||
    expected.length !== 32
  ) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt, iterations },
      key,
      expected.length * 8,
    ),
  );

  let mismatch = 0;
  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= (expected[index] ?? 0) ^ (derived[index] ?? 0);
  }
  return mismatch === 0;
}

function isQueueRow(value: unknown): value is QueueRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.user_id === "string" &&
    typeof row.name === "string" &&
    typeof row.project_id === "string" &&
    typeof row.queue_code === "string" &&
    typeof row.pin_hash === "string" &&
    (row.userMode === "phone" || row.userMode === "phoneless") &&
    typeof row.served === "boolean" &&
    typeof row.cancelled === "boolean"
  );
}

function isRequestRow(value: unknown): value is RequestRow {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === "string" &&
    typeof row.queue_id === "string" &&
    typeof row.project_id === "string" &&
    typeof row.customer_id === "string" &&
    typeof row.owner_id === "string" &&
    (row.status === "pending" ||
      row.status === "approved" ||
      row.status === "declined")
  );
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Queue approval function environment is incomplete.");
    return jsonResponse({ error: "Queue approval is unavailable." }, 500);
  }
  if (!authorization) {
    return jsonResponse({ error: "Sign in to continue." }, 401);
  }

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();
    if (authError || !user) {
      return jsonResponse({ error: "Your session has expired. Sign in again." }, 401);
    }

    const body = (await request.json()) as RequestBody;
    const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    if (body.action === "request") {
      const queueId = readText(body.queueId);
      if (!queueId) return jsonResponse({ error: "Queue entry is required." }, 400);

      const { data: queueData, error: queueError } = await serviceClient
        .from("service_queues")
        .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
        .eq("id", queueId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!isQueueRow(queueData)) {
        return jsonResponse({ error: "Queue entry could not be found." }, 404);
      }

      const { data: project, error: projectError } = await serviceClient
        .from("project")
        .select("user_id")
        .eq("id", queueData.project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.user_id !== user.id) {
        return jsonResponse({ error: "You cannot manage this queue." }, 403);
      }
      if (queueData.userMode !== "phone") {
        return jsonResponse({ error: "This customer needs in-person verification." }, 400);
      }
      if (queueData.served || queueData.cancelled) {
        return jsonResponse({ error: "This queue entry is no longer active." }, 409);
      }

      const { data: pendingRequest, error: pendingError } = await serviceClient
        .from("queue_service_requests")
        .select("id")
        .eq("queue_id", queueData.id)
        .eq("status", "pending")
        .maybeSingle();
      if (pendingError) throw pendingError;
      if (pendingRequest) {
        return jsonResponse({ requestId: pendingRequest.id, status: "pending" });
      }

      const { data: inserted, error: insertError } = await serviceClient
        .from("queue_service_requests")
        .insert({
          queue_id: queueData.id,
          project_id: queueData.project_id,
          customer_id: queueData.user_id,
          owner_id: user.id,
        })
        .select("id")
        .single();
      if (insertError?.code === "23505") {
        const { data: existing, error: existingError } = await serviceClient
          .from("queue_service_requests")
          .select("id")
          .eq("queue_id", queueData.id)
          .eq("status", "pending")
          .single();
        if (existingError) throw existingError;
        return jsonResponse({ requestId: existing.id, status: "pending" });
      }
      if (insertError) throw insertError;

      return jsonResponse({ requestId: inserted.id, status: "pending" });
    }

    if (body.action === "respond") {
      const requestId = readText(body.requestId);
      if (!requestId || typeof body.approve !== "boolean") {
        return jsonResponse({ error: "The service response is incomplete." }, 400);
      }

      const { data: requestData, error: requestError } = await serviceClient
        .from("queue_service_requests")
        .select("id,queue_id,project_id,customer_id,owner_id,status")
        .eq("id", requestId)
        .maybeSingle();
      if (requestError) throw requestError;
      if (!isRequestRow(requestData) || requestData.customer_id !== user.id) {
        return jsonResponse({ error: "This service request is unavailable." }, 404);
      }
      if (requestData.status !== "pending") {
        return jsonResponse({ error: "This service request has already been answered." }, 409);
      }

      if (body.approve) {
        const customerName = readText(body.customerName);
        const pin = readText(body.pin);
        const queueCode = readText(body.queueCode);
        if (!customerName || !pin || !queueCode) {
          return jsonResponse({ error: "Enter your name, PIN and queue code." }, 400);
        }
        if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
          return jsonResponse({ error: "Your PIN and queue code must be 6 digits." }, 400);
        }

        const { data: queueData, error: queueError } = await serviceClient
          .from("service_queues")
          .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
          .eq("id", requestData.queue_id)
          .maybeSingle();
        if (queueError) throw queueError;
        if (
          !isQueueRow(queueData) ||
          queueData.user_id !== user.id ||
          queueData.project_id !== requestData.project_id ||
          queueData.userMode !== "phone" ||
          queueData.served ||
          queueData.cancelled ||
          queueData.queue_code !== queueCode ||
          normalizeName(queueData.name) !== normalizeName(customerName) ||
          !(await verifyPin(pin, queueData.pin_hash))
        ) {
          return jsonResponse({ error: "The name, PIN or queue code does not match." }, 403);
        }
      }

      const { error: completeError } = await serviceClient.rpc(
        "complete_queue_service_request",
        {
          p_request_id: requestData.id,
          p_customer_id: user.id,
          p_approved: body.approve,
        },
      );
      if (completeError) throw completeError;

      return jsonResponse({
        status: body.approve ? "approved" : "declined",
      });
    }

    if (body.action === "manual_serve") {
      const queueId = readText(body.queueId);
      const customerName = readText(body.customerName);
      const pin = readText(body.pin);
      const queueCode = readText(body.queueCode);
      if (!queueId || !customerName || !pin || !queueCode) {
        return jsonResponse({ error: "Enter the customer's name, PIN and queue code." }, 400);
      }
      if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
        return jsonResponse({ error: "The PIN and queue code must be 6 digits." }, 400);
      }

      const { data: queueData, error: queueError } = await serviceClient
        .from("service_queues")
        .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
        .eq("id", queueId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!isQueueRow(queueData)) {
        return jsonResponse({ error: "Queue entry could not be found." }, 404);
      }

      const { data: project, error: projectError } = await serviceClient
        .from("project")
        .select("user_id")
        .eq("id", queueData.project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.user_id !== user.id) {
        return jsonResponse({ error: "You cannot manage this queue." }, 403);
      }
      if (
        queueData.userMode !== "phoneless" ||
        queueData.served ||
        queueData.cancelled ||
        queueData.queue_code !== queueCode ||
        normalizeName(queueData.name) !== normalizeName(customerName) ||
        !(await verifyPin(pin, queueData.pin_hash))
      ) {
        return jsonResponse({ error: "The name, PIN or queue code does not match." }, 403);
      }

      const { data: updated, error: updateError } = await serviceClient
        .from("service_queues")
        .update({ served: true, served_at: new Date().toISOString() })
        .eq("id", queueData.id)
        .eq("served", false)
        .eq("cancelled", false)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) {
        return jsonResponse({ error: "This queue entry is no longer active." }, 409);
      }

      return jsonResponse({ status: "served" });
    }

    return jsonResponse({ error: "Unknown queue approval action." }, 400);
  } catch (error) {
    console.error("Queue service approval failed:", error);
    return jsonResponse({ error: "The queue action could not be completed." }, 500);
  }
});
