import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { verifyQueuePin } from "@/lib/queue/verify-pin";
import {
  getQueueMessageContext,
  getSafeAdminClient,
  sendQueueChatMessage,
} from "@/lib/queue/send-queue-message";
import {
  cancelPositionAlertTimers,
  notifyQueuePositionsForService,
} from "@/lib/queue/position-alerts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("A valid JSON request is required.", 400);
  }
  if (!isRecord(body)) {
    return jsonError("A valid queue cancellation is required.", 400);
  }

  const queueId = readText(body.queueId);
  const projectId = readText(body.projectId);
  const customerName = readText(body.customerName);
  const pin = readText(body.pin);
  const queueCode = readText(body.queueCode);
  if (!queueId || !projectId || !customerName || !pin || !queueCode) {
    return jsonError("Select a queue and enter your name, PIN and queue code.", 400);
  }
  if (
    customerName.length > 120 ||
    !/^\d{6}$/.test(pin) ||
    !/^\d{6}$/.test(queueCode)
  ) {
    return jsonError("Enter a valid name, 6-digit PIN and 6-digit queue code.", 400);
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
    const { data: queue, error: queueError } = await supabase
      .from("service_queues")
      .select("id,user_id,project_id,service_id,name,queue_code,pin_hash,served,cancelled")
      .eq("id", queueId)
      .eq("user_id", user.id)
      .eq("project_id", projectId)
      .maybeSingle();
    if (queueError) throw queueError;
    if (!queue || queue.served || queue.cancelled) {
      return jsonError("This active queue could not be found in that business.", 404);
    }
    if (normalizeName(queue.name) !== normalizeName(customerName)) {
      return jsonError("The customer name does not match this queue.", 403);
    }
    if (queue.queue_code !== queueCode) {
      return jsonError("The queue code does not match this queue.", 403);
    }
    if (!(await verifyQueuePin(pin, queue.pin_hash))) {
      return jsonError("The PIN does not match this queue.", 403);
    }

    const cancelledAt = new Date().toISOString();
    const { data: updatedQueue, error: updateError } = await supabase
      .from("service_queues")
      .update({ cancelled: true, cancelled_at: cancelledAt })
      .eq("id", queue.id)
      .eq("user_id", user.id)
      .eq("served", false)
      .eq("cancelled", false)
      .select("id,cancelled_at")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedQueue) {
      return jsonError("This queue entry is no longer active.", 409);
    }

    cancelPositionAlertTimers(queue.id);
    void notifyQueuePositionsForService({
      projectId: queue.project_id,
      serviceId: queue.service_id,
      origin,
    }).catch((alertError: unknown) => {
      console.error("Could not process queue cancel position alerts:", alertError);
    });

    let messageSent = false;
    let conversationId: string | null = null;
    try {
      const db = getSafeAdminClient() ?? supabase;
      const context = await getQueueMessageContext(
        db,
        queue.project_id,
        queue.service_id,
      );
      if (context.ownerId) {
        const messageText = `Hello, I have cancelled my queue request for ${context.serviceName} (code: ${queue.queue_code}) and will not be able to come. Sorry for the inconvenience.`;
        const result = await sendQueueChatMessage({
          db,
          senderId: user.id,
          recipientId: context.ownerId,
          projectId: queue.project_id,
          content: messageText,
          dedupeToken: `code: ${queue.queue_code}`,
          pushTitle: `Queue cancelled · ${queue.name}`,
          origin,
        });
        messageSent = result.sent;
        conversationId = result.conversationId;
      }
    } catch (messageError) {
      console.error("Could not send queue cancellation message:", messageError);
    }

    return NextResponse.json({
      status: "cancelled",
      queueId: updatedQueue.id,
      cancelledAt,
      messageSent,
      ...(conversationId ? { conversationId } : {}),
    });
  } catch (error) {
    console.error("Queue cancellation API failed:", error);
    const message =
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      typeof error.message === "string" &&
      error.message.trim()
        ? error.message
        : "The queue could not be cancelled.";
    return jsonError(message, 500);
  }
}
