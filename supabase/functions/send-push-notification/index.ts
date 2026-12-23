import { createClient } from "npm:@supabase/supabase-js@2";

type JsonObject = Record<string, unknown>;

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
  const cleaned = pem
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");
  const binary = atob(cleaned);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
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
    throw new Error("FIREBASE_SERVICE_ACCOUNT is incomplete.");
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
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const webhookSecret = Deno.env.get("PUSH_NOTIFICATION_WEBHOOK_SECRET");
  if (webhookSecret) {
    const authorization = request.headers.get("Authorization");
    if (authorization !== `Bearer ${webhookSecret}`) {
      return new Response("Unauthorized", { status: 401 });
    }
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const firebaseProjectId =
    Deno.env.get("FIREBASE_PROJECT_ID") ??
    JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT") ?? "{}").project_id;
  const serviceAccountJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("Supabase server configuration is missing", { status: 500 });
  }
  if (!firebaseProjectId || !serviceAccountJson) {
    return new Response("Firebase server configuration is missing", { status: 500 });
  }

  let payload: JsonObject;
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid JSON payload", { status: 400 });
  }

  const record =
    payload.record && typeof payload.record === "object"
      ? payload.record as JsonObject
      : payload;
  const table =
    typeof payload.table === "string"
      ? payload.table
      : typeof payload.type === "string"
        ? ""
        : "";

  const supabase = createClient(supabaseUrl, serviceRoleKey);
  const serviceAccount = JSON.parse(serviceAccountJson) as JsonObject;
  const accessToken = await getFirebaseAccessToken(serviceAccount);

  let recipientIds: string[] = [];
  let conversationId: string | null = null;
  let senderId: string | null = null;
  let body = "You have a new update";
  let title = "New message on Buzaid";

  if (table === "messages" || (record.conversation_id && record.sender_id)) {
    conversationId = readString(record.conversation_id);
    senderId = readString(record.sender_id);
    body = previewFromMessage(record);
    if (!conversationId || !senderId) {
      return new Response("Missing conversation or sender", { status: 400 });
    }

    const { data: members, error: membersError } = await supabase
      .from("conversation_members")
      .select("user_id,project_id")
      .eq("conversation_id", conversationId);
    if (membersError) throw membersError;

    recipientIds = [
      ...new Set(
        (members ?? [])
          .map((member) => member.user_id)
          .filter((userId): userId is string =>
            typeof userId === "string" && userId !== senderId
          ),
      ),
    ];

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
  } else if (table === "user_messages" || record.user_id) {
    const recipientId = readString(record.user_id);
    if (!recipientId) {
      return new Response("Missing notification recipient", { status: 400 });
    }
    recipientIds = [recipientId];
    conversationId = readString(record.conversation_id) ?? "announcement";
    body = previewFromMessage(record);
    title = "Buzaid Announcement";

    const adminMessageId = readString(record.admin_message_id);
    if (adminMessageId) {
      const { data: adminMessage } = await supabase
        .from("admin_message")
        .select("content")
        .eq("id", adminMessageId)
        .maybeSingle();
      if (adminMessage?.content) body = previewFromMessage({
        content: adminMessage.content,
      });
    }
  } else if (table === "admin_message" || record.sender_id) {
    senderId = readString(record.sender_id);
    body = previewFromMessage(record);
    title = "Buzaid Announcement";
    conversationId = "announcement";

    const { data: businessRoles, error: rolesError } = await supabase
      .from("roles")
      .select("user_id")
      .eq("role", "user");
    if (rolesError) throw rolesError;
    recipientIds = (businessRoles ?? []).map((role) => role.user_id);

    if (recipientIds.length > 0) {
      const recipientRows = recipientIds.map((userId) => ({
        user_id: userId,
        admin_message_id: readString(record.id),
        content: body,
        attachments: [],
        conversation_id: null,
        is_read: false,
      }));
      const { error: copyError } = await supabase
        .from("user_messages")
        .insert(recipientRows);
      if (copyError) throw copyError;
    }
  } else {
    return new Response("Unsupported webhook table", { status: 400 });
  }

  if (recipientIds.length === 0) {
    return new Response(
      JSON.stringify({ success: true, sent: 0, failed: 0 }),
      { headers: { "Content-Type": "application/json" } },
    );
  }

  const { data: subscriptions, error: subscriptionsError } = await supabase
    .from("push_subscriptions")
    .select("id,fcm_token,user_id")
    .in("user_id", recipientIds);
  if (subscriptionsError) throw subscriptionsError;

  const roleRows = await supabase
    .from("roles")
    .select("user_id,role")
    .in("user_id", recipientIds);
  const roleByUser = new Map(
    (roleRows.data ?? []).map((role) => [role.user_id, role.role]),
  );

  let sent = 0;
  let failed = 0;
  for (const subscription of subscriptions ?? []) {
    const recipientRoute = roleByUser.get(subscription.user_id) === "user"
      ? "/user/inbox"
      : "/indox";
    const destination = conversationId
      ? `${recipientRoute}?conversationId=${encodeURIComponent(conversationId)}`
      : recipientRoute;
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
              destination,
            },
            webpush: {
              headers: {
                Urgency: "high",
              },
              fcm_options: {
                link: destination,
              },
            },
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
    console.error("FCM delivery failed", {
      subscriptionId: subscription.id,
      status: fcmResponse.status,
      response: responseText,
    });

    if (
      responseText.includes("NOT_FOUND") ||
      responseText.includes("UNREGISTERED") ||
      responseText.includes("INVALID_ARGUMENT")
    ) {
      const { error: deleteError } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("id", subscription.id);
      if (deleteError) console.error("Could not remove invalid token", deleteError);
    }
  }

  return new Response(
    JSON.stringify({ success: failed === 0, sent, failed }),
    { headers: { "Content-Type": "application/json" } },
  );
}

Deno.serve(handler);
