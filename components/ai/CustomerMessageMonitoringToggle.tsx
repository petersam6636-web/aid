"use client";

import { useEffect, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  readStoredAiSettings,
  writeStoredAiSettings,
} from "@/lib/ai/config";

export default function CustomerMessageMonitoringToggle() {
  const { project } = useUserWorkspace();
  const userId = project.data?.user_id ?? "";
  const projectId = project.data?.id ?? "";

  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || !projectId) return;
    let active = true;

    const syncLocal = () => {
      if (!active) return;
      setEnabled(readStoredAiSettings(userId, projectId).customerMessageMonitoring);
    };
    queueMicrotask(syncLocal);

    // Sync from server ai_settings when the optional table is deployed
    const syncServer = async () => {
      try {
        const res = await fetch("/api/ai/settings", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as {
          customerMessageMonitoring?: boolean;
          persistedInDatabase?: boolean;
        };
        if (active && data.persistedInDatabase && typeof data.customerMessageMonitoring === "boolean") {
          setEnabled(data.customerMessageMonitoring);
          const current = readStoredAiSettings(userId, projectId);
          if (current.customerMessageMonitoring !== data.customerMessageMonitoring) {
            writeStoredAiSettings(userId, projectId, {
              ...current,
              customerMessageMonitoring: data.customerMessageMonitoring,
            });
          }
        }
      } catch {
        // Keep local preference if offline
      }
    };
    void syncServer();

    const onSettingsUpdated = () => syncLocal();
    window.addEventListener("buzaid:ai-settings-updated", onSettingsUpdated);
    return () => {
      active = false;
      window.removeEventListener("buzaid:ai-settings-updated", onSettingsUpdated);
    };
  }, [projectId, userId]);

  const handleToggle = async () => {
    if (!userId || !projectId || saving) return;
    const nextEnabled = !enabled;
    setEnabled(nextEnabled);
    setSaveNotice(null);
    setSaving(true);

    const current = readStoredAiSettings(userId, projectId);
    writeStoredAiSettings(userId, projectId, {
      ...current,
      customerMessageMonitoring: nextEnabled,
    });

    try {
      const res = await fetch("/api/ai/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerMessageMonitoring: nextEnabled }),
      });
      if (!res.ok) {
        setSaveNotice("Saved on this device.");
      } else {
        setSaveNotice(
          nextEnabled
            ? "Enabled for your BuzAid ai assistant."
            : "Disabled — monitoring and pop-ups are paused.",
        );
      }
    } catch {
      setSaveNotice("Saved on this device.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Sparkles
              size={14}
              aria-hidden="true"
              className="shrink-0 text-blue-600 dark:text-blue-400"
            />
            AI Customer Message Monitoring
          </p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Allow your existing BuzAid AI assistant to monitor customer conversations, identify messages requiring attention, and prepare suggested replies.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="AI Customer Message Monitoring"
          disabled={!userId || !projectId || saving}
          onClick={() => void handleToggle()}
          className={`relative mt-0.5 inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 ${
            enabled ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
          }`}
        >
          {saving ? (
            <Loader2
              size={12}
              className="mx-auto animate-spin text-white"
              aria-hidden="true"
            />
          ) : (
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                enabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          )}
        </button>
      </div>
      {saveNotice && (
        <p className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
          {saveNotice}
        </p>
      )}
    </div>
  );
}
