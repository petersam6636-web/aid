import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import {
  getFirebaseServerConfig,
  sendFcmPushToSubscriptions,
} from "@/lib/firebase-push-server";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function previewText(content: string | null, hasAttachments: boolean): string {
  if (content) {
    return content.length > 120 ? `${content.slice(0, 117)}...` : content;
  }
  return hasAttachments ? "Sent you an attachment" : "You have a new message";
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function getSafeAdminClient() {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return jsonError(
      "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
      503,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("A valid JSON request body is required.", 400);
  }
  if (!isRecord(body)) {
    return jsonError("Invalid push notification payload.", 400);
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return jsonError("Sign in to send push notifications.", 401);
  }

  if (!getFirebaseServerConfig()) {
    return jsonError(
      "Firebase server push credentials are missing. Add FIREBASE_SERVICE_ACCOUNT (and optionally FIREBASE_PROJECT_ID) to your server environment.",
      503,
    );
  }

  const origin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return undefined;
    }
  })();

  const action = readText(body.action);
  const adminClient = getSafeAdminClient();
  const db = adminClient ?? supabase;
  const usingServiceRole = Boolean(adminClient);

  try {
    // 1) Self-test push notification for verifying setup from Settings
    if (action === "test") {
      const { data: subscriptions, error: subError } = await db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .eq("user_id", user.id);
      if (subError) throw subError;
      if (!subscriptions || subscriptions.length === 0) {
        return jsonError(
          "No active device push token found for your account yet. Click Enable notifications first.",
          404,
        );
      }

      const { data: roleRow } = await db
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();
      const roleByUser = new Map<string, string>([
        [user.id, roleRow?.role ?? "customer"],
      ]);

      const result = await sendFcmPushToSubscriptions({
        supabase: db,
        subscriptions,
        title: "Buzaid test notification",
        body: "Push notifications are working on this device.",
        conversationId: "announcement",
        tag: `buzaid-test-${Date.now()}`,
        roleByUser,
        origin,
      });

      if (result.sent === 0 && result.failed > 0) {
        return NextResponse.json(
          {
            success: false,
            ...result,
            error:
              result.errors[0] ??
              "Firebase rejected the test notification for this device token.",
          },
          { status: 502 },
        );
      }

      return NextResponse.json({
        success: result.failed === 0,
        usingServiceRole,
        ...result,
      });
    }

    // 2) Single direct chat message push
    if (action === "message") {
      const conversationId = readText(body.conversationId);
      if (!conversationId) {
        return jsonError("conversationId is required.", 400);
      }
      const messageId = readText(body.messageId) ?? undefined;
      const hintedRecipientId = readText(body.recipientId);
      const content = readText(body.content);
      const hasAttachments = body.hasAttachments === true;

      const { data: members, error: membersError } = await db
        .from("conversation_members")
        .select("user_id,project_id")
        .eq("conversation_id", conversationId);
      if (membersError) throw membersError;

      const memberList = members ?? [];
      const senderIsMember = memberList.some(
        (member) => member.user_id === user.id,
      );
      if (!senderIsMember && usingServiceRole) {
        return jsonError("You are not a member of this conversation.", 403);
      }

      const recipientIds = [
        ...new Set(
          [
            ...memberList.map((member) => member.user_id),
            ...(hintedRecipientId ? [hintedRecipientId] : []),
          ].filter(
            (memberId): memberId is string =>
              typeof memberId === "string" && memberId !== user.id,
          ),
        ),
      ];
      if (recipientIds.length === 0) {
        return NextResponse.json({
          success: true,
          sent: 0,
          failed: 0,
          reason: "No recipients found for this conversation.",
        });
      }

      const { data: senderRole } = await db
        .from("roles")
        .select("role,user_name")
        .eq("user_id", user.id)
        .maybeSingle();
      const senderProjectId =
        memberList.find((member) => member.user_id === user.id)?.project_id ??
        null;
      const { data: senderProject } = senderProjectId
        ? await db
            .from("project")
            .select("business_name")
            .eq("id", senderProjectId)
            .maybeSingle()
        : { data: null };

      let title = "New message on Buzaid";
      if (senderRole?.role === "user" && senderProject?.business_name) {
        title = `New message from ${senderProject.business_name}`;
      } else if (senderRole?.user_name) {
        title = `New message from ${senderRole.user_name}`;
      }

      const { data: subscriptions, error: subError } = await db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", recipientIds);
      if (subError) {
        if (!usingServiceRole) {
          return jsonError(
            "Could not read recipient push tokens without SUPABASE_SERVICE_ROLE_KEY.",
            503,
          );
        }
        throw subError;
      }
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({
          success: true,
          sent: 0,
          failed: 0,
          usingServiceRole,
          reason: usingServiceRole
            ? "Recipient has no registered push token yet."
            : "No recipient push tokens visible. Set SUPABASE_SERVICE_ROLE_KEY on the server so FCM can reach other users.",
        });
      }

      const { data: roleRows } = await db
        .from("roles")
        .select("user_id,role")
        .in("user_id", recipientIds);
      const roleByUser = new Map(
        (roleRows ?? []).map((row) => [row.user_id, row.role]),
      );

      const result = await sendFcmPushToSubscriptions({
        supabase: db,
        subscriptions,
        title,
        body: previewText(content, hasAttachments),
        conversationId,
        messageId,
        tag: messageId
          ? `buzaid-msg-${messageId}`
          : `buzaid-chat-${conversationId}`,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
        usingServiceRole,
        ...result,
      });
    }

    // 3) Broadcast message from a business owner to linked customers
    if (action === "broadcast") {
      const content = readText(body.content);
      const recipientIdsRaw = Array.isArray(body.recipientIds)
        ? body.recipientIds
        : [];
      const requestedIds = [
        ...new Set(
          recipientIdsRaw
            .filter(
              (value): value is string =>
                typeof value === "string" && value.trim().length > 0,
            )
            .filter((id) => id !== user.id),
        ),
      ];
      if (!content || requestedIds.length === 0) {
        return jsonError("content and recipientIds are required.", 400);
      }

      const { data: links, error: linksError } = await db
        .from("links")
        .select("link_user_id")
        .eq("user_id", user.id)
        .in("link_user_id", requestedIds);
      if (linksError) throw linksError;

      const allowedIds = [
        ...new Set(
          (links ?? [])
            .map((link) => link.link_user_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (allowedIds.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      const { data: project } = await db
        .from("project")
        .select("business_name")
        .eq("user_id", user.id)
        .maybeSingle();
      const title = project?.business_name
        ? `Announcement from ${project.business_name}`
        : "New message on Buzaid";

      const { data: subscriptions, error: subError } = await db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", allowedIds);
      if (subError) {
        if (!usingServiceRole) {
          return jsonError(
            "Could not read recipient push tokens without SUPABASE_SERVICE_ROLE_KEY.",
            503,
          );
        }
        throw subError;
      }
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({
          success: true,
          sent: 0,
          failed: 0,
          usingServiceRole,
          reason: usingServiceRole
            ? "No recipients have registered push tokens yet."
            : "Set SUPABASE_SERVICE_ROLE_KEY on the server to read recipient push tokens.",
        });
      }

      const roleByUser = new Map<string, string>(
        allowedIds.map((id) => [id, "customer"]),
      );
      const result = await sendFcmPushToSubscriptions({
        supabase: db,
        subscriptions,
        title,
        body: previewText(content, false),
        conversationId: "announcement",
        tag: `buzaid-broadcast-${user.id}`,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
        usingServiceRole,
        ...result,
      });
    }

    // 4) Platform admin announcement to all business users
    if (action === "admin_announcement") {
      const content = readText(body.content);
      const adminMessageId = readText(body.adminMessageId);
      if (!content) {
        return jsonError("content is required.", 400);
      }

      const { data: callerRole } = await db
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();
      if (callerRole?.role !== "admin") {
        return jsonError("Only platform administrators can send announcements.", 403);
      }

      const { data: businessRoles, error: rolesError } = await db
        .from("roles")
        .select("user_id")
        .eq("role", "user");
      if (rolesError) throw rolesError;

      const recipientIds = [
        ...new Set(
          (businessRoles ?? [])
            .map((row) => row.user_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      if (recipientIds.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      if (adminMessageId && adminClient) {
        const { data: existingCopies } = await adminClient
          .from("user_messages")
          .select("user_id")
          .eq("admin_message_id", adminMessageId);
        const existingSet = new Set(
          (existingCopies ?? []).map((row) => row.user_id),
        );
        const missingRows = recipientIds
          .filter((id) => !existingSet.has(id))
          .map((id) => ({
            user_id: id,
            admin_message_id: adminMessageId,
            content: previewText(content, false),
            attachments: [],
            conversation_id: null,
            is_read: false,
          }));
        if (missingRows.length > 0) {
          await adminClient.from("user_messages").insert(missingRows);
        }
      }

      const { data: subscriptions, error: subError } = await db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", recipientIds);
      if (subError) {
        if (!usingServiceRole) {
          return jsonError(
            "Could not read recipient push tokens without SUPABASE_SERVICE_ROLE_KEY.",
            503,
          );
        }
        throw subError;
      }
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({
          success: true,
          sent: 0,
          failed: 0,
          usingServiceRole,
          reason: usingServiceRole
            ? "No business users have registered push tokens yet."
            : "Set SUPABASE_SERVICE_ROLE_KEY on the server to read recipient push tokens.",
        });
      }

      const roleByUser = new Map<string, string>(
        recipientIds.map((id) => [id, "user"]),
      );
      const result = await sendFcmPushToSubscriptions({
        supabase: db,
        subscriptions,
        title: "Buzaid Announcement",
        body: previewText(content, false),
        conversationId: "announcement",
        messageId: adminMessageId ?? undefined,
        tag: `buzaid-announcement-${adminMessageId ?? "general"}`,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
        usingServiceRole,
        ...result,
      });
    }

    // 5) Authenticated recipient relay for trigger/automatic messages
    //    Safely sends FCM only to the signed-in user's own registered devices
    //    after verifying a real unread message or announcement belongs to them.
    if (action === "self_message") {
      const source = readText(body.source) === "user_messages" ? "user_messages" : "messages";
      const messageId = readText(body.messageId);
      if (!messageId) {
        return jsonError("messageId is required.", 400);
      }

      let title = "New message on Buzaid";
      let preview = "You have a new unread message.";
      let conversationId = "announcement";
      let tag = `buzaid-msg-${messageId}`;

      const { data: roleRow } = await db
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();

      if (source === "user_messages") {
        if (roleRow?.role !== "user") {
          return NextResponse.json({ success: true, sent: 0, failed: 0, skipped: true });
        }

        const { data: userMsg, error: userMsgError } = await db
          .from("user_messages")
          .select("id,user_id,admin_message_id,content,attachments,conversation_id,is_read")
          .eq("id", messageId)
          .eq("user_id", user.id)
          .maybeSingle();
        if (userMsgError) throw userMsgError;
        if (!userMsg || userMsg.is_read === true) {
          return NextResponse.json({ success: true, sent: 0, failed: 0, skipped: true });
        }

        title = "Buzaid Announcement";
        preview = previewText(
          readText(userMsg.content),
          Array.isArray(userMsg.attachments) && userMsg.attachments.length > 0,
        );
        conversationId = readText(userMsg.conversation_id) ?? "announcement";
        tag = userMsg.admin_message_id
          ? `buzaid-announcement-${userMsg.admin_message_id}`
          : `buzaid-user-msg-${userMsg.id}`;
      } else {
        const { data: msg, error: msgError } = await db
          .from("messages")
          .select("id,conversation_id,sender_id,content,attachments,is_read")
          .eq("id", messageId)
          .maybeSingle();
        if (msgError) throw msgError;
        if (!msg || msg.is_read === true || msg.sender_id === user.id) {
          return NextResponse.json({ success: true, sent: 0, failed: 0, skipped: true });
        }

        const { data: membership, error: memberError } = await db
          .from("conversation_members")
          .select("user_id,project_id")
          .eq("conversation_id", msg.conversation_id)
          .eq("user_id", user.id)
          .maybeSingle();
        if (memberError) throw memberError;
        if (!membership) {
          return jsonError("You are not a member of this conversation.", 403);
        }

        conversationId = msg.conversation_id;
        preview = previewText(
          readText(msg.content),
          Array.isArray(msg.attachments) && msg.attachments.length > 0,
        );
        tag = `buzaid-msg-${msg.id}`;

        if (msg.sender_id) {
          const [{ data: senderRole }, { data: senderMember }] = await Promise.all([
            db
              .from("roles")
              .select("role,user_name")
              .eq("user_id", msg.sender_id)
              .maybeSingle(),
            db
              .from("conversation_members")
              .select("project_id")
              .eq("conversation_id", msg.conversation_id)
              .eq("user_id", msg.sender_id)
              .maybeSingle(),
          ]);
          if (senderRole?.role === "user" && senderMember?.project_id) {
            const { data: project } = await db
              .from("project")
              .select("business_name")
              .eq("id", senderMember.project_id)
              .maybeSingle();
            if (project?.business_name?.trim()) {
              title = `New message from ${project.business_name.trim()}`;
            }
          } else if (senderRole?.user_name?.trim()) {
            title = `New message from ${senderRole.user_name.trim()}`;
          }
        }
      }

      const { data: subscriptions, error: subError } = await db
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .eq("user_id", user.id);
      if (subError) throw subError;
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({
          success: true,
          sent: 0,
          failed: 0,
          reason: "No registered push token for this account.",
        });
      }

      const roleByUser = new Map<string, string>([
        [user.id, roleRow?.role ?? "customer"],
      ]);

      const result = await sendFcmPushToSubscriptions({
        supabase: db,
        subscriptions,
        title,
        body: preview,
        conversationId,
        messageId,
        tag,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
        usingServiceRole,
        ...result,
      });
    }

    return jsonError("Unknown push notification action.", 400);
  } catch (error) {
    console.error("Push notification API failed:", error);
    return jsonError(
      error instanceof Error
        ? error.message
        : "Push notification could not be sent.",
      500,
    );
  }
}
