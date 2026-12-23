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

      const registration = await navigator.serviceWorker
        ?.getRegistration("/firebase-messaging-sw.js");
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
  return "Push notifications could not be enabled.";
}

export async function enablePushNotifications(): Promise<NotificationRegistrationResult> {
  try {
    const supabase = createClient();
    const { data: authData, error: authError } =
      await supabase.auth.getUser();
    if (authError) throw authError;
    if (!authData.user) throw new Error("Please sign in first.");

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

    const messaging = await getFirebaseMessaging();
    if (!messaging) {
      throw new Error("Firebase messaging is unavailable in this browser.");
    }

    const vapidKey = process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY;
    const requiredFirebaseConfig = {
      apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
      authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
      storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    };
    const missingFirebaseConfig = Object.entries(requiredFirebaseConfig)
      .filter(([, value]) => !value)
      .map(([key]) => key);
    if (missingFirebaseConfig.length > 0) {
      throw new Error(
        `Firebase client configuration is missing: ${missingFirebaseConfig.join(", ")}.`,
      );
    }
    if (!vapidKey) {
      throw new Error("Firebase VAPID key is missing (NEXT_PUBLIC_FIREBASE_VAPID_KEY).");
    }

    const registration = await navigator.serviceWorker.register(
      "/firebase-messaging-sw.js",
      { scope: "/" },
    );
    await navigator.serviceWorker.ready;

    let token: string;
    try {
      token = await getToken(messaging, {
        vapidKey,
        serviceWorkerRegistration: registration,
      });
    } catch (error) {
      throw new Error(`Firebase could not create a device token: ${describeError(error)}`);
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
  } catch (error) {
    console.error("Could not register push notifications:", error);
    return {
      success: false,
      message: describeError(error),
    };
  }
}

export async function listenForForegroundMessages(
  callback: (payload: unknown) => void,
): Promise<() => void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return () => {};
  return onMessage(messaging, (payload) => {
    callback(payload);
    if (
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted"
    ) {
      const data =
        payload && typeof payload === "object" && "data" in payload
          ? (payload as { data?: Record<string, string> }).data
          : undefined;
      const notification = payload.notification;
      const title = data?.title || notification?.title || "Buzaid notification";
      const body = data?.body || notification?.body || "You have a new update.";
      const destination = data?.destination || "/indox";
      const browserNotification = new Notification(title, {
        body,
        icon: "/logo.png",
        tag: data?.conversation_id
          ? `buzaid-chat-${data.conversation_id}`
          : "buzaid-message",
        data: { destination },
      });
      browserNotification.onclick = () => {
        browserNotification.close();
        window.focus();
        window.location.assign(destination);
      };
    }
  });
}
