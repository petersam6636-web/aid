"use client";

import { useState } from "react";
import { Bell, LoaderCircle } from "lucide-react";
import { enablePushNotifications } from "@/lib/notifications";

export default function EnableNotifications() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState<boolean | null>(null);

  const handleEnable = async () => {
    if (loading) return;
    setLoading(true);
    setMessage("");
    setSuccess(null);
    const result = await enablePushNotifications();
    setSuccess(result.success);
    setMessage(result.message);
    setLoading(false);
  };

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => void handleEnable()}
        disabled={loading}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? (
          <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
        ) : (
          <Bell size={16} aria-hidden="true" />
        )}
        {loading ? "Enabling..." : "Enable notifications"}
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
