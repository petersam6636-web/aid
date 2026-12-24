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
        ...result,
      });
    }

    if (!adminClient) {
      return jsonError(
        "SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is required on the server to look up recipient push tokens.",
        503,
      );
    }

    // 2) Single direct chat message push
    if (action === "message") {
      const conversationId = readText(body.conversationId);
      if (!conversationId) {
        return jsonError("conversationId is required.", 400);
      }
      const content = readText(body.content);
      const hasAttachments = body.hasAttachments === true;

      const { data: members, error: membersError } = await adminClient
        .from("conversation_members")
        .select("user_id,project_id")
        .eq("conversation_id", conversationId);
      if (membersError) throw membersError;

      const senderIsMember = (members ?? []).some(
        (member) => member.user_id === user.id,
      );
      if (!senderIsMember) {
        return jsonError("You are not a member of this conversation.", 403);
      }

      const recipientIds = [
        ...new Set(
          (members ?? [])
            .map((member) => member.user_id)
            .filter((memberId): memberId is string =>
              typeof memberId === "string" && memberId !== user.id
            ),
        ),
      ];
      if (recipientIds.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      const { data: senderRole } = await adminClient
        .from("roles")
        .select("role,user_name")
        .eq("user_id", user.id)
        .maybeSingle();
      const senderProjectId =
        (members ?? []).find((member) => member.user_id === user.id)?.project_id ??
        null;
      const { data: senderProject } = senderProjectId
        ? await adminClient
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

      const { data: subscriptions, error: subError } = await adminClient
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", recipientIds);
      if (subError) throw subError;
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      const { data: roleRows } = await adminClient
        .from("roles")
        .select("user_id,role")
        .in("user_id", recipientIds);
      const roleByUser = new Map(
        (roleRows ?? []).map((row) => [row.user_id, row.role]),
      );

      const result = await sendFcmPushToSubscriptions({
        supabase: adminClient,
        subscriptions,
        title,
        body: previewText(content, hasAttachments),
        conversationId,
        tag: `buzaid-chat-${conversationId}`,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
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
            .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
            .filter((id) => id !== user.id),
        ),
      ];
      if (!content || requestedIds.length === 0) {
        return jsonError("content and recipientIds are required.", 400);
      }

      // Verify caller is linked to these recipients (business owner authorization)
      const { data: links, error: linksError } = await adminClient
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

      const { data: project } = await adminClient
        .from("project")
        .select("business_name")
        .eq("user_id", user.id)
        .maybeSingle();
      const title = project?.business_name
        ? `Announcement from ${project.business_name}`
        : "New message on Buzaid";

      const { data: subscriptions, error: subError } = await adminClient
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", allowedIds);
      if (subError) throw subError;
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      const roleByUser = new Map<string, string>(
        allowedIds.map((id) => [id, "customer"]),
      );
      const result = await sendFcmPushToSubscriptions({
        supabase: adminClient,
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

      const { data: callerRole } = await adminClient
        .from("roles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle();
      if (callerRole?.role !== "admin") {
        return jsonError("Only platform administrators can send announcements.", 403);
      }

      const { data: businessRoles, error: rolesError } = await adminClient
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

      // Ensure user_messages rows exist even if no database webhook is enabled
      if (adminMessageId) {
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

      const { data: subscriptions, error: subError } = await adminClient
        .from("push_subscriptions")
        .select("id,user_id,fcm_token")
        .in("user_id", recipientIds);
      if (subError) throw subError;
      if (!subscriptions || subscriptions.length === 0) {
        return NextResponse.json({ success: true, sent: 0, failed: 0 });
      }

      const roleByUser = new Map<string, string>(
        recipientIds.map((id) => [id, "user"]),
      );
      const result = await sendFcmPushToSubscriptions({
        supabase: adminClient,
        subscriptions,
        title: "Buzaid Announcement",
        body: previewText(content, false),
        conversationId: "announcement",
        tag: `buzaid-announcement-${adminMessageId ?? "general"}`,
        roleByUser,
        origin,
      });

      return NextResponse.json({
        success: result.failed === 0,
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
