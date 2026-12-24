"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

export default function PWARegister() {
  const [isOnline, setIsOnline] = useState(true);

  useEffect(() => {
    let active = true;

    void Promise.resolve().then(() => {
      if (active && typeof navigator !== "undefined") {
        setIsOnline(navigator.onLine);
      }
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/firebase-messaging-sw.js", { scope: "/" })
        .catch((error) => {
          console.error("Service worker registration failed:", error);
        });
    }

    return () => {
      active = false;
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 right-4 z-[200] mx-auto flex w-fit max-w-sm items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg sm:bottom-5 sm:left-5 sm:right-auto sm:mx-0"
    >
      <WifiOff size={14} className="shrink-0" aria-hidden="true" />
      <span>You are offline — showing cached content.</span>
    </div>
  );
}
