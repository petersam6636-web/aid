"use client";

import { getToken, onMessage } from "firebase/messaging";
import { createClient } from "@/lib/supabase/client";
import { getFirebaseMessaging } from "@/lib/firebase";

export type NotificationRegistrationResult = {
  success: boolean;
  message: string;
};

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
    if (!vapidKey) {
      throw new Error("Firebase push configuration is incomplete.");
    }

    const registration = await navigator.serviceWorker.register(
      "/firebase-messaging-sw.js",
    );

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });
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
      message:
        error instanceof Error
          ? error.message
          : "Push notifications could not be enabled.",
    };
  }
}

export async function listenForForegroundMessages(
  callback: (payload: unknown) => void,
): Promise<() => void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return () => {};
  return onMessage(messaging, callback);
}
