import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getFirebaseServerConfig,
  sendFcmPushToSubscriptions,
} from "@/lib/firebase-push-server";
import { buildServiceApprovalPushContent } from "@/lib/queue/approval-push-content";
import {
  getQueueMessageContext,
  getSafeAdminClient,
} from "@/lib/queue/send-queue-message";
import type { Database } from "@/types";

type DbClient = SupabaseClient<Database>;

export async function sendServiceApprovalPush({
  fallbackDb,
  queueId,
  projectId,
  serviceId,
  customerId,
  queueCode,
  requestId,
  origin,
}: {
  fallbackDb: DbClient;
  queueId: string;
  projectId: string;
  serviceId: string;
  customerId: string;
  queueCode: string | null;
  requestId: string;
  origin?: string;
}): Promise<{ sent: number; skipped?: string }> {
  if (!customerId || !getFirebaseServerConfig()) {
    return { sent: 0, skipped: "unconfigured" };
  }

  const db = getSafeAdminClient() ?? fallbackDb;

  try {
    const [context, subscriptionsResult] = await Promise.all([
      getQueueMessageContext(db, projectId, serviceId),
      db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .eq("user_id", customerId),
    ]);

    if (subscriptionsResult.error) {
      console.warn(
        "Could not load customer push subscriptions for service approval:",
        subscriptionsResult.error,
      );
      return { sent: 0, skipped: "subscriptions_unavailable" };
    }

    const subscriptions = subscriptionsResult.data ?? [];
    if (subscriptions.length === 0) {
      return { sent: 0, skipped: "no_tokens" };
    }

    const payload = buildServiceApprovalPushContent({
      businessName: context.businessName,
      serviceName: context.serviceName,
      queueId,
      queueCode,
      requestId,
    });

    const result = await sendFcmPushToSubscriptions({
      supabase: db,
      subscriptions,
      title: payload.title,
      body: payload.body,
      conversationId: "",
      messageId: payload.messageId,
      tag: payload.tag,
      roleByUser: new Map([[customerId, "customer"]]),
      destinationOverride: payload.destination,
      origin,
    });

    return { sent: result.sent };
  } catch (error) {
    console.error("Service approval push notification failed:", error);
    return { sent: 0, skipped: "error" };
  }
}
