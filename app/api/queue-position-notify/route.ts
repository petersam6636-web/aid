import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { getSafeAdminClient } from "@/lib/queue/send-queue-message";
import { notifyQueuePositionsForService } from "@/lib/queue/position-alerts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json({ status: "skipped", triggered: [] });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("A valid JSON request is required.", 400);
  }
  if (!isRecord(body)) {
    return jsonError("Invalid queue notification payload.", 400);
  }

  const queueId = readText(body.queueId);
  if (!queueId) {
    return jsonError("queueId is required.", 400);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return jsonError("Sign in to continue.", 401);
  }

  const origin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return undefined;
    }
  })();

  try {
    const adminClient = getSafeAdminClient();
    const lookupDb = adminClient ?? supabase;

    const { data: queue, error: queueError } = await lookupDb
      .from("service_queues")
      .select("id,user_id,project_id,service_id,served,cancelled")
      .eq("id", queueId)
      .maybeSingle();

    if (queueError) throw queueError;
    if (!queue) {
      return jsonError("Queue entry could not be found.", 404);
    }

    const { data: project, error: projectError } = await lookupDb
      .from("project")
      .select("user_id")
      .eq("id", queue.project_id)
      .maybeSingle();
    if (projectError) throw projectError;

    const isCustomerOwner = Boolean(queue.user_id && queue.user_id === user.id);
    const isBusinessOwner = Boolean(project?.user_id && project.user_id === user.id);

    if (!isCustomerOwner && !isBusinessOwner) {
      return jsonError("You cannot trigger alerts for this queue.", 403);
    }

    const result = await notifyQueuePositionsForService({
      projectId: queue.project_id,
      serviceId: queue.service_id,
      origin,
      // Only allow fallback client writes when the authenticated caller is the business owner
      ownerFallbackClient: isBusinessOwner ? supabase : null,
    });

    return NextResponse.json({
      status: result.skipped ? "skipped" : "scheduled",
      triggered: result.triggered,
    });
  } catch (error) {
    console.error("Queue position notification API failed:", error);
    return jsonError("Could not process queue position alerts.", 500);
  }
}
