import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyQueuePin } from "@/lib/queue/verify-pin";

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
    return jsonError("A valid queue verification is required.", 400);
  }

  const projectId = readText(body.projectId);
  const customerName = readText(body.customerName);
  const pin = readText(body.pin);
  const queueCode = readText(body.queueCode);
  if (!projectId || !customerName || !pin || !queueCode) {
    return jsonError("Enter your name, PIN and queue code.", 400);
  }
  if (
    customerName.length > 120 ||
    !/^\d{6}$/.test(pin) ||
    !/^\d{6}$/.test(queueCode)
  ) {
    return jsonError("Enter a valid name, 6-digit PIN and 6-digit queue code.", 400);
  }

  try {
    const supabase = createAdminClient();
    const { data: queue, error: queueError } = await supabase
      .from("service_queues")
      .select("id,user_id,name,project_id,queue_code,pin_hash,served,cancelled")
      .eq("project_id", projectId)
      .eq("queue_code", queueCode)
      .eq("served", false)
      .eq("cancelled", false)
      .maybeSingle();
    if (queueError) throw queueError;
    if (
      !queue ||
      queue.project_id !== projectId ||
      normalizeName(queue.name) !== normalizeName(customerName) ||
      !(await verifyQueuePin(pin, queue.pin_hash))
    ) {
      return jsonError(
        "The name, PIN or queue code does not match an active queue for this business.",
        403,
      );
    }

    const { data: updatedQueue, error: updateError } = await supabase
      .from("service_queues")
      .update({ served: true, served_at: new Date().toISOString() })
      .eq("id", queue.id)
      .eq("project_id", projectId)
      .eq("served", false)
      .eq("cancelled", false)
      .select("id")
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updatedQueue) {
      return jsonError("This queue entry is no longer active.", 409);
    }

    try {
      if (queue.user_id) {
        const { error: linksError } = await supabase.rpc("remove_mutual_links", {
          p_project_id: projectId,
          p_link_user_id: queue.user_id,
        });
        if (linksError) {
          console.error("Could not clean up links for the served QR queue:", linksError);
        }
      }

      const { error: codeError } = await supabase
        .from("queue_code")
        .delete()
        .eq("project_id", projectId)
        .eq("queue_code", queueCode);
      if (codeError) {
        console.error("Could not release the served QR queue code:", codeError);
      }
    } catch (cleanupError) {
      console.error("Could not clean up the served QR queue:", cleanupError);
    }

    return NextResponse.json({ status: "served", queueId: updatedQueue.id });
  } catch (error) {
    console.error("QR queue verification API failed:", error);
    const message =
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      typeof error.message === "string" &&
      error.message.trim()
        ? error.message
        : "The customer could not be verified and served.";
    return jsonError(message, 500);
  }
}
