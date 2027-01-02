import "server-only";

import { createSign } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSafeRelativeDestination } from "@/lib/queue/approval-push-content";
import type { Database } from "@/types";

export type FcmDeliveryResult = {
  sent: number;
  failed: number;
  removed: number;
  errors: string[];
};

type ServiceAccount = {
  project_id?: string;
  client_email?: string;
  private_key?: string;
};

let cachedToken: { token: string; expiresAt: number; clientEmail: string } | null = null;

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function readServiceAccount(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as ServiceAccount;
    }
    return null;
  } catch {
    return null;
  }
}

export function getFirebaseServerConfig(): {
  projectId: string;
  serviceAccount: ServiceAccount;
} | null {
  const serviceAccount = readServiceAccount();
  if (!serviceAccount?.client_email || !serviceAccount?.private_key) {
    return null;
  }
  const projectId =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() ||
    serviceAccount.project_id?.trim() ||
    "";
  if (!projectId) return null;
  return { projectId, serviceAccount };
}

async function getFirebaseAccessToken(
  serviceAccount: ServiceAccount,
): Promise<string> {
  const clientEmail = serviceAccount.client_email?.trim() ?? "";
  const privateKey = (serviceAccount.private_key ?? "").replace(/\\n/g, "\n");
  if (!clientEmail || !privateKey) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT is missing client_email or private_key.",
    );
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    cachedToken &&
    cachedToken.clientEmail === clientEmail &&
    cachedToken.expiresAt - 60 > now
  ) {
    return cachedToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const unsigned = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${unsigned}.${signature}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Firebase OAuth failed (${response.status}): ${errorText}`);
  }

  const tokenData = (await response.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (typeof tokenData.access_token !== "string") {
    throw new Error("Firebase OAuth did not return an access token.");
  }

  cachedToken = {
    token: tokenData.access_token,
    clientEmail,
    expiresAt: now + (Number(tokenData.expires_in) || 3600),
  };
  return tokenData.access_token;
}

function resolveHttpsLink(destination: string, origin?: string): string | null {
  const base =
    process.env.APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    origin?.trim() ||
    "";
  if (!base) return null;
  try {
    const url = new URL(destination, base);
    return url.protocol === "https:" ? url.toString() : null;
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

export async function sendFcmPushToSubscriptions({
  supabase,
  subscriptions,
  title,
  body,
  conversationId,
  messageId,
  tag,
  roleByUser,
  destinationOverride,
  origin,
}: {
  supabase: SupabaseClient<Database>;
  subscriptions: Array<{ id: string; user_id: string; fcm_token: string }>;
  title: string;
  body: string;
  conversationId: string;
  messageId?: string;
  tag: string;
  roleByUser: Map<string, string>;
  destinationOverride?: string;
  origin?: string;
}): Promise<FcmDeliveryResult> {
  const config = getFirebaseServerConfig();
  if (!config) {
    throw new Error(
      "Firebase server push is not configured. Set FIREBASE_SERVICE_ACCOUNT (and optionally FIREBASE_PROJECT_ID) in your server environment.",
    );
  }

  const accessToken = await getFirebaseAccessToken(config.serviceAccount);
  let sent = 0;
  let failed = 0;
  let removed = 0;
  const errors: string[] = [];

  for (const subscription of subscriptions) {
    const recipientRoute =
      roleByUser.get(subscription.user_id) === "user"
        ? "/user/inbox"
        : "/indox";
    const defaultDestination =
      conversationId && conversationId !== "announcement"
        ? `${recipientRoute}?conversationId=${encodeURIComponent(conversationId)}`
        : conversationId === "announcement" && recipientRoute === "/user/inbox"
          ? "/user/inbox?conversationId=announcement"
          : recipientRoute;
    const destination = isSafeRelativeDestination(destinationOverride)
      ? destinationOverride
      : defaultDestination;
    const absoluteLink = resolveHttpsLink(destination, origin);

    const webpush: Record<string, unknown> = {
      headers: { Urgency: "high" },
      notification: {
        title,
        body,
        icon: "/logo.png",
        badge: "/logo.png",
        tag,
        renotify: true,
      },
    };
    if (absoluteLink) {
      webpush.fcm_options = { link: absoluteLink };
    }

    const fcmResponse = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(config.projectId)}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: {
            token: subscription.fcm_token,
            notification: { title, body },
            data: {
              title,
              body,
              conversation_id: conversationId,
              message_id: messageId ?? "",
              destination,
              tag,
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
    console.error("FCM delivery failed:", {
      subscriptionId: subscription.id,
      status: fcmResponse.status,
      response: responseText,
    });

    if (shouldDeleteInvalidToken(fcmResponse.status, responseText)) {
      const { error: deleteError } = await supabase
        .from("push_subscriptions")
        .delete()
        .eq("id", subscription.id);
      if (!deleteError) removed++;
    }
  }

  return { sent, failed, removed, errors };
}
