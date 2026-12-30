"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Clock,
  LoaderCircle,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  showBrowserNotification,
  triggerPushNotification,
} from "@/lib/notifications";
import {
  getAIMonitoringSettings,
  hasRemindedForKey,
  isMessageDismissed,
  markMessageDismissed,
  markRemindedForKey,
  savePendingReplyDraft,
  subscribeToAIMonitoringSettings,
} from "@/lib/ai/settings";
import {
  AI_QUICK_PROMPTS,
  defaultAIMonitoringSettings,
  type AIMonitoringSettings,
  type AIReminderPopup,
  type AISummaryResponse,
  type AnalyzedMessageResult,
  type MessagePriority,
  type UnansweredConversationItem,
} from "@/lib/ai/types";

type HistoryMessage = {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string | null;
  is_read: boolean;
  created_at: string;
};

type ActiveReplyContext = {
  conversationId: string;
  customerName: string;
  priority: MessagePriority;
  category: string;
  reason: string;
  suggestedReply: string | null;
  messageId?: string;
};

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatWaitingLabel(minutes: number): string {
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m waiting`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem > 0 ? `${hours}h ${rem}m waiting` : `${hours}h waiting`;
}

function isViewingConversation(conversationId: string): boolean {
  if (typeof window === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  const { pathname, search } = window.location;
  if (!pathname.startsWith("/user/inbox")) return false;
  const params = new URLSearchParams(search);
  return params.get("conversationId") === conversationId;
}

function PriorityBadge({ priority }: { priority: MessagePriority }) {
  if (priority === "high") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300">
        <AlertTriangle size={11} aria-hidden="true" />
        High priority
      </span>
    );
  }
  if (priority === "low") {
    return (
      <span className="inline-flex shrink-0 items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300">
        Low
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
      Normal
    </span>
  );
}

function StatusTag({ item }: { item: UnansweredConversationItem }) {
  if (item.status === "follow_up") {
    return (
      <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        Follow-up ({item.followUpCount})
      </span>
    );
  }
  if (item.status === "read_unanswered") {
    return (
      <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
        Read, unanswered
      </span>
    );
  }
  if (item.status === "unread") {
    return (
      <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
        {item.unreadCount} unread
      </span>
    );
  }
  return (
    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
      Answered
    </span>
  );
}

export default function BuzaidAIMonitor({ userId }: { userId: string }) {
  const pathname = usePathname();
  const supabase = useMemo(() => createClient(), []);
  const { project } = useUserWorkspace();

  const [settings, setSettings] = useState<AIMonitoringSettings>(
    defaultAIMonitoringSettings,
  );
  const [settingsReady, setSettingsReady] = useState(false);

  // Active real-time priority pop-ups (max 3 shown cleanly)
  const [alerts, setAlerts] = useState<AnalyzedMessageResult[]>([]);
  const [reminderPopup, setReminderPopup] = useState<AIReminderPopup | null>(
    null,
  );

  // Quick Reply drawer state
  const [replyTarget, setReplyTarget] = useState<ActiveReplyContext | null>(
    null,
  );
  const [replyHistory, setReplyHistory] = useState<HistoryMessage[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftStatus, setDraftStatus] = useState<
    "suggested" | "edited" | "rejected" | "none"
  >("none");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const replyInputRef = useRef<HTMLTextAreaElement>(null);

  // Inbox Summary assistant panel state
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantQuery, setAssistantQuery] = useState("");
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AISummaryResponse | null>(null);
  const [awaitingCount, setAwaitingCount] = useState(0);

  const analyzedIdsRef = useRef<Set<string>>(new Set());
  const settingsRef = useRef<AIMonitoringSettings>(settings);
  const projectIdRef = useRef<string | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    projectIdRef.current = project.data?.id ?? null;
  }, [project.data?.id]);

  // Sync persisted AI monitoring settings
  useEffect(() => {
    const sync = () => {
      const next = getAIMonitoringSettings(userId);
      setSettings(next);
      setSettingsReady(true);
      if (!next.enabled) {
        setAlerts([]);
        setReminderPopup(null);
      }
    };
    sync();
    return subscribeToAIMonitoringSettings(sync);
  }, [userId]);

  // Analyze a single incoming unread customer message via secure backend route
  const analyzeIncomingMessage = useCallback(
    async (conversationId: string, messageId: string) => {
      const currentSettings = settingsRef.current;
      if (!currentSettings.enabled) return;
      if (!conversationId || conversationId === "announcement" || !messageId) {
        return;
      }
      if (analyzedIdsRef.current.has(messageId)) return;
      if (isMessageDismissed(userId, messageId)) return;
      if (isViewingConversation(conversationId)) return;

      analyzedIdsRef.current.add(messageId);
      if (analyzedIdsRef.current.size > 400) {
        const oldest = analyzedIdsRef.current.values().next().value;
        if (oldest) analyzedIdsRef.current.delete(oldest);
      }

      try {
        const response = await fetch("/api/ai/analyze-message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationId,
            messageId,
            generateDraft: currentSettings.replySuggestions,
          }),
        });
        if (!response.ok) return;

        const result = (await response.json()) as AnalyzedMessageResult;
        if (!settingsRef.current.enabled) return;
        if (result.skippedReason || !result.needsReply || result.alreadyAnswered) {
          return;
        }
        if (result.priority === "low") return;
        if (result.priority === "high" && !settingsRef.current.highPriorityAlerts) {
          return;
        }
        if (
          result.priority === "normal" &&
          !settingsRef.current.normalPriorityAlerts
        ) {
          return;
        }
        if (isViewingConversation(conversationId)) return;
        if (isMessageDismissed(userId, result.messageId)) return;

        // Add in-app popup (deduplicated by messageId)
        if (settingsRef.current.inAppPopups) {
          setAlerts((current) => {
            if (current.some((item) => item.messageId === result.messageId)) {
              return current;
            }
            return [result, ...current].slice(0, 3);
          });
        }

        // Optional browser notification (when enabled & permission granted)
        if (settingsRef.current.browserNotifications) {
          const prefix =
            result.priority === "high" ? "High priority · " : "";
          void showBrowserNotification({
            title: `${prefix}${result.customerName}`,
            body: result.messagePreview || "New customer message needs your reply.",
            destination: `/user/inbox?conversationId=${encodeURIComponent(result.conversationId)}`,
            conversationId: result.conversationId,
            tag: `buzaid-ai-${result.messageId}`,
            dedupeKey: `ai:${result.messageId}`,
          });
        }

        // Optional existing push relay (respects existing push setup)
        if (
          settingsRef.current.pushNotifications &&
          result.priority === "high"
        ) {
          triggerPushNotification({
            action: "self_message",
            source: "messages",
            messageId: result.messageId,
          });
        }
      } catch (error) {
        console.warn("BuzAid AI message analysis unavailable:", error);
      }
    },
    [userId],
  );

  // Real-time monitoring subscription ONLY on business conversations when AI monitoring is enabled
  useEffect(() => {
    if (!settingsReady || !settings.enabled) return;

    let active = true;
    let messageChannel: ReturnType<typeof supabase.channel> | null = null;
    let membershipChannel: ReturnType<typeof supabase.channel> | null = null;
    let subscribedKey = "";

    const removeMessageChannel = () => {
      if (messageChannel) {
        void supabase.removeChannel(messageChannel);
        messageChannel = null;
        subscribedKey = "";
      }
    };

    const subscribeToConversations = async () => {
      try {
        let projectId = projectIdRef.current;
        if (!projectId) {
          const { data: proj } = await supabase
            .from("project")
            .select("id")
            .eq("user_id", userId)
            .maybeSingle();
          projectId = proj?.id ?? null;
          projectIdRef.current = projectId;
        }
        if (!active || !projectId) return;

        const { data: memberRows, error } = await supabase
          .from("conversation_members")
          .select("conversation_id")
          .eq("project_id", projectId)
          .eq("user_id", userId)
          .limit(60);
        if (!active || error) return;

        const conversationIds = [
          ...new Set(
            (memberRows ?? [])
              .map((row) => row.conversation_id)
              .filter(
                (id): id is string => Boolean(id) && id !== "announcement",
              ),
          ),
        ].sort();

        const nextKey = conversationIds.join(",");
        if (nextKey === subscribedKey) return;
        removeMessageChannel();
        if (conversationIds.length === 0) return;

        const channel = supabase.channel(`buzaid-ai-monitor:${userId}`);
        for (const conversationId of conversationIds) {
          channel.on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "messages",
              filter: `conversation_id=eq.${conversationId}`,
            },
            (payload) => {
              if (!active || !settingsRef.current.enabled) return;
              const record = payload.new as Record<string, unknown>;
              const senderId =
                typeof record.sender_id === "string" ? record.sender_id : "";
              const messageId = typeof record.id === "string" ? record.id : "";
              const isRead = record.is_read === true;
              const deleted = record.user_deleted === true;
              if (!messageId || !senderId || senderId === userId || isRead || deleted) {
                return;
              }
              void analyzeIncomingMessage(conversationId, messageId);
            },
          );
        }
        messageChannel = channel.subscribe();
        subscribedKey = nextKey;
      } catch (err) {
        console.warn("Could not start BuzAid AI monitor:", err);
      }
    };

    membershipChannel = supabase
      .channel(`buzaid-ai-memberships:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "conversation_members",
          filter: `user_id=eq.${userId}`,
        },
        () => {
          if (active && settingsRef.current.enabled) {
            void subscribeToConversations();
          }
        },
      )
      .subscribe();

    void subscribeToConversations();

    const onVisibility = () => {
      if (document.visibilityState === "visible" && settingsRef.current.enabled) {
        void subscribeToConversations();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisibility);
      removeMessageChannel();
      if (membershipChannel) {
        void supabase.removeChannel(membershipChannel);
        membershipChannel = null;
      }
    };
  }, [analyzeIncomingMessage, settings.enabled, settingsReady, supabase, userId]);

  // Intelligent unanswered-conversation reminder check
  useEffect(() => {
    if (!settingsReady || !settings.enabled || !settings.unansweredReminders) {
      return;
    }

    let active = true;
    const checkReminders = async () => {
      if (!active || !settingsRef.current.enabled || !settingsRef.current.unansweredReminders) {
        return;
      }
      try {
        const response = await fetch("/api/ai/inbox-summary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "reminders",
            minWaitingMinutes: settingsRef.current.reminderMinutes,
          }),
        });
        if (!response.ok || !active) return;

        const data = (await response.json()) as AISummaryResponse;
        setAwaitingCount(data.counts.awaitingReply);

        const urgentOrWaiting = data.items.filter(
          (item) =>
            item.status !== "answered" &&
            !hasRemindedForKey(userId, `${item.conversationId}:${item.latestMessageId}`),
        );
        if (urgentOrWaiting.length === 0) return;

        const highItem = urgentOrWaiting.find((item) => item.priority === "high");
        const followUpItem = urgentOrWaiting.find((item) => item.isFollowUp);
        const topPriority: MessagePriority = highItem ? "high" : "normal";

        if (topPriority === "high" && !settingsRef.current.highPriorityAlerts) {
          return;
        }
        if (
          topPriority === "normal" &&
          !settingsRef.current.normalPriorityAlerts
        ) {
          return;
        }

        const title = highItem
          ? "Important message awaiting reply"
          : followUpItem
            ? "Customer followed up"
            : "Conversations awaiting reply";
        const message =
          highItem && urgentOrWaiting.length === 1
            ? `${highItem.customerName}: ${highItem.reason}`
            : followUpItem && urgentOrWaiting.length === 1
              ? `${followUpItem.customerName} has followed up on an unanswered message.`
              : `You have ${urgentOrWaiting.length} customer conversation${urgentOrWaiting.length === 1 ? "" : "s"} awaiting replies.`;

        const reminderId = `rem:${urgentOrWaiting.map((i) => i.latestMessageId).sort().join(",")}`;
        for (const item of urgentOrWaiting) {
          markRemindedForKey(userId, `${item.conversationId}:${item.latestMessageId}`);
        }

        if (settingsRef.current.inAppPopups) {
          setReminderPopup({
            id: reminderId,
            title,
            message,
            priority: topPriority,
            count: urgentOrWaiting.length,
            conversationIds: urgentOrWaiting.map((i) => i.conversationId),
            createdAt: new Date().toISOString(),
          });
        }

        if (settingsRef.current.browserNotifications) {
          void showBrowserNotification({
            title,
            body: message,
            destination: "/user/inbox",
            tag: "buzaid-ai-reminder",
            dedupeKey: reminderId,
          });
        }
      } catch {
        // Silent retry on next gentle interval
      }
    };

    const initialTimer = window.setTimeout(() => void checkReminders(), 20_000);
    const interval = window.setInterval(() => void checkReminders(), 120_000);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(interval);
    };
  }, [settings.enabled, settings.reminderMinutes, settings.unansweredReminders, settingsReady, userId]);

  // Dismiss a popup WITHOUT marking any message as read or answered
  const dismissAlert = (messageId: string) => {
    markMessageDismissed(userId, messageId);
    setAlerts((current) => current.filter((item) => item.messageId !== messageId));
  };

  // Open Quick Reply drawer for any alert or AI summary item
  const openQuickReply = async (context: ActiveReplyContext) => {
    setReplyTarget(context);
    setReplyFeedback(null);
    setHistoryError(null);
    setHistoryLoading(true);
    setReplyHistory([]);

    if (settings.replySuggestions && context.suggestedReply) {
      setDraftText(context.suggestedReply);
      setDraftStatus("suggested");
    } else {
      setDraftText("");
      setDraftStatus("none");
    }

    try {
      const res = await fetch(
        `/api/ai/reply?conversationId=${encodeURIComponent(context.conversationId)}`,
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Could not load conversation history.",
        );
      }
      setReplyHistory(Array.isArray(data.messages) ? data.messages : []);
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? error.message
          : "Could not load conversation history.",
      );
    } finally {
      setHistoryLoading(false);
      window.setTimeout(() => replyInputRef.current?.focus(), 60);
    }
  };

  const handleSendApprovedReply = async () => {
    if (!replyTarget || sendingReply) return;
    const content = draftText.trim();
    if (!content) return;

    setSendingReply(true);
    setReplyFeedback(null);
    try {
      const res = await fetch("/api/ai/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: replyTarget.conversationId,
          content,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success || !data?.message) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Your reply could not be confirmed. Please try again.",
        );
      }

      const savedMessage = data.message as HistoryMessage;
      setReplyHistory((current) => [...current, savedMessage]);
      setDraftText("");
      setDraftStatus("none");
      setReplyFeedback({
        type: "success",
        message: "Reply sent and confirmed.",
      });
      if (replyTarget.messageId) {
        setAlerts((current) =>
          current.filter((item) => item.messageId !== replyTarget.messageId),
        );
      }
      setAwaitingCount((count) => Math.max(0, count - 1));
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));

      triggerPushNotification({
        action: "message",
        conversationId: replyTarget.conversationId,
        messageId: savedMessage.id,
        recipientId:
          typeof data.recipientId === "string" ? data.recipientId : null,
        content,
        hasAttachments: false,
      });
    } catch (error) {
      setReplyFeedback({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Your reply could not be sent right now.",
      });
    } finally {
      setSendingReply(false);
    }
  };

  const runInboxSummary = async (customQuery?: string) => {
    const queryToUse = (customQuery ?? assistantQuery).trim() || undefined;
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await fetch("/api/ai/inbox-summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "summary", query: queryToUse }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Could not summarize your customer conversations right now.",
        );
      }
      const typed = data as AISummaryResponse;
      setSummary(typed);
      setAwaitingCount(typed.counts.awaitingReply);
    } catch (error) {
      setSummaryError(
        error instanceof Error
          ? error.message
          : "BuzAid AI could not load your inbox summary right now.",
      );
    } finally {
      setSummaryLoading(false);
    }
  };

  const handleOpenAssistant = () => {
    setAssistantOpen(true);
    setReminderPopup(null);
    if (settings.enabled && !summary && !summaryLoading) {
      void runInboxSummary();
    }
  };

  const isOnInbox = pathname === "/user/inbox";
  const isOnAiRoute =
    pathname === "/user/ai" || pathname.startsWith("/user/ai/");

  return (
    <>
      {/* Real-time AI Priority Pop-ups */}
      {settings.enabled && (alerts.length > 0 || reminderPopup) && (
        <div
          aria-live="polite"
          aria-label="BuzAid AI customer alerts"
          className="pointer-events-none fixed inset-x-3 top-3 z-[220] flex flex-col items-end gap-2.5 sm:inset-x-auto sm:right-5 sm:top-20 sm:w-[370px]"
        >
          {reminderPopup && (
            <div
              role="status"
              className={`pointer-events-auto w-full rounded-2xl border bg-white p-4 shadow-xl transition dark:bg-[#111C2E] ${
                reminderPopup.priority === "high"
                  ? "border-amber-300 dark:border-amber-500/40"
                  : "border-slate-200 dark:border-[#253247]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                    <Clock size={14} aria-hidden="true" />
                  </span>
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                    {reminderPopup.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReminderPopup(null)}
                  aria-label="Dismiss reminder"
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
                {reminderPopup.message}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenAssistant}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Sparkles size={12} aria-hidden="true" />
                  Review now
                </button>
                <button
                  type="button"
                  onClick={() => setReminderPopup(null)}
                  className="inline-flex min-h-8 items-center rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
                >
                  Later
                </button>
              </div>
            </div>
          )}

          {alerts.map((alert) => {
            const isHigh = alert.priority === "high";
            return (
              <article
                key={alert.messageId}
                role={isHigh ? "alert" : "status"}
                className={`pointer-events-auto w-full rounded-2xl border bg-white p-4 shadow-xl dark:bg-[#111C2E] ${
                  isHigh
                    ? "border-red-300 ring-1 ring-red-200/70 dark:border-red-500/40 dark:ring-red-500/20"
                    : "border-slate-200 dark:border-[#253247]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PriorityBadge priority={alert.priority} />
                      <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                        {formatShortTime(alert.createdAt)}
                      </span>
                    </div>
                    <h3 className="mt-1.5 truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {alert.customerName}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissAlert(alert.messageId)}
                    aria-label="Dismiss notification"
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>

                <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-slate-700 dark:text-slate-200">
                  {alert.messagePreview}
                </p>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {alert.isFollowUp ? "Follow-up · " : ""}
                  {alert.reason}
                </p>

                <div className="mt-3 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void openQuickReply({
                        conversationId: alert.conversationId,
                        customerName: alert.customerName,
                        priority: alert.priority,
                        category: alert.category,
                        reason: alert.reason,
                        suggestedReply: alert.suggestedReply,
                        messageId: alert.messageId,
                      })
                    }
                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition ${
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
                    onClick={() => dismissAlert(alert.messageId)}
                    className="inline-flex min-h-8 items-center rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
                  >
                    Dismiss
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Secondary Inbox Alerts button — stacked cleanly above the original floating BuzAid ai button */}
      {!isOnInbox && !isOnAiRoute && (
        <button
          type="button"
          onClick={handleOpenAssistant}
          aria-label="Open customer message alerts summary"
          title="Customer message alerts"
          className="fixed bottom-[calc(170px+env(safe-area-inset-bottom))] right-[22px] z-40 flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-blue-600 shadow-[0_6px_20px_rgba(15,23,42,0.14)] transition hover:scale-105 hover:border-blue-300 hover:bg-blue-50 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/30 dark:border-[#253247] dark:bg-[#111C2E] dark:text-blue-400 dark:shadow-[0_6px_20px_rgba(0,0,0,0.45)] lg:bottom-[92px] lg:right-[30px]"
        >
          <MessageSquare size={18} aria-hidden="true" />
          {settings.enabled && awaitingCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-bold text-white shadow-sm tabular-nums">
              {awaitingCount > 99 ? "99+" : awaitingCount}
            </span>
          )}
        </button>
      )}

      {/* BuzAid AI Inbox Summary Panel */}
      {assistantOpen && (
        <div
          className="fixed inset-0 z-[260] flex justify-end bg-slate-950/50 backdrop-blur-[2px]"
          onClick={() => setAssistantOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="buzaid-ai-panel-title"
            className="flex h-full w-full max-w-lg flex-col border-l border-slate-200 bg-slate-50 shadow-2xl dark:border-[#253247] dark:bg-[#0B1220]"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4 dark:border-[#253247] dark:bg-[#111C2E]">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Sparkles size={17} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2
                    id="buzaid-ai-panel-title"
                    className="truncate text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    BuzAid AI Assistant
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {settings.enabled
                      ? "Smart customer message monitoring active"
                      : "AI monitoring is paused"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <Link
                  href="/user/settings#ai-monitoring"
                  onClick={() => setAssistantOpen(false)}
                  aria-label="Open AI monitoring settings"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#172A46] dark:hover:text-white"
                >
                  <Settings size={17} aria-hidden="true" />
                </Link>
                <button
                  type="button"
                  onClick={() => setAssistantOpen(false)}
                  aria-label="Close BuzAid AI assistant"
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#172A46] dark:hover:text-white"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {!settings.enabled ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-[#253247] dark:bg-[#111C2E]">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    AI Customer Message Monitoring is turned off
                  </p>
                  <p className="mt-1.5 text-xs leading-5 text-slate-500 dark:text-slate-400">
                    Normal messaging and notifications are still working. Turn
                    monitoring back on in settings to analyze customer messages
                    and prepare reply drafts.
                  </p>
                  <Link
                    href="/user/settings#ai-monitoring"
                    onClick={() => setAssistantOpen(false)}
                    className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Settings size={14} aria-hidden="true" />
                    Open AI settings
                  </Link>
                </div>
              ) : (
                <>
                  {/* Quick Prompts */}
                  <div className="flex flex-wrap gap-1.5">
                    {AI_QUICK_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={summaryLoading}
                        onClick={() => {
                          setAssistantQuery(prompt);
                          void runInboxSummary(prompt);
                        }}
                        className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-[#172A46]"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>

                  {/* Summary / Error States */}
                  {summaryLoading && (
                    <div
                      role="status"
                      className="flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300"
                    >
                      <LoaderCircle
                        size={16}
                        className="animate-spin text-blue-600 dark:text-blue-400"
                        aria-hidden="true"
                      />
                      Reviewing your customer conversations…
                    </div>
                  )}

                  {summaryError && !summaryLoading && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
                    >
                      <p className="font-semibold">Analysis unavailable</p>
                      <p className="mt-1 leading-5">{summaryError}</p>
                      <button
                        type="button"
                        onClick={() => void runInboxSummary()}
                        className="mt-2.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                      >
                        <RefreshCw size={12} aria-hidden="true" />
                        Try again
                      </button>
                    </div>
                  )}

                  {summary && !summaryLoading && (
                    <div className="space-y-4">
                      {/* Counts Overview */}
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          {
                            label: "High",
                            value: summary.counts.high,
                            tone: "text-red-600 dark:text-red-400",
                          },
                          {
                            label: "Awaiting",
                            value: summary.counts.awaitingReply,
                            tone: "text-blue-600 dark:text-blue-400",
                          },
                          {
                            label: "Unread",
                            value: summary.counts.unread,
                            tone: "text-slate-900 dark:text-white",
                          },
                          {
                            label: "Follow-ups",
                            value: summary.counts.followUps,
                            tone: "text-amber-600 dark:text-amber-400",
                          },
                        ].map((stat) => (
                          <div
                            key={stat.label}
                            className="rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-center dark:border-[#253247] dark:bg-[#111C2E]"
                          >
                            <p className={`text-lg font-bold tabular-nums ${stat.tone}`}>
                              {stat.value}
                            </p>
                            <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                              {stat.label}
                            </p>
                          </div>
                        ))}
                      </div>

                      {/* Main Answer Card */}
                      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                            {summary.headline}
                          </h3>
                          <button
                            type="button"
                            onClick={() => void runInboxSummary()}
                            aria-label="Refresh summary"
                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
                          >
                            <RefreshCw size={14} aria-hidden="true" />
                          </button>
                        </div>
                        <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
                          {summary.answer}
                        </p>
                        {summary.keyTakeaways.length > 0 && (
                          <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 dark:border-[#253247]">
                            {summary.keyTakeaways.map((point, idx) => (
                              <li
                                key={idx}
                                className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300"
                              >
                                <span
                                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400"
                                  aria-hidden="true"
                                />
                                <span>{point}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Prioritized Conversations */}
                      {summary.items.length > 0 && (
                        <div className="space-y-2.5">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Conversations
                          </h4>
                          {summary.items.map((item) => (
                            <div
                              key={item.conversationId}
                              className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-[#253247] dark:bg-[#111C2E]"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                    {item.customerName}
                                  </p>
                                  <PriorityBadge priority={item.priority} />
                                </div>
                                <StatusTag item={item} />
                              </div>
                              <p className="mt-1.5 line-clamp-2 text-xs text-slate-700 dark:text-slate-200">
                                {item.lastMessage}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="truncate">{item.reason}</span>
                                <span className="shrink-0 tabular-nums">
                                  {item.status !== "answered"
                                    ? formatWaitingLabel(item.waitingMinutes)
                                    : formatShortTime(item.lastMessageAt)}
                                </span>
                              </div>
                              <div className="mt-2.5 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setAssistantOpen(false);
                                    void openQuickReply({
                                      conversationId: item.conversationId,
                                      customerName: item.customerName,
                                      priority: item.priority,
                                      category: item.category,
                                      reason: item.reason,
                                      suggestedReply: item.suggestedReply,
                                      messageId: item.latestMessageId,
                                    });
                                  }}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                                >
                                  <MessageSquare size={12} aria-hidden="true" />
                                  Reply
                                </button>
                                <Link
                                  href={`/user/inbox?conversationId=${encodeURIComponent(item.conversationId)}`}
                                  onClick={() => {
                                    if (item.suggestedReply) {
                                      savePendingReplyDraft(
                                        item.conversationId,
                                        item.suggestedReply,
                                      );
                                    }
                                    setAssistantOpen(false);
                                  }}
                                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
                                >
                                  Open chat
                                  <ArrowUpRight size={12} aria-hidden="true" />
                                </Link>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {settings.enabled && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void runInboxSummary();
                }}
                className="flex items-center gap-2 border-t border-slate-200 bg-white p-3 dark:border-[#253247] dark:bg-[#111C2E]"
              >
                <input
                  type="text"
                  value={assistantQuery}
                  onChange={(event) => setAssistantQuery(event.target.value)}
                  placeholder="Ask about your customer messages..."
                  maxLength={300}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:bg-white dark:border-[#253247] dark:bg-[#0B1220] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={summaryLoading}
                  className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                >
                  Ask
                </button>
              </form>
            )}
          </section>
        </div>
      )}

      {/* Quick Reply Drawer (with Manager-Approved AI Draft) */}
      {replyTarget && (
        <div
          className="fixed inset-0 z-[280] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => setReplyTarget(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-reply-title"
            className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#253247] dark:bg-[#111C2E] sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-[#253247]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2
                    id="quick-reply-title"
                    className="truncate text-sm font-semibold text-slate-900 dark:text-white"
                  >
                    Reply to {replyTarget.customerName}
                  </h2>
                  <PriorityBadge priority={replyTarget.priority} />
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {replyTarget.category} · {replyTarget.reason}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Close quick reply"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#172A46] dark:hover:text-slate-200"
              >
                <X size={17} aria-hidden="true" />
              </button>
            </header>

            <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50 px-5 py-4 dark:bg-[#0B1220]">
              {historyLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                  Loading conversation history…
                </div>
              ) : historyError ? (
                <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                  {historyError}
                </p>
              ) : replyHistory.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No messages found in this conversation.
                </p>
              ) : (
                replyHistory.map((msg) => {
                  const isMine = msg.sender_id === userId;
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-5 ${
                          isMine
                            ? "rounded-br-sm bg-blue-600 text-white"
                            : "rounded-bl-sm border border-slate-200 bg-white text-slate-800 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-100"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">
                          {msg.content || "Sent an attachment"}
                        </p>
                        <p
                          className={`mt-1 text-[10px] ${
                            isMine
                              ? "text-blue-100"
                              : "text-slate-400 dark:text-slate-500"
                          }`}
                        >
                          {formatShortTime(msg.created_at)}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2.5 border-t border-slate-100 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
              {draftStatus === "suggested" && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Sparkles size={12} aria-hidden="true" />
                    Suggested draft — review before sending
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftText("");
                      setDraftStatus("rejected");
                      replyInputRef.current?.focus();
                    }}
                    className="font-semibold hover:underline"
                  >
                    Reject
                  </button>
                </div>
              )}

              <textarea
                ref={replyInputRef}
                value={draftText}
                onChange={(event) => {
                  setDraftText(event.target.value);
                  if (draftStatus === "suggested") setDraftStatus("edited");
                }}
                rows={3}
                maxLength={4000}
                placeholder="Write your reply…"
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-500/15 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white"
              />

              {replyFeedback && (
                <p
                  role={replyFeedback.type === "error" ? "alert" : "status"}
                  className={`flex items-center gap-1.5 text-xs font-medium ${
                    replyFeedback.type === "success"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-300"
                  }`}
                >
                  {replyFeedback.type === "success" && (
                    <Check size={14} aria-hidden="true" />
                  )}
                  {replyFeedback.message}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link
                  href={`/user/inbox?conversationId=${encodeURIComponent(replyTarget.conversationId)}`}
                  onClick={() => {
                    if (draftText.trim()) {
                      savePendingReplyDraft(
                        replyTarget.conversationId,
                        draftText.trim(),
                      );
                    }
                    setReplyTarget(null);
                  }}
                  className="inline-flex min-h-9 items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                >
                  Open full inbox
                  <ArrowUpRight size={13} aria-hidden="true" />
                </Link>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="inline-flex min-h-9 items-center rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={sendingReply || !draftText.trim()}
                    onClick={() => void handleSendApprovedReply()}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sendingReply ? (
                      <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Send size={14} aria-hidden="true" />
                    )}
                    {draftStatus === "suggested" ? "Approve & send" : "Send reply"}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
