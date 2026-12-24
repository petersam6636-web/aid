"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/useApp";
import {
  listenForForegroundMessages,
  syncPushSubscriptionIfGranted,
} from "@/lib/notifications";

export default function PushNotificationListener() {
  const { userId, authReady } = useApp();

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void listenForForegroundMessages(() => {
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
    }).then((listener) => {
      if (!active) {
        listener();
        return;
      }
      unsubscribe = listener;
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !userId) return;
    void syncPushSubscriptionIfGranted();
  }, [authReady, userId]);

  return null;
}
