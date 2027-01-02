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
import { sendServiceApprovalPush } from "@/lib/queue/send-approval-push";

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

function buildServedMessage(
  serviceName: string,
  businessName: string,
  queueCode: string,
): string {
  return `You have been successfully served for ${serviceName} (code: ${queueCode}). Thank you for visiting ${businessName}!`;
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

  const action = body.action;
  const origin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return undefined;
    }
  })();

  const supabase = await createClient();

  // QR verification does not require a business account sign-in.
  // Strictly verify name, PIN, queue code, served=true, and userMode="phone" before notifying.
  if (action === "qr_serve_notify") {
    const queueId = readText(body.queueId);
    const projectId = readText(body.projectId);
    const customerName = readText(body.customerName);
    const pin = readText(body.pin);
    const queueCode = readText(body.queueCode);
    if (!queueId || !projectId || !customerName || !pin || !queueCode) {
      return jsonError("Queue verification details are incomplete.", 400);
    }
    if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
      return jsonError("PIN and queue code must be 6 digits.", 400);
    }

    const adminClient = getSafeAdminClient();
    const db = adminClient ?? supabase;
    try {
      const { data: queue, error: queueError } = await db
        .from("service_queues")
        .select("id,user_id,name,project_id,service_id,queue_code,pin_hash,userMode,served,cancelled")
        .eq("id", queueId)
        .eq("project_id", projectId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!queue || !queue.served || queue.cancelled) {
        return jsonError("This served queue entry could not be verified.", 404);
      }
      if (
        queue.queue_code !== queueCode ||
        normalizeName(queue.name) !== normalizeName(customerName) ||
        !(await verifyQueuePin(pin, queue.pin_hash))
      ) {
        return jsonError("The name, PIN or queue code does not match.", 403);
      }
      cancelPositionAlertTimers(queue.id);
      void notifyQueuePositionsForService({
        projectId: queue.project_id,
        serviceId: queue.service_id,
        origin,
      }).catch((alertError: unknown) => {
        console.error("Could not process QR serve position alerts:", alertError);
      });
      if (queue.userMode !== "phone" || !queue.user_id) {
        return NextResponse.json({ status: "skipped", messageSent: false });
      }

      const context = await getQueueMessageContext(
        db,
        queue.project_id,
        queue.service_id,
      );
      if (!context.ownerId) {
        return NextResponse.json({ status: "skipped", messageSent: false });
      }

      const result = await sendQueueChatMessage({
        db,
        senderId: context.ownerId,
        recipientId: queue.user_id,
        projectId: queue.project_id,
        content: buildServedMessage(
          context.serviceName,
          context.businessName,
          queue.queue_code,
        ),
        dedupeToken: `code: ${queue.queue_code}`,
        pushTitle: `${context.businessName} · Service completed`,
        origin,
      });

      return NextResponse.json({
        status: "notified",
        messageSent: result.sent,
        ...(result.conversationId ? { conversationId: result.conversationId } : {}),
      });
    } catch (qrNotifyError) {
      console.error("Could not send QR served notification message:", qrNotifyError);
      return NextResponse.json({ status: "skipped", messageSent: false });
    }
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return jsonError("Sign in to continue.", 401);
  }

  try {
    if (action === "request") {
      const queueId = readText(body.queueId);
      if (!queueId) return jsonError("Queue entry is required.", 400);

      const { data: queue, error: queueError } = await supabase
        .from("service_queues")
        .select("id,user_id,project_id,service_id,queue_code,userMode,served,cancelled")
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
        await sendServiceApprovalPush({
          fallbackDb: supabase,
          queueId: queue.id,
          projectId: queue.project_id,
          serviceId: queue.service_id,
          customerId: queue.user_id,
          queueCode: queue.queue_code,
          requestId: reopenedRequest.id,
          origin,
        });
        return NextResponse.json({ status: "pending" });
      }

      const { data: insertedRequest, error: insertError } = await supabase
        .from("queue_service_requests")
        .insert({
          queue_id: queue.id,
          project_id: queue.project_id,
          customer_id: queue.user_id,
          owner_id: user.id,
        })
        .select("id")
        .maybeSingle();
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

      if (insertedRequest?.id) {
        await sendServiceApprovalPush({
          fallbackDb: supabase,
          queueId: queue.id,
          projectId: queue.project_id,
          serviceId: queue.service_id,
          customerId: queue.user_id,
          queueCode: queue.queue_code,
          requestId: insertedRequest.id,
          origin,
        });
      }

      return NextResponse.json({ status: "pending" });
    }

    if (action === "respond") {
      const requestId = readText(body.requestId);
      if (!requestId || typeof body.approve !== "boolean") {
        return jsonError("The service response is incomplete.", 400);
      }

      const { data: serviceRequest, error: requestError } = await supabase
        .from("queue_service_requests")
        .select("id,queue_id,project_id,customer_id,owner_id,status")
        .eq("id", requestId)
        .maybeSingle();
      if (requestError) throw requestError;
      if (!serviceRequest || serviceRequest.customer_id !== user.id) {
        return jsonError("This service request is unavailable.", 404);
      }
      if (serviceRequest.status !== "pending") {
        return jsonError("This service request has already been answered.", 409);
      }

      let approvedQueue: {
        id: string;
        project_id: string;
        service_id: string;
        queue_code: string;
        userMode: string;
        user_id: string | null;
      } | null = null;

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
          .select("id,user_id,name,project_id,service_id,queue_code,pin_hash,userMode,served,cancelled")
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
        approvedQueue = queue;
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

      let messageSent = false;
      let conversationId: string | null = null;
      if (
        body.approve &&
        approvedQueue &&
        approvedQueue.userMode === "phone" &&
        approvedQueue.user_id
      ) {
        const adminClient = getSafeAdminClient();
        if (adminClient) {
          try {
            const context = await getQueueMessageContext(
              adminClient,
              approvedQueue.project_id,
              approvedQueue.service_id,
            );
            const senderId = context.ownerId ?? serviceRequest.owner_id;
            const result = await sendQueueChatMessage({
              db: adminClient,
              senderId,
              recipientId: approvedQueue.user_id,
              projectId: approvedQueue.project_id,
              content: buildServedMessage(
                context.serviceName,
                context.businessName,
                approvedQueue.queue_code,
              ),
              dedupeToken: `code: ${approvedQueue.queue_code}`,
              pushTitle: `${context.businessName} · Service completed`,
              origin,
            });
            messageSent = result.sent;
            conversationId = result.conversationId;
          } catch (messageError) {
            console.error(
              "Could not send approval served confirmation message:",
              messageError,
            );
          }
        }
      }

      if (body.approve && approvedQueue) {
        cancelPositionAlertTimers(approvedQueue.id);
        void notifyQueuePositionsForService({
          projectId: approvedQueue.project_id,
          serviceId: approvedQueue.service_id,
          origin,
        }).catch((alertError: unknown) => {
          console.error(
            "Could not process approval position alerts:",
            alertError,
          );
        });
      }

      return NextResponse.json({
        status: body.approve ? "approved" : "declined",
        messageSent,
        ...(conversationId ? { conversationId } : {}),
      });
    }

    // Authenticated business owner fallback for approved phone queues
    // (guarantees served message delivery even without SUPABASE_SERVICE_ROLE_KEY).
    if (action === "owner_served_notify") {
      const queueId = readText(body.queueId);
      if (!queueId) return jsonError("Queue entry is required.", 400);

      const db = getSafeAdminClient() ?? supabase;
      const { data: queue, error: queueError } = await db
        .from("service_queues")
        .select("id,user_id,project_id,service_id,queue_code,userMode,served,cancelled")
        .eq("id", queueId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!queue || !queue.served || queue.cancelled) {
        return NextResponse.json({ status: "skipped", messageSent: false });
      }
      const context = await getQueueMessageContext(
        db,
        queue.project_id,
        queue.service_id,
      );
      if (context.ownerId !== user.id) {
        return jsonError("You cannot manage this queue.", 403);
      }
      cancelPositionAlertTimers(queue.id);
      void notifyQueuePositionsForService({
        projectId: queue.project_id,
        serviceId: queue.service_id,
        origin,
        ownerFallbackClient: supabase,
      }).catch((alertError: unknown) => {
        console.error(
          "Could not process owner serve position alerts:",
          alertError,
        );
      });
      if (queue.userMode !== "phone" || !queue.user_id) {
        return NextResponse.json({ status: "skipped", messageSent: false });
      }

      const result = await sendQueueChatMessage({
        db,
        senderId: user.id,
        recipientId: queue.user_id,
        projectId: queue.project_id,
        content: buildServedMessage(
          context.serviceName,
          context.businessName,
          queue.queue_code,
        ),
        dedupeToken: `code: ${queue.queue_code}`,
        pushTitle: `${context.businessName} · Service completed`,
        origin,
      });

      return NextResponse.json({
        status: "notified",
        messageSent: result.sent,
        ...(result.conversationId ? { conversationId: result.conversationId } : {}),
      });
    }

    if (action === "manual_serve") {
      const queueId = readText(body.queueId);
      const requestedProjectId = readText(body.projectId);
      const customerName = readText(body.customerName);
      const pin = readText(body.pin);
      const queueCode = readText(body.queueCode);
      if (
        !queueId ||
        !requestedProjectId ||
        !customerName ||
        !pin ||
        !queueCode
      ) {
        return jsonError("Enter the customer's name, PIN and queue code.", 400);
      }
      if (!/^\d{6}$/.test(pin) || !/^\d{6}$/.test(queueCode)) {
        return jsonError("The PIN and queue code must be 6 digits.", 400);
      }

      const { data: queue, error: queueError } = await supabase
        .from("service_queues")
        .select("id,user_id,name,project_id,service_id,queue_code,pin_hash,userMode,served,cancelled")
        .eq("id", queueId)
        .maybeSingle();
      if (queueError) throw queueError;
      if (!queue) return jsonError("Queue entry could not be found.", 404);
      if (queue.project_id !== requestedProjectId) {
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
        .eq("project_id", requestedProjectId)
        .eq("served", false)
        .eq("cancelled", false)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!updated) {
        return jsonError("This queue entry is no longer active.", 409);
      }

      cancelPositionAlertTimers(queue.id);
      void notifyQueuePositionsForService({
        projectId: queue.project_id,
        serviceId: queue.service_id,
        origin,
        ownerFallbackClient: supabase,
      }).catch((alertError: unknown) => {
        console.error(
          "Could not process manual serve position alerts:",
          alertError,
        );
      });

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
