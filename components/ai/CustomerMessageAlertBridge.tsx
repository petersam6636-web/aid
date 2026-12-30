"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, MessageSquare, Sparkles, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  isAlertDismissed,
  markAlertDismissed,
  readStoredAiSettings,
  savePendingCustomerReplyDraft,
} from "@/lib/ai/config";

type AlertToast = {
  messageId: string;
  conversationId: string;
  customerName: string;
  preview: string;
  createdAt: string;
  priority: "high" | "normal" | "low";
  category: string;
  suggestedReply: string | null;
};

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function isViewingConversation(conversationId: string): boolean {
  if (typeof window === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  if (!window.location.pathname.startsWith("/user/inbox")) return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("conversationId") === conversationId;
}

/**
 * Headless listener for the EXISTING BuzAid ai assistant.
 * Renders NO floating button, NO second chat UI, and NO sidebar panel.
 * Subscribes to Realtime ONLY when AI Customer Message Monitoring is enabled.
 */
export default function CustomerMessageAlertBridge({
  userId,
}: {
  userId: string;
}) {
  const router = useRouter();
  const { project } = useUserWorkspace();
  const projectId = project.data?.id ?? "";

  const [monitoringEnabled, setMonitoringEnabled] = useState(false);
  const [alerts, setAlerts] = useState<AlertToast[]>([]);
  const seenIdsRef = useRef<Set<string>>(new Set());

  // Sync monitoring toggle from existing AiSettings (defaults strictly to false)
  useEffect(() => {
    if (!userId || !projectId) return;
    let active = true;

    const syncLocal = () => {
      if (!active) return;
      const stored = readStoredAiSettings(userId, projectId);
      setMonitoringEnabled(stored.enabled && stored.customerMessageMonitoring);
    };
    queueMicrotask(syncLocal);

    const onUpdated = () => syncLocal();
    window.addEventListener("buzaid:ai-settings-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("buzaid:ai-settings-updated", onUpdated);
    };
  }, [projectId, userId]);

  // Clear visible pop-ups immediately if the owner turns monitoring OFF
  useEffect(() => {
    if (!monitoringEnabled) {
      queueMicrotask(() => setAlerts([]));
    }
  }, [monitoringEnabled]);

  const handleIncomingMessage = useCallback(
    async (payload: {
      id?: string;
      conversation_id?: string;
      sender_id?: string;
      content?: string | null;
      attachments?: unknown;
      user_deleted?: boolean;
    }) => {
      if (!monitoringEnabled || !projectId) return;
      const messageId = payload.id ?? "";
      const conversationId = payload.conversation_id ?? "";
      const senderId = payload.sender_id ?? "";

      if (
        !messageId ||
        !conversationId ||
        conversationId === "announcement" ||
        !senderId ||
        senderId === "announcement" ||
        senderId === userId ||
        payload.user_deleted
      ) {
        return;
      }

      const hasText = Boolean(payload.content?.trim());
      const hasAttachment =
        Array.isArray(payload.attachments) && payload.attachments.length > 0;
      if (!hasText && !hasAttachment) return;

      if (
        seenIdsRef.current.has(messageId) ||
        isAlertDismissed(userId, projectId, messageId) ||
        isViewingConversation(conversationId)
      ) {
        return;
      }
      seenIdsRef.current.add(messageId);

      try {
        const res = await fetch("/api/ai/message-alert", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            messageId,
            customerMessageMonitoring: true,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<AlertToast> & {
          skipped?: boolean;
          needsReply?: boolean;
        };
        if (data.skipped || !data.needsReply || data.priority === "low") {
          return;
        }
        if (!data.messageId || !data.conversationId) return;

        setAlerts((prev) => {
          if (prev.some((item) => item.messageId === data.messageId)) return prev;
          const next: AlertToast = {
            messageId: data.messageId!,
            conversationId: data.conversationId!,
            customerName: data.customerName || "Customer",
            preview: data.preview || "New message",
            createdAt: data.createdAt || new Date().toISOString(),
            priority: data.priority === "high" ? "high" : "normal",
            category: data.category || "Customer message",
            suggestedReply:
              typeof data.suggestedReply === "string"
                ? data.suggestedReply
                : null,
          };
          return [next, ...prev].slice(0, 3);
        });
      } catch {
        // Silently ignore transient network failures without interrupting messaging
      }
    },
    [monitoringEnabled, projectId, userId],
  );

  // Subscribe to Supabase Realtime ONLY when monitoring is explicitly enabled
  useEffect(() => {
    if (!monitoringEnabled || !userId || !projectId) return;
    const supabase = createClient();
    let active = true;
    const ownedConversationIds = new Set<string>();

    const loadMemberships = async () => {
      const { data } = await supabase
        .from("conversation_members")
        .select("conversation_id")
        .eq("project_id", projectId)
        .eq("user_id", userId)
        .limit(300);

      if (!active) return;
      for (const row of data ?? []) {
        if (row.conversation_id && row.conversation_id !== "announcement") {
          ownedConversationIds.add(row.conversation_id);
        }
      }
    };
    void loadMemberships();

    const channel = supabase
      .channel(`buzaid-ai-alerts:${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
        },
        (event) => {
          if (!active) return;
          const row = event.new as {
            id?: string;
            conversation_id?: string;
            sender_id?: string;
            content?: string | null;
            attachments?: unknown;
            user_deleted?: boolean;
          };
          if (!row?.conversation_id) return;
          if (ownedConversationIds.has(row.conversation_id)) {
            void handleIncomingMessage(row);
          } else {
            // Re-check membership once in case this is a brand-new customer conversation
            void (async () => {
              const { data } = await supabase
                .from("conversation_members")
                .select("conversation_id")
                .eq("project_id", projectId)
                .eq("user_id", userId)
                .eq("conversation_id", row.conversation_id!)
                .maybeSingle();
              if (active && data?.conversation_id) {
                ownedConversationIds.add(data.conversation_id);
                void handleIncomingMessage(row);
              }
            })();
          }
        },
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [handleIncomingMessage, monitoringEnabled, projectId, userId]);

  if (!monitoringEnabled || alerts.length === 0) {
    return null;
  }

  const dismiss = (messageId: string) => {
    markAlertDismissed(userId, projectId, messageId);
    setAlerts((prev) => prev.filter((item) => item.messageId !== messageId));
  };

  const openReply = (alert: AlertToast) => {
    if (alert.suggestedReply) {
      savePendingCustomerReplyDraft(alert.conversationId, alert.suggestedReply);
    }
    setAlerts((prev) => prev.filter((item) => item.messageId !== alert.messageId));
    router.push(
      `/user/inbox?conversationId=${encodeURIComponent(alert.conversationId)}`,
    );
  };

  return (
    <div
      aria-live="polite"
      aria-label="Customer message alerts from BuzAid ai"
      className="pointer-events-none fixed inset-x-3 top-3 z-[180] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-5 sm:top-20 sm:w-[360px]"
    >
      {alerts.map((alert) => {
        const isHigh = alert.priority === "high";
        return (
          <article
            key={alert.messageId}
            role="status"
            className={`pointer-events-auto w-full rounded-2xl border bg-white p-3.5 shadow-xl dark:bg-[#111C2E] ${
              isHigh
                ? "border-red-200 dark:border-red-500/40"
                : "border-slate-200 dark:border-[#253247]"
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      isHigh
                        ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
                        : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                    }`}
                  >
                    {isHigh ? (
                      <AlertTriangle size={10} aria-hidden="true" />
                    ) : (
                      <Sparkles size={10} aria-hidden="true" />
                    )}
                    {isHigh ? "High priority" : "Needs reply"}
                  </span>
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    {formatTime(alert.createdAt)}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                  {alert.customerName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(alert.messageId)}
                aria-label="Dismiss notification"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#172A46] dark:hover:text-white"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
              {alert.preview}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => openReply(alert)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-white transition ${
                  isHigh
                    ? "bg-red-600 hover:bg-red-700"
                    : "bg-blue-600 hover:bg-blue-700"
                }`}
              >
                <MessageSquare size={13} aria-hidden="true" />
                Reply
              </button>
              <button
                type="button"
                onClick={() => dismiss(alert.messageId)}
                className="inline-flex min-h-8 items-center rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
              >
                Dismiss
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
}
