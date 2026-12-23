"use client";

import { useEffect, useState } from "react";
import { Bell, Check, LoaderCircle } from "lucide-react";
import {
  enablePushNotifications,
  getPushNotificationStatus,
} from "@/lib/notifications";

export default function EnableNotifications() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);

  useEffect(() => {
    let active = true;
    void getPushNotificationStatus().then((status) => {
      if (!active) return;
      setEnabled(status.enabled);
      setCheckingStatus(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnable = async () => {
    if (loading) return;
    setLoading(true);
    setMessage("");
    setSuccess(null);
    const result = await enablePushNotifications();
    setSuccess(result.success);
    setMessage(result.message);
    if (result.success) setEnabled(true);
    setLoading(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => void handleEnable()}
        disabled={loading || checkingStatus || enabled}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-70 ${
          enabled
            ? "border border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
            : "bg-blue-600 text-white hover:bg-blue-700"
        }`}
      >
        {loading ? (
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
        ) : enabled ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <Bell size={16} aria-hidden="true" />
        )}
        {checkingStatus
          ? "Checking..."
          : loading
            ? "Enabling..."
            : enabled
              ? "Notifications enabled"
              : "Enable notifications"}
      </button>
      {message && (
        <p
          role={success ? "status" : "alert"}
          className={`text-sm ${
            success
              ? "text-green-700 dark:text-green-400"
              : "text-red-600 dark:text-red-300"
          }`}
        >
          {message}
        </p>
      )}
    </div>
  );
}
