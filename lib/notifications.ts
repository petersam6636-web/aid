"use client";

import { getToken, onMessage } from "firebase/messaging";
import { createClient } from "@/lib/supabase/client";
import { getFirebaseMessaging } from "@/lib/firebase";

export type NotificationRegistrationResult = {
  success: boolean;
  message: string;
};

export type PushNotificationStatus = {
  enabled: boolean;
  permission: NotificationPermission;
};

export type PushTriggerPayload =
  | {
      action: "message";
      conversationId: string;
      messageId?: string | null;
      recipientId?: string | null;
      content: string | null;
      hasAttachments: boolean;
    }
  | {
      action: "broadcast";
      content: string;
      recipientIds: string[];
    }
  | {
      action: "admin_announcement";
      content: string;
      adminMessageId?: string | null;
    }
  | {
      action: "self_message";
      source: "messages" | "user_messages";
      messageId: string;
    };

const shownNotificationKeys = new Set<string>();

export function hasShownNotificationKey(key: string): boolean {
  return Boolean(key) && shownNotificationKeys.has(key);
}

export function markNotificationKeyShown(key: string): boolean {
  if (!key) return true;
  if (shownNotificationKeys.has(key)) return false;
  shownNotificationKeys.add(key);
  if (shownNotificationKeys.size > 300) {
    const oldest = shownNotificationKeys.values().next().value;
    if (oldest) shownNotificationKeys.delete(oldest);
  }
  return true;
}

export async function showBrowserNotification({
  title,
  body,
  destination = "/indox",
  conversationId = "",
  tag,
  dedupeKey,
}: {
  title: string;
  body: string;
  destination?: string;
  conversationId?: string;
  tag?: string;
  dedupeKey?: string;
}): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  if (dedupeKey && !markNotificationKeyShown(dedupeKey)) {
    return false;
  }

  const resolvedTag =
    tag ||
    (conversationId ? `buzaid-chat-${conversationId}` : "buzaid-message");
  const options: NotificationOptions = {
    body,
    icon: "/logo.png",
    badge: "/logo.png",
    tag: resolvedTag,
    data: { destination, conversationId },
  };

  try {
    const browserNotification = new Notification(title, options);
    browserNotification.onclick = () => {
      browserNotification.close();
      window.focus();
      window.location.assign(destination);
    };
    return true;
  } catch {
    // Mobile browsers (e.g., Android Chrome) require serviceWorker.showNotification
    const registration = await getFirebaseServiceWorkerRegistration();
    if (!registration) return false;
    await registration.showNotification(title, options);
    return true;
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) {
    const record = error as {
      message?: unknown;
      details?: unknown;
      hint?: unknown;
      code?: unknown;
    };
    const message = typeof record.message === "string" ? record.message : "";
    const code = typeof record.code === "string" ? record.code : "";
    const details = typeof record.details === "string" ? record.details : "";
    const hint = typeof record.hint === "string" ? record.hint : "";
    const parts = [message, code ? `Code: ${code}` : "", details, hint].filter(Boolean);
    if (parts.length > 0) return parts.join(" | ");
  }
  return "Push notifications could not be enabled.";
}

async function getFirebaseServiceWorkerRegistration(): Promise<
  ServiceWorkerRegistration | undefined
> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return undefined;
  }
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    return (
      registrations.find((reg) =>
        [reg.active, reg.waiting, reg.installing].some((worker) =>
          worker?.scriptURL.includes("firebase-messaging-sw.js"),
        ),
      ) ?? (await navigator.serviceWorker.getRegistration("/"))
    );
  } catch {
    return undefined;
  }
}

async function registerAndWaitForServiceWorker(): Promise<ServiceWorkerRegistration> {
  const params = new URLSearchParams();
  const entries: Record<string, string | undefined> = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  for (const [key, value] of Object.entries(entries)) {
    if (value?.trim()) params.set(key, value.trim());
  }
  const query = params.toString();
  const swUrl = query
    ? `/firebase-messaging-sw.js?${query}`
    : "/firebase-messaging-sw.js";

  const registration = await navigator.serviceWorker.register(swUrl, {
    scope: "/",
  });

  if (registration.active) {
    return registration;
  }

  const worker = registration.installing ?? registration.waiting;
  if (worker) {
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      if (worker.state === "activated") {
        done();
        return;
      }
      worker.addEventListener("statechange", () => {
        if (worker.state === "activated" || worker.state === "redundant") {
          done();
        }
      });
      window.setTimeout(done, 4_000);
    });
  }

  return navigator.serviceWorker.ready;
}

function getMissingFirebaseEnvVars(): string[] {
  const requiredFirebaseConfig = {
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID:
      process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET:
      process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  };
  return Object.entries(requiredFirebaseConfig)
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key);
}

async function registerTokenForCurrentUser(): Promise<NotificationRegistrationResult> {
  const supabase = createClient();
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) throw new Error("Please sign in first.");

  const missingVars = getMissingFirebaseEnvVars();
  if (missingVars.length > 0) {
    throw new Error(
      `Firebase client configuration is missing: ${missingVars.join(", ")}.`,
    );
  }

  const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim();
  if (!vapidKey) {
    throw new Error(
      "Firebase VAPID key is missing (NEXT_PUBLIC_FIREBASE_VAPID_KEY).",
    );
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) {
    throw new Error("Firebase messaging is unavailable in this browser.");
  }

  const registration = await registerAndWaitForServiceWorker();

  let token: string;
  try {
    token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
  } catch (error) {
    throw new Error(
      `Firebase could not create a device token: ${describeError(error)}`,
    );
  }
  if (!token) throw new Error("Unable to obtain the device push token.");

  const { error: saveError } = await supabase
    .from("push_subscriptions")
    .upsert(
      {
        user_id: authData.user.id,
        fcm_token: token,
        device_name: navigator.userAgent,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "fcm_token" },
    );
  if (saveError) throw saveError;

  return {
    success: true,
    message: "Buzaid notifications enabled successfully.",
  };
}

export async function getPushNotificationStatus(): Promise<PushNotificationStatus> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return { enabled: false, permission: "default" };
  }

  const permission = Notification.permission;
  if (permission !== "granted") {
    return { enabled: false, permission };
  }

  try {
    const supabase = createClient();
    const { data: authData } = await supabase.auth.getUser();
    if (!authData.user) return { enabled: false, permission };

    const registration = await getFirebaseServiceWorkerRegistration();
    if (!registration) return { enabled: false, permission };

    const { count, error } = await supabase
      .from("push_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", authData.user.id);
    return {
      enabled: !error && (count ?? 0) > 0,
      permission,
    };
  } catch {
    return { enabled: false, permission };
  }
}

export async function enablePushNotifications(): Promise<NotificationRegistrationResult> {
  try {
    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      throw new Error("Your browser does not support push notifications.");
    }

    if (!window.isSecureContext) {
      throw new Error(
        "Push notifications require HTTPS or a secure localhost address.",
      );
    }

    if (Notification.permission === "denied") {
      throw new Error(
        "Notifications are blocked. Enable them in your browser settings.",
      );
    }

    const permission =
      Notification.permission === "granted"
        ? Notification.permission
        : await Notification.requestPermission();
    if (permission !== "granted") {
      throw new Error("Notification permission was denied.");
    }

    return await registerTokenForCurrentUser();
  } catch (error) {
    console.error("Could not register push notifications:", error);
    return {
      success: false,
      message: describeError(error),
    };
  }
}

export async function syncPushSubscriptionIfGranted(): Promise<void> {
  if (
    typeof window === "undefined" ||
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !window.isSecureContext ||
    Notification.permission !== "granted"
  ) {
    return;
  }
  if (getMissingFirebaseEnvVars().length > 0) return;
  if (!process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim()) return;

  try {
    await registerTokenForCurrentUser();
  } catch (error) {
    console.warn("Could not auto-sync push subscription:", error);
  }
}

export async function sendTestPushNotification(): Promise<NotificationRegistrationResult> {
  try {
    const response = await fetch("/api/push-notification", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "test" }),
    });
    const data = (await response.json().catch(() => null)) as {
      success?: boolean;
      sent?: number;
      failed?: number;
      error?: string;
    } | null;

    if (!response.ok || !data?.success) {
      return {
        success: false,
        message:
          data?.error ||
          "Could not deliver the test notification. Check Firebase server configuration.",
      };
    }

    return {
      success: true,
      message: `Test notification sent to ${data.sent ?? 1} device${(data.sent ?? 1) === 1 ? "" : "s"}.`,
    };
  } catch (error) {
    return {
      success: false,
      message: describeError(error),
    };
  }
}

export function triggerPushNotification(payload: PushTriggerPayload): void {
  if (typeof window === "undefined") return;
  void fetch("/api/push-notification", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    keepalive: true,
  })
    .then(async (response) => {
      const data = (await response.json().catch(() => null)) as {
        success?: boolean;
        sent?: number;
        failed?: number;
        reason?: string;
        error?: string;
      } | null;
      if (!response.ok) {
        console.warn(
          "Push notification API error:",
          response.status,
          data?.error || data?.reason || response.statusText,
        );
      } else if (data && data.sent === 0 && data.reason) {
        console.info("Push notification skipped:", data.reason);
      }
    })
    .catch((error: unknown) => {
      console.warn("Background push trigger failed:", error);
    });
}

export async function listenForForegroundMessages(
  callback: (payload: unknown) => void,
): Promise<() => void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return () => {};
  return onMessage(messaging, (payload) => {
    callback(payload);

    const data =
      payload && typeof payload === "object" && "data" in payload
        ? (payload as { data?: Record<string, string> }).data
        : undefined;
    const notification = payload.notification;
    const title = data?.title || notification?.title || "Buzaid notification";
    const body = data?.body || notification?.body || "You have a new update.";
    const conversationId = data?.conversation_id || "";
    const messageId = data?.message_id || "";
    const destination =
      data?.destination ||
      (conversationId && conversationId !== "announcement"
        ? `/indox?conversationId=${encodeURIComponent(conversationId)}`
        : "/indox");
    const tag =
      data?.tag ||
      (messageId
        ? `buzaid-msg-${messageId}`
        : conversationId
          ? `buzaid-chat-${conversationId}`
          : "buzaid-message");
    const dedupeKey = messageId
      ? `msg:${messageId}`
      : conversationId === "announcement"
        ? `announcement:${body}`
        : undefined;

    void showBrowserNotification({
      title,
      body,
      destination,
      conversationId,
      tag,
      dedupeKey,
    });
  });
}
