"use client";

import { useEffect, useState } from "react";
import { Bell, Check, LoaderCircle, RefreshCw, Send } from "lucide-react";
import {
  enablePushNotifications,
  getPushNotificationStatus,
  sendTestPushNotification,
} from "@/lib/notifications";

export default function EnableNotifications() {
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState<boolean | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [checkingStatus, setCheckingStatus] = useState(true);

  useEffect(() => {
    let active = true;
    void getPushNotificationStatus().then((status) => {
      if (!active) return;
      setEnabled(status.enabled);
      setPermission(status.permission);
      setCheckingStatus(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleEnable = async () => {
    if (loading || testing) return;
    setLoading(true);
    setMessage("");
    setSuccess(null);
    const result = await enablePushNotifications();
    setSuccess(result.success);
    setMessage(result.message);
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(Notification.permission);
    }
    if (result.success) setEnabled(true);
    setLoading(false);
  };

  const handleSendTest = async () => {
    if (loading || testing) return;
    setTesting(true);
    setMessage("");
    setSuccess(null);
    const result = await sendTestPushNotification();
    setSuccess(result.success);
    setMessage(result.message);
    setTesting(false);
  };

  const blocked = !checkingStatus && permission === "denied";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleEnable()}
          disabled={loading || testing || checkingStatus}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-70 ${
            enabled
              ? "border border-green-200 bg-green-50 text-green-700 hover:bg-green-100 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300 dark:hover:bg-green-500/20"
              : blocked
                ? "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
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
                : blocked
                  ? "Notifications blocked"
                  : "Enable notifications"}
        </button>

        {enabled && !checkingStatus && (
          <>
            <button
              type="button"
              onClick={() => void handleSendTest()}
              disabled={loading || testing}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-blue-400 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-70 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-200 dark:hover:border-blue-500"
            >
              {testing ? (
                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
              ) : (
                <Send size={15} aria-hidden="true" />
              )}
              {testing ? "Sending test..." : "Send test"}
            </button>
            <button
              type="button"
              onClick={() => void handleEnable()}
              disabled={loading || testing}
              aria-label="Refresh device notification token"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-600 transition hover:border-slate-300 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-70 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-300 dark:hover:border-slate-600"
            >
              <RefreshCw size={14} aria-hidden="true" />
              Sync
            </button>
          </>
        )}
      </div>

      {blocked && !message && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          Browser permission is blocked. Allow notifications for this site in your browser settings, then tap again.
        </p>
      )}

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
