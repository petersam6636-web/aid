import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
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
    return jsonError("A valid queue action is required.", 400);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return jsonError("Sign in to continue.", 401);
  }

  try {
    const action = body.action;

    if (action === "request") {
      const queueId = readText(body.queueId);
      if (!queueId) return jsonError("Queue entry is required.", 400);

      const { data: queue, error: queueError } = await supabase
        .from("service_queues")
        .select("id,user_id,project_id,userMode,served,cancelled")
        .eq("id", queueId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!queue) return jsonError("Queue entry could not be found.", 404);

      const { data: project, error: projectError } = await supabase
        .from("project")
        .select("user_id")
        .eq("id", queue.project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.user_id !== user.id) {
        return jsonError("You cannot manage this queue.", 403);
      }
      if (!queue.user_id || queue.userMode !== "phone") {
        return jsonError("This customer needs in-person verification.", 400);
      }
      if (queue.served || queue.cancelled) {
        return jsonError("This queue entry is no longer active.", 409);
      }

      const { data: existingRequest, error: existingError } = await supabase
        .from("queue_service_requests")
        .select("id,status")
        .eq("queue_id", queue.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existingRequest?.status === "pending") {
        return NextResponse.json({ status: "pending" });
      }
      if (existingRequest?.status === "approved") {
        return NextResponse.json({ status: "approved" });
      }
      if (existingRequest?.status === "declined") {
        const { data: reopenedRequest, error: reopenError } = await supabase
          .from("queue_service_requests")
          .update({
            status: "pending",
            created_at: new Date().toISOString(),
            responded_at: null,
          })
          .eq("id", existingRequest.id)
          .eq("status", "declined")
          .select("id")
          .maybeSingle();
        if (reopenError) throw reopenError;
        if (!reopenedRequest) {
          return jsonError(
            "This service request has already changed. Refresh and try again.",
            409,
          );
        }
        return NextResponse.json({ status: "pending" });
      }

      const { error: insertError } = await supabase
        .from("queue_service_requests")
        .insert({
          queue_id: queue.id,
          project_id: queue.project_id,
          customer_id: queue.user_id,
          owner_id: user.id,
        });
      if (insertError?.code === "23505") {
        const { data: concurrentRequest, error: concurrentError } = await supabase
          .from("queue_service_requests")
          .select("id")
          .eq("queue_id", queue.id)
          .eq("status", "pending")
          .maybeSingle();
        if (concurrentError) throw concurrentError;
        if (concurrentRequest) {
          return NextResponse.json({ status: "pending" });
        }
      }
      if (insertError) throw insertError;

      return NextResponse.json({ status: "pending" });
    }

    if (action === "respond") {
      const requestId = readText(body.requestId);
      if (!requestId || typeof body.approve !== "boolean") {
        return jsonError("The service response is incomplete.", 400);
      }

      const { data: serviceRequest, error: requestError } = await supabase
        .from("queue_service_requests")
        .select("id,queue_id,project_id,customer_id,status")
        .eq("id", requestId)
        .maybeSingle();
      if (requestError) throw requestError;
      if (!serviceRequest || serviceRequest.customer_id !== user.id) {
        return jsonError("This service request is unavailable.", 404);
      }
      if (serviceRequest.status !== "pending") {
        return jsonError("This service request has already been answered.", 409);
      }

      if (body.approve) {
        const customerName = readText(body.customerName);
        const pin = readText(body.pin);
        const queueCode = readText(body.queueCode);
        if (!customerName || !pin || !queueCode) {
          return jsonError("Enter your name, PIN and queue code.", 400);
        }
        if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
          return jsonError("Your PIN and queue code must be 6 digits.", 400);
        }

        const { data: queue, error: queueError } = await supabase
          .from("service_queues")
          .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
          .eq("id", serviceRequest.queue_id)
          .maybeSingle();
        if (queueError) throw queueError;
        if (
          !queue ||
          queue.user_id !== user.id ||
          queue.project_id !== serviceRequest.project_id ||
          queue.userMode !== "phone" ||
          queue.served ||
          queue.cancelled ||
          queue.queue_code !== queueCode ||
          normalizeName(queue.name) !== normalizeName(customerName) ||
          !(await verifyQueuePin(pin, queue.pin_hash))
        ) {
          return jsonError("The name, PIN or queue code does not match.", 403);
        }
      }

      const { error: completeError } = await supabase.rpc(
        "complete_queue_service_request",
        {
          p_request_id: serviceRequest.id,
          p_customer_id: user.id,
          p_approved: body.approve,
        },
      );
      if (completeError) throw completeError;

      return NextResponse.json({
        status: body.approve ? "approved" : "declined",
      });
    }

    if (action === "manual_serve") {
      const queueId = readText(body.queueId);
      const requestedProjectId = readText(body.projectId);
      const customerName = readText(body.customerName);
      const pin = readText(body.pin);
      const queueCode = readText(body.queueCode);
      if ((!queueId && !requestedProjectId) || !customerName || !pin || !queueCode) {
        return jsonError("Enter the customer's name, PIN and queue code.", 400);
      }
      if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
        return jsonError("The PIN and queue code must be 6 digits.", 400);
      }

      const queueResult = queueId
        ? await supabase
          .from("service_queues")
          .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
          .eq("id", queueId)
          .maybeSingle()
        : requestedProjectId
          ? await supabase
          .from("service_queues")
          .select("id,user_id,name,project_id,queue_code,pin_hash,userMode,served,cancelled")
          .eq("project_id", requestedProjectId)
          .eq("queue_code", queueCode)
          .eq("served", false)
          .eq("cancelled", false)
          .maybeSingle()
          : null;
      if (!queueResult) {
        return jsonError("Queue entry or project is required.", 400);
      }
      const { data: queue, error: queueError } = queueResult;
      if (queueError) throw queueError;
      if (!queue) return jsonError("Queue entry could not be found.", 404);
      if (requestedProjectId && queue.project_id !== requestedProjectId) {
        return jsonError("This queue entry belongs to a different business.", 403);
      }

      const { data: project, error: projectError } = await supabase
        .from("project")
        .select("user_id")
        .eq("id", queue.project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.user_id !== user.id) {
        return jsonError("You cannot manage this queue.", 403);
      }
      if (
        queue.userMode !== "phoneless" ||
        queue.served ||
        queue.cancelled ||
        queue.queue_code !== queueCode ||
        normalizeName(queue.name) !== normalizeName(customerName) ||
        !(await verifyQueuePin(pin, queue.pin_hash))
      ) {
        return jsonError("The name, PIN or queue code does not match.", 403);
      }

      const { data: updated, error: updateError } = await supabase
        .from("service_queues")
        .update({ served: true, served_at: new Date().toISOString() })
        .eq("id", queue.id)
        .eq("served", false)
        .eq("cancelled", false)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) {
        return jsonError("This queue entry is no longer active.", 409);
      }

      return NextResponse.json({
        status: "served",
        queueId: queue.id,
        projectId: queue.project_id,
        userId: queue.user_id,
        queueCode: queue.queue_code,
      });
    }

    return jsonError("Unknown queue approval action.", 400);
  } catch (error) {
    console.error("Queue service approval API failed:", error);
    const message =
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      typeof error.message === "string" &&
      error.message.trim()
        ? error.message
        : "The queue action could not be completed.";
    return jsonError(message, 500);
  }
}
