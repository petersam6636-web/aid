import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  getFirebaseServerConfig,
  sendFcmPushToSubscriptions,
} from "@/lib/firebase-push-server";
import type { Database, Json } from "@/types";

type DbClient = SupabaseClient<Database>;

export function getSafeAdminClient(): DbClient | null {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

function readConversationIdFromRpc(value: Json | null): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const conversationId = value.conversation_id;
  return typeof conversationId === "string" && conversationId.trim()
    ? conversationId.trim()
    : null;
}

export async function getQueueMessageContext(
  db: DbClient,
  projectId: string,
  serviceId: string,
): Promise<{
  ownerId: string | null;
  businessName: string;
  serviceName: string;
}> {
  const [projectResult, serviceResult] = await Promise.all([
    db
      .from("project")
      .select("user_id,business_name")
      .eq("id", projectId)
      .maybeSingle(),
    db
      .from("services")
      .select("service_name")
      .eq("id", serviceId)
      .maybeSingle(),
  ]);

  if (projectResult.error) throw projectResult.error;
  if (serviceResult.error) throw serviceResult.error;

  return {
    ownerId: projectResult.data?.user_id ?? null,
    businessName: projectResult.data?.business_name?.trim() || "the business",
    serviceName: serviceResult.data?.service_name?.trim() || "your service",
  };
}

export async function resolveConversationId({
  db,
  projectId,
  senderUserId,
  recipientUserId,
}: {
  db: DbClient;
  projectId: string;
  senderUserId: string;
  recipientUserId: string;
}): Promise<string | null> {
  // Fast lookup: find an existing conversation shared by both users under this project
  const { data: memberRows, error: membersError } = await db
    .from("conversation_members")
    .select("conversation_id,user_id")
    .eq("project_id", projectId)
    .in("user_id", [senderUserId, recipientUserId]);

  if (!membersError && memberRows && memberRows.length > 0) {
    const senderConvos = new Set(
      memberRows
        .filter((row) => row.user_id === senderUserId)
        .map((row) => row.conversation_id),
    );
    const shared = memberRows.find(
      (row) =>
        row.user_id === recipientUserId && senderConvos.has(row.conversation_id),
    );
    if (shared?.conversation_id) {
      return shared.conversation_id;
    }
  }

  // Fallback: create or retrieve the conversation via the existing database RPC
  const { data: rpcData, error: rpcError } = await db.rpc("get_or_create_chat", {
    p_login_user_id: senderUserId,
    p_member_user_id: recipientUserId,
    p_project_id: projectId,
  });
  if (rpcError) throw rpcError;

  return readConversationIdFromRpc(rpcData);
}

export async function sendQueueChatMessage({
  db,
  senderId,
  recipientId,
  projectId,
  content,
  dedupeToken,
  pushTitle,
  origin,
}: {
  db: DbClient;
  senderId: string;
  recipientId: string;
  projectId: string;
  content: string;
  dedupeToken?: string;
  pushTitle: string;
  origin?: string;
}): Promise<{
  sent: boolean;
  conversationId: string | null;
  messageId: string | null;
  duplicate?: boolean;
}> {
  if (!senderId || !recipientId || senderId === recipientId) {
    return { sent: false, conversationId: null, messageId: null };
  }

  const conversationId = await resolveConversationId({
    db,
    projectId,
    senderUserId: senderId,
    recipientUserId: recipientId,
  });
  if (!conversationId) {
    return { sent: false, conversationId: null, messageId: null };
  }

  // Optional duplicate guard so concurrent handlers (e.g., approval + owner realtime fallback) never double-send
  if (dedupeToken) {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: existing } = await db
      .from("messages")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("sender_id", senderId)
      .gte("created_at", fiveMinutesAgo)
      .ilike("content", `%${dedupeToken}%`)
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      return {
        sent: true,
        duplicate: true,
        conversationId,
        messageId: existing.id,
      };
    }
  }

  const { data: inserted, error: insertError } = await db
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: senderId,
      content,
      is_read: false,
      attachments: null,
      user_deleted: false,
      link_deleted: false,
    })
    .select("id,conversation_id")
    .single();
  if (insertError) throw insertError;

  // Send FCM push notification immediately if server Firebase credentials are configured
  if (getFirebaseServerConfig()) {
    try {
      const [{ data: subscriptions }, { data: roleRow }] = await Promise.all([
        db
          .from("push_subscriptions")
          .select("id,user_id,fcm_token")
          .eq("user_id", recipientId),
        db
          .from("roles")
          .select("role")
          .eq("user_id", recipientId)
          .maybeSingle(),
      ]);

      if (subscriptions && subscriptions.length > 0) {
        const roleByUser = new Map<string, string>([
          [recipientId, roleRow?.role ?? "customer"],
        ]);
        const preview =
          content.length > 120 ? `${content.slice(0, 117)}...` : content;

        await sendFcmPushToSubscriptions({
          supabase: db,
          subscriptions,
          title: pushTitle,
          body: preview,
          conversationId,
          messageId: inserted.id,
          tag: `buzaid-msg-${inserted.id}`,
          roleByUser,
          origin,
        });
      }
    } catch (pushError) {
      console.error("Queue chat push notification failed:", pushError);
    }
  }

  return {
    sent: true,
    conversationId,
    messageId: inserted.id,
  };
}
