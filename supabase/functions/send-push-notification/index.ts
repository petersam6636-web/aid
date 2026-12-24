import { createClient } from "npm:@supabase/supabase-js@2";

type JsonObject = Record<string, unknown>;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: JsonObject, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function base64UrlEncode(value: ArrayBuffer | Uint8Array): string {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function pemToBytes(pem: string): Uint8Array {
  const normalized = pem.replace(/\\n/g, "\n");
  const cleaned = normalized
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function parseServiceAccount(raw: string | undefined): JsonObject | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as JsonObject)
      : null;
  } catch {
    return null;
  }
}

function resolveHttpsLink(destination: string): string | null {
  const base =
    Deno.env.get("APP_URL") ??
    Deno.env.get("PUBLIC_APP_URL") ??
    Deno.env.get("NEXT_PUBLIC_SITE_URL") ??
    "";
  if (!base.trim()) return null;
  try {
    const resolved = new URL(destination, base.trim());
    return resolved.protocol === "https:" ? resolved.toString() : null;
  } catch {
    return null;
  }
}

function shouldDeleteInvalidToken(status: number, responseText: string): boolean {
  const upper = responseText.toUpperCase();
  if (upper.includes("UNREGISTERED")) return true;
  if (status === 404 && upper.includes("NOT_FOUND")) return true;
  if (
    status === 400 &&
    upper.includes("INVALID_ARGUMENT") &&
    upper.includes("REGISTRATION TOKEN")
  ) {
    return true;
  }
  return false;
}

async function getFirebaseAccessToken(
  serviceAccount: JsonObject,
): Promise<string> {
  const privateKey = typeof serviceAccount.private_key === "string"
    ? serviceAccount.private_key
    : "";
  const clientEmail = typeof serviceAccount.client_email === "string"
    ? serviceAccount.client_email
    : "";
  if (!privateKey || !clientEmail) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is missing private_key or client_email.");
  }

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })),
  );
  const payload = base64UrlEncode(
    new TextEncoder().encode(JSON.stringify({
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })),
  );
  const unsigned = `${header}.${payload}`;

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToBytes(privateKey),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const assertion = `${unsigned}.${base64UrlEncode(signature)}`;

  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!tokenResponse.ok) {
    throw new Error(
      `Firebase OAuth failed: ${tokenResponse.status} ${await tokenResponse.text()}`,
    );
  }
  const tokenJson = await tokenResponse.json();
  if (typeof tokenJson.access_token !== "string") {
    throw new Error("Firebase OAuth did not return an access token.");
  }
  return tokenJson.access_token;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function previewFromMessage(record: JsonObject): string {
  const content = readString(record.content);
  if (content) {
    return content.length > 120 ? `${content.slice(0, 117)}...` : content;
  }
  const attachments = record.attachments;
  return Array.isArray(attachments) && attachments.length > 0
    ? "Sent you an attachment"
    : "You have a new message";
}

async function handler(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const webhookSecret = Deno.env.get("PUSH_NOTIFICATION_WEBHOOK_SECRET");
  if (webhookSecret) {
    const authorization = request.headers.get("Authorization");
    if (authorization !== `Bearer ${webhookSecret}`) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const serviceAccount = parseServiceAccount(
    Deno.env.get("FIREBASE_SERVICE_ACCOUNT"),
  );
  const firebaseProjectId =
    Deno.env.get("FIREBASE_PROJECT_ID")?.trim() ||
    (typeof serviceAccount?.project_id === "string"
      ? serviceAccount.project_id.trim()
      : "");

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: "Supabase server configuration is missing." },
      500,
    );
  }
  if (!firebaseProjectId || !serviceAccount) {
    return jsonResponse(
      {
        error:
          "Firebase server configuration is missing or invalid JSON (FIREBASE_SERVICE_ACCOUNT / FIREBASE_PROJECT_ID).",
      },
      500,
    );
  }

  let payload: JsonObject;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  const eventType = readString(payload.type)?.toUpperCase();
  if (eventType && eventType !== "INSERT") {
    return jsonResponse({ success: true, skipped: true, reason: `Ignored ${eventType} event` });
  }

  const record =
    payload.record && typeof payload.record === "object" && !Array.isArray(payload.record)
      ? (payload.record as JsonObject)
      : payload.new && typeof payload.new === "object" && !Array.isArray(payload.new)
        ? (payload.new as JsonObject)
        : payload;
  const table = readString(payload.table) ?? "";

  if (record.is_read === true) {
    return jsonResponse({ success: true, skipped: true, reason: "Message is already read" });
  }

  const messageId = readString(record.id) ?? "";

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  let accessToken: string;
  try {
    accessToken = await getFirebaseAccessToken(serviceAccount);
  } catch (authError) {
    console.error("Could not obtain Firebase access token:", authError);
    return jsonResponse(
      {
        error:
          authError instanceof Error
            ? authError.message
            : "Firebase authentication failed.",
      },
      500,
    );
  }

  let recipientIds: string[] = [];
  let conversationId: string | null = null;
  let senderId: string | null = null;
  let body = "You have a new update";
  let title = "New message on Buzaid";
  let notificationTag = messageId ? `buzaid-msg-${messageId}` : "buzaid-message";

  const isMessagesTable =
    table === "messages" ||
    (!table && Boolean(record.conversation_id));
  const isUserMessagesTable =
    table === "user_messages" ||
    (!table && !isMessagesTable && Boolean(record.user_id));
  const isAdminMessageTable =
    table === "admin_message" ||
    (!table && !isMessagesTable && !isUserMessagesTable && Boolean(record.sender_id));

  if (isMessagesTable) {
    conversationId = readString(record.conversation_id);
    senderId = readString(record.sender_id);
    body = previewFromMessage(record);
    if (!conversationId) {
      return jsonResponse({ error: "Missing conversation_id" }, 400);
    }
    notificationTag = messageId
      ? `buzaid-msg-${messageId}`
      : `buzaid-chat-${conversationId}`;

    const { data: members, error: membersError } = await supabase
      .from("conversation_members")
      .select("user_id,project_id")
      .eq("conversation_id", conversationId);
    if (membersError) {
      console.error("Could not load conversation members:", membersError);
      return jsonResponse({ error: membersError.message }, 500);
    }

    recipientIds = [
      ...new Set(
        (members ?? [])
          .map((member) => member.user_id)
          .filter((userId): userId is string =>
            typeof userId === "string" && (!senderId || userId !== senderId)
          ),
      ),
    ];

    if (senderId) {
      const { data: senderRole } = await supabase
        .from("roles")
        .select("role,user_name")
        .eq("user_id", senderId)
        .maybeSingle();
      const senderProjectId =
        (members ?? []).find((member) => member.user_id === senderId)?.project_id ??
        null;
      const { data: senderProject } = senderProjectId
        ? await supabase
            .from("project")
            .select("business_name")
            .eq("id", senderProjectId)
            .maybeSingle()
        : { data: null };

      if (senderRole?.role === "user" && senderProject?.business_name) {
        title = `New message from ${senderProject.business_name}`;
      } else if (senderRole?.user_name) {
        title = `New message from ${senderRole.user_name}`;
      }
    } else {
      const projectId = (members ?? []).find((member) => member.project_id)?.project_id ?? null;
      if (projectId) {
        const { data: projectRow } = await supabase
          .from("project")
          .select("business_name")
          .eq("id", projectId)
          .maybeSingle();
        if (projectRow?.business_name) {
          title = `${projectRow.business_name}`;
        }
      }
    }
  } else if (isUserMessagesTable) {
    const recipientId = readString(record.user_id);
    if (!recipientId) {
      return jsonResponse({ error: "Missing notification recipient" }, 400);
    }
    recipientIds = [recipientId];
    conversationId = readString(record.conversation_id) ?? "announcement";
    body = previewFromMessage(record);
    title = "Buzaid Announcement";

    const adminMessageId = readString(record.admin_message_id);
    if (adminMessageId) {
      notificationTag = `buzaid-announcement-${adminMessageId}`;
      const { data: adminMessage } = await supabase
        .from("admin_message")
        .select("content")
        .eq("id", adminMessageId)
        .maybeSingle();
      if (adminMessage?.content) {
        body = previewFromMessage({ content: adminMessage.content });
      }
    } else {
      notificationTag = `buzaid-announcement-${readString(record.id) ?? "general"}`;
    }
  } else if (isAdminMessageTable) {
    const adminMessageId = readString(record.id);
    senderId = readString(record.sender_id);
    body = previewFromMessage(record);
    title = "Buzaid Announcement";
    conversationId = "announcement";
    notificationTag = `buzaid-announcement-${adminMessageId ?? "general"}`;

    const { data: businessRoles, error: rolesError } = await supabase
      .from("roles")
      .select("user_id")
      .eq("role", "user");
    if (rolesError) {
      console.error("Could not load business recipients:", rolesError);
      return jsonResponse({ error: rolesError.message }, 500);
    }
    recipientIds = [
      ...new Set(
        (businessRoles ?? [])
          .map((role) => role.user_id)
          .filter((userId): userId is string => Boolean(userId)),
      ),
    ];

    if (recipientIds.length > 0 && adminMessageId) {
      const { data: existingCopies } = await supabase
        .from("user_messages")
        .select("user_id")
        .eq("admin_message_id", adminMessageId);
      const existingUserIds = new Set(
        (existingCopies ?? []).map((row) => row.user_id),
      );
      const missingUserIds = recipientIds.filter(
        (userId) => !existingUserIds.has(userId),
      );

      if (missingUserIds.length > 0) {
        const recipientRows = missingUserIds.map((userId) => ({
          user_id: userId,
          admin_message_id: adminMessageId,
          content: body,
          attachments: [],
          conversation_id: null,
          is_read: false,
        }));
        const { error: copyError } = await supabase
          .from("user_messages")
          .insert(recipientRows);
        if (copyError) {
          console.error("Could not copy admin announcement to user_messages:", copyError);
        }
      }
    }
  } else {
    return jsonResponse({ error: "Unsupported webhook table" }, 400);
  }

  if (recipientIds.length === 0) {
    return jsonResponse({ success: true, sent: 0, failed: 0 });
  }

  const { data: subscriptions, error: subscriptionsError } = await supabase
    .from("push_subscriptions")
    .select("id,fcm_token,user_id")
    .in("user_id", recipientIds);
  if (subscriptionsError) {
    console.error("Could not load push subscriptions:", subscriptionsError);
    return jsonResponse({ error: subscriptionsError.message }, 500);
  }

  if (!subscriptions || subscriptions.length === 0) {
    return jsonResponse({
      success: true,
      sent: 0,
      failed: 0,
      message: "No registered push tokens for recipients.",
    });
  }

  const roleRows = await supabase
    .from("roles")
    .select("user_id,role")
    .in("user_id", recipientIds);
  const roleByUser = new Map(
    (roleRows.data ?? []).map((role) => [role.user_id, role.role]),
  );

  let sent = 0;
  let failed = 0;
  let removed = 0;
  const errors: string[] = [];

  for (const subscription of subscriptions) {
    const recipientRoute = roleByUser.get(subscription.user_id) === "user"
      ? "/user/inbox"
      : "/indox";
    const destination = conversationId && conversationId !== "announcement"
      ? `${recipientRoute}?conversationId=${encodeURIComponent(conversationId)}`
      : recipientRoute;
    const absoluteLink = resolveHttpsLink(destination);

    const webpush: JsonObject = {
      headers: {
        Urgency: "high",
      },
      notification: {
        title,
        body,
        icon: "/logo.png",
        badge: "/logo.png",
        tag: notificationTag,
        renotify: true,
      },
    };
    if (absoluteLink) {
      webpush.fcm_options = { link: absoluteLink };
    }

    const fcmResponse = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: subscription.fcm_token,
            notification: {
              title,
              body,
            },
            data: {
              title,
              body,
              conversation_id: conversationId ?? "",
              message_id: messageId,
              destination,
              tag: notificationTag,
            },
            webpush,
          },
        }),
      },
    );

    if (fcmResponse.ok) {
      sent++;
      continue;
    }

    failed++;
    const responseText = await fcmResponse.text();
    errors.push(`HTTP ${fcmResponse.status}: ${responseText.slice(0, 300)}`);
    console.error("FCM delivery failed", {
      subscriptionId: subscription.id,
      status: fcmResponse.status,
      response: responseText,
    });

    if (shouldDeleteInvalidToken(fcmResponse.status, responseText)) {
      const { error: deleteError } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("id", subscription.id);
      if (deleteError) {
        console.error("Could not remove invalid token", deleteError);
      } else {
        removed++;
      }
    }
  }

  return jsonResponse({
    success: failed === 0,
    sent,
    failed,
    removed,
    ...(errors.length > 0 ? { errors: errors.slice(0, 5) } : {}),
  });
}

Deno.serve(handler);
