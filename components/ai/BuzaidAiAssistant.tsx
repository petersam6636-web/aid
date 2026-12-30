"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  HandCoins,
  ListChecks,
  Loader2,
  Plus,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  XCircle,
} from "lucide-react";

import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import LoadingState from "@/components/ui/LoadingState";
import { ErrorState } from "@/components/ui/ErrorState";
import SafeMarkdown from "@/components/ai/SafeMarkdown";
import {
  ALLOWED_AI_MODELS,
  BUZAID_AI_WELCOME_MESSAGE,
  DEFAULT_AI_SETTINGS,
  SUGGESTED_AI_QUESTIONS,
  clearStoredAiHistory,
  readStoredAiHistory,
  readStoredAiSettings,
  savePendingCustomerReplyDraft,
  writeStoredAiHistory,
  writeStoredAiSettings,
  type AiChatMessage,
  type AiDebugErrorInfo,
  type AiExecutedToolMeta,
  type AiLimitResetSource,
  type AiPendingAction,
  type AiSettings,
  type AiStatusResponse,
  type AllowedAiModel,
} from "@/lib/ai/config";
import { getFriendlyErrorMessage } from "@/lib/errors";

const SHORTCUT_ICONS = [BarChart3, HandCoins, ListChecks, Sparkles] as const;

function createId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseSseBuffer(
  rawBuffer: string,
  flushFinal = false,
): {
  events: Array<{ event: string; data: string }>;
  remaining: string;
} {
  const normalized = rawBuffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const blocks = normalized.split("\n\n");
  const remaining = flushFinal ? "" : (blocks.pop() ?? "");
  const events: Array<{ event: string; data: string }> = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      // Ignore SSE comment / keepalive lines (e.g. ": keepalive")
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length > 0) {
      events.push({ event: eventName, data: dataLines.join("\n") });
    }
  }

  return { events, remaining };
}

class ChatStreamError extends Error {
  errorKind: "error" | "timeout" | "interrupted" | "limit";
  retryable: boolean;
  category?: string;
  status?: number;
  requestId?: string;
  resetAt?: string;
  resetSource?: AiLimitResetSource;
  sharedQuotaSuspected?: boolean;
  debugError?: AiDebugErrorInfo;

  constructor(
    message: string,
    errorKind: "error" | "timeout" | "interrupted" | "limit" = "error",
    retryable = true,
    meta?: {
      category?: string;
      status?: number;
      requestId?: string;
      resetAt?: string;
      resetSource?: AiLimitResetSource;
      sharedQuotaSuspected?: boolean;
      debugError?: AiDebugErrorInfo;
    },
  ) {
    super(message);
    this.name = "ChatStreamError";
    this.errorKind = errorKind;
    this.retryable = retryable;
    this.category = meta?.category;
    this.status = meta?.status;
    this.requestId = meta?.requestId;
    this.resetAt = meta?.resetAt;
    this.resetSource = meta?.resetSource;
    this.sharedQuotaSuspected = meta?.sharedQuotaSuspected;
    this.debugError = meta?.debugError;
  }
}

function normalizeDebugError(
  raw: unknown,
  fallback?: Partial<AiDebugErrorInfo>,
): AiDebugErrorInfo | undefined {
  const rec =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;

  const info: AiDebugErrorInfo = {
    category:
      typeof rec?.category === "string" && rec.category.trim()
        ? rec.category.trim()
        : fallback?.category,
    httpStatus:
      typeof rec?.httpStatus === "number" && Number.isFinite(rec.httpStatus)
        ? rec.httpStatus
        : fallback?.httpStatus,
    errorName:
      typeof rec?.errorName === "string" && rec.errorName.trim()
        ? rec.errorName.trim()
        : fallback?.errorName,
    errorCode:
      typeof rec?.errorCode === "string" && rec.errorCode.trim()
        ? rec.errorCode.trim()
        : fallback?.errorCode,
    causeName:
      typeof rec?.causeName === "string" && rec.causeName.trim()
        ? rec.causeName.trim()
        : fallback?.causeName,
    causeCode:
      typeof rec?.causeCode === "string" && rec.causeCode.trim()
        ? rec.causeCode.trim()
        : fallback?.causeCode,
    message:
      typeof rec?.message === "string" && rec.message.trim()
        ? rec.message.trim()
        : fallback?.message,
    requestId:
      typeof rec?.requestId === "string" && rec.requestId.trim()
        ? rec.requestId.trim()
        : fallback?.requestId,
    keySlot:
      typeof rec?.keySlot === "string" && rec.keySlot.trim()
        ? rec.keySlot.trim()
        : fallback?.keySlot,
    model:
      typeof rec?.model === "string" && rec.model.trim()
        ? rec.model.trim()
        : fallback?.model,
  };

  const hasAnyValue = Boolean(
    info.message ||
      info.errorName ||
      info.errorCode ||
      info.causeCode ||
      info.httpStatus ||
      info.category ||
      info.requestId,
  );
  return hasAnyValue ? info : undefined;
}

function formatDebugSummaryParts(debug: AiDebugErrorInfo): string[] {
  return [
    debug.httpStatus ? `HTTP ${debug.httpStatus}` : "",
    debug.category ?? "",
    debug.errorName ?? "",
    debug.errorCode ? `code: ${debug.errorCode}` : "",
    debug.causeCode ? `cause: ${debug.causeCode}` : "",
    debug.keySlot ?? "",
    debug.model ?? "",
    debug.requestId ? `req: ${debug.requestId}` : "",
  ].filter(Boolean);
}

function ErrorDebugDetails({
  debug,
  tone = "error",
}: {
  debug: AiDebugErrorInfo;
  tone?: "error" | "neutral";
}) {
  const [copied, setCopied] = useState(false);
  const parts = formatDebugSummaryParts(debug);
  const fullText = [
    parts.join(" · "),
    debug.message ? `Actual error: ${debug.message}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const handleCopyDebug = async () => {
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard denials quietly
    }
  };

  return (
    <div
      className={`mt-2.5 rounded-xl border px-3 py-2.5 ${
        tone === "error"
          ? "border-red-200/80 bg-white/80 dark:border-red-500/20 dark:bg-[#0B1220]"
          : "border-slate-200/80 bg-[#F8FAFC] dark:border-[#253247] dark:bg-[#0B1220]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-[11px] font-semibold ${
            tone === "error"
              ? "text-red-800 dark:text-red-200"
              : "text-[#0F172A] dark:text-[#F8FAFC]"
          }`}
        >
          Actual error
        </span>
        <button
          type="button"
          onClick={() => void handleCopyDebug()}
          className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
            tone === "error"
              ? "text-red-700 hover:bg-red-100/70 dark:text-red-300 dark:hover:bg-red-500/15"
              : "text-[#64748B] hover:bg-slate-200/60 dark:text-[#94A3B8] dark:hover:bg-[#172A46]"
          }`}
        >
          {copied ? (
            <>
              <Check size={11} aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy size={11} aria-hidden="true" />
              Copy details
            </>
          )}
        </button>
      </div>

      {parts.length > 0 && (
        <p className="mt-1 font-mono text-[11px] leading-relaxed tabular-nums text-[#64748B] dark:text-[#94A3B8]">
          {parts.join(" · ")}
        </p>
      )}

      {debug.message && (
        <pre className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[#0F172A] dark:text-[#F8FAFC]">
          {debug.message}
        </pre>
      )}
    </div>
  );
}

function formatResetCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  if (totalSeconds === 0) return "Ready now";
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return seconds > 0 && minutes < 5 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

function formatLocalResetClock(resetAtIso: string): string | null {
  const target = new Date(resetAtIso);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const sameDay =
    target.getFullYear() === now.getFullYear() &&
    target.getMonth() === now.getMonth() &&
    target.getDate() === now.getDate();
  const timeText = target.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  if (sameDay) return `Today at ${timeText}`;
  const dayText = target.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  return `${dayText} at ${timeText}`;
}

function UsageLimitCard({
  msg,
  onRetry,
  canRetry,
}: {
  msg: AiChatMessage;
  onRetry?: () => void;
  canRetry?: boolean;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const targetMs = msg.resetAt ? Date.parse(msg.resetAt) : NaN;
  const hasValidReset = Number.isFinite(targetMs);
  const remainingMs = hasValidReset ? Math.max(0, targetMs - nowMs) : 0;
  const isReady = hasValidReset && remainingMs === 0;

  useEffect(() => {
    if (!hasValidReset || targetMs <= Date.now()) return;
    const intervalMs = targetMs - Date.now() < 10 * 60_000 ? 1_000 : 30_000;
    const timer = window.setInterval(() => {
      const next = Date.now();
      setNowMs(next);
      if (next >= targetMs) {
        window.clearInterval(timer);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [hasValidReset, targetMs]);

  const localResetText = msg.resetAt ? formatLocalResetClock(msg.resetAt) : null;
  const isQuotaLimit =
    msg.limitCategory === "quota" || msg.resetSource === "daily_pacific";
  const resetHeading =
    msg.resetSource === "daily_pacific"
      ? "Estimated daily reset"
      : msg.resetSource === "retry_after"
        ? "Resets at"
        : "Available again";

  return (
    <div
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-2xl rounded-tl-md border border-amber-200/90 bg-white shadow-sm dark:border-amber-500/25 dark:bg-[#111C2E]"
    >
      <div className="flex items-start gap-3 px-4 pt-4 pb-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
          <Clock size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            {isQuotaLimit ? "AI usage limit reached" : "AI is taking a short break"}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
            {isQuotaLimit
              ? "BuzAid ai has reached its current API usage limit. Your question is saved right above — please try again once the limit resets."
              : "Too many requests came in at once. Your question is saved right above — give it a short moment and try again."}
          </p>
        </div>
      </div>

      <div className="mx-4 mb-3 rounded-xl border border-slate-200/80 bg-[#F8FAFC] px-3.5 py-2.5 dark:border-[#253247] dark:bg-[#0B1220]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
              {isReady ? "Status" : resetHeading}
            </p>
            <p className="mt-0.5 text-sm font-bold text-[#0F172A] dark:text-[#F8FAFC]">
              {!hasValidReset
                ? "Please check back shortly"
                : isReady
                  ? "Ready to try again"
                  : localResetText ?? "Shortly"}
            </p>
          </div>
          {hasValidReset && (
            <span
              className={`inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums ${
                isReady
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "bg-blue-50 text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300"
              }`}
            >
              {isReady ? "Reset complete" : `in ${formatResetCountdown(remainingMs)}`}
            </span>
          )}
        </div>
        {msg.sharedQuotaSuspected && (
          <p className="mt-2 border-t border-slate-200/70 pt-2 text-[11px] text-[#64748B] dark:border-[#253247] dark:text-[#94A3B8]">
            Both configured keys reached the limit together (they may share one project quota).
          </p>
        )}
      </div>

      {msg.debugError && (
        <details className="mx-4 mb-3">
          <summary className="cursor-pointer select-none text-[11px] font-medium text-[#64748B] transition hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC]">
            View actual error details
          </summary>
          <ErrorDebugDetails debug={msg.debugError} tone="neutral" />
        </details>
      )}

      {canRetry && onRetry && (
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 dark:border-[#253247] dark:bg-[#080F1C]/40">
          <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            {isReady ? "Your question is ready to resend." : "You can retry once the timer resets."}
          </span>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            <RotateCcw size={12} aria-hidden="true" />
            Retry
          </button>
        </div>
      )}
    </div>
  );
}

function PendingActionCard({
  action,
  busy,
  onConfirm,
  onCancel,
  onEditInInbox,
}: {
  action: AiPendingAction;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onEditInInbox?: () => void;
}) {
  const isPending = action.status === "pending";
  const isConfirmed = action.status === "confirmed";
  const isCancelled = action.status === "cancelled";
  const isFailed = action.status === "failed";
  const expiredOrReloaded = isPending && !action.token;
  const replyPayload =
    action.payload.actionType === "send_customer_reply" ? action.payload : null;
  const isReplyAction = Boolean(replyPayload);

  return (
    <div
      className={`mt-3 overflow-hidden rounded-2xl border p-4 transition ${
        isConfirmed
          ? "border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10"
          : isCancelled
            ? "border-slate-200 bg-slate-50/80 dark:border-[#253247] dark:bg-[#0B1220]/70"
            : isFailed
              ? "border-red-200 bg-red-50/70 dark:border-red-500/30 dark:bg-red-500/10"
              : "border-blue-200 bg-blue-50/60 dark:border-blue-500/30 dark:bg-blue-500/10"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
            {isConfirmed ? (
              <>
                <CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-300">
                  {isReplyAction ? "Sent" : "Saved"}
                </span>
              </>
            ) : isCancelled ? (
              <>
                <XCircle size={14} className="text-slate-500" />
                <span className="text-slate-600 dark:text-slate-400">Cancelled</span>
              </>
            ) : isFailed ? (
              <>
                <AlertCircle size={14} className="text-red-600 dark:text-red-400" />
                <span className="text-red-700 dark:text-red-300">
                  {isReplyAction ? "Not sent" : "Not saved"}
                </span>
              </>
            ) : (
              <>
                <ShieldAlert size={14} />
                <span>Confirmation required</span>
              </>
            )}
          </p>
          <h4 className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
            {action.title}
          </h4>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
            {action.resultMessage ?? action.summary}
          </p>
        </div>
      </div>

      <dl className="mt-3 divide-y divide-slate-200/70 rounded-xl border border-slate-200/80 bg-white px-3 py-1 text-xs dark:divide-[#253247] dark:border-[#253247] dark:bg-[#111C2E]">
        {action.details.map((row) => {
          const isLongDraft =
            row.value.length > 60 || row.label.toLowerCase().includes("draft");
          return (
            <div
              key={`${action.id}-${row.label}`}
              className={
                isLongDraft
                  ? "flex flex-col gap-1 py-2"
                  : "flex items-center justify-between gap-4 py-2"
              }
            >
              <dt className="shrink-0 text-slate-500 dark:text-slate-400">
                {row.label}
              </dt>
              <dd
                className={
                  isLongDraft
                    ? "min-w-0 whitespace-pre-wrap break-words font-medium leading-relaxed text-slate-900 dark:text-white"
                    : "min-w-0 truncate text-right font-semibold text-slate-900 dark:text-white"
                }
              >
                {row.value}
              </dd>
            </div>
          );
        })}
      </dl>

      {isPending && !expiredOrReloaded && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={14} aria-hidden="true" />
            )}
            {isReplyAction
              ? busy
                ? "Sending…"
                : "Confirm & send"
              : busy
                ? "Saving…"
                : "Confirm & save"}
          </button>
          {isReplyAction && onEditInInbox && (
            <button
              type="button"
              disabled={busy}
              onClick={onEditInInbox}
              className="inline-flex min-h-9 items-center justify-center rounded-xl border border-blue-200 bg-white px-3.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 dark:border-blue-500/30 dark:bg-[#111C2E] dark:text-blue-300 dark:hover:bg-[#172A46]"
            >
              Edit in Inbox
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="inline-flex min-h-9 items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
          >
            Cancel
          </button>
        </div>
      )}

      {expiredOrReloaded && (
        <p className="mt-3 text-xs font-medium text-amber-700 dark:text-amber-300">
          {isReplyAction
            ? "This confirmation expired after reloading. Ask BuzAid ai to prepare the reply draft again."
            : "This confirmation expired after reloading. Ask BuzAid ai again if you still want to save it."}
        </p>
      )}

      {isConfirmed && (
        <Link
          href={
            replyPayload
              ? `/user/inbox?conversationId=${encodeURIComponent(replyPayload.conversationId)}`
              : "/user/sales"
          }
          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline dark:text-emerald-300"
        >
          {isReplyAction ? "View in Inbox" : "View in Sales & ledger"}
          <ArrowRight size={13} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}

const ChatMessageRow = memo(function ChatMessageRow({
  msg,
  copied,
  confirmingActionId,
  onCopy,
  onConfirmAction,
  onCancelAction,
  onEditReplyInInbox,
  onRetry,
  canRetry,
}: {
  msg: AiChatMessage;
  copied: boolean;
  confirmingActionId: string | null;
  onCopy: (id: string, content: string) => void;
  onConfirmAction: (messageId: string, action: AiPendingAction) => void;
  onCancelAction: (messageId: string, actionId: string) => void;
  onEditReplyInInbox: (conversationId: string, replyText: string) => void;
  onRetry?: () => void;
  canRetry?: boolean;
}) {
  return (
    <article
      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
    >
      {msg.role === "user" ? (
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-blue-600 px-4 py-3 text-sm leading-relaxed text-white shadow-sm sm:max-w-[75%]">
          <p className="whitespace-pre-wrap break-words">{msg.content}</p>
        </div>
      ) : (
        <div className="flex min-w-0 max-w-[95%] items-start gap-2.5 sm:max-w-[88%]">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
            <Sparkles size={15} aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            {msg.error && msg.errorKind === "limit" ? (
              <UsageLimitCard msg={msg} onRetry={onRetry} canRetry={canRetry} />
            ) : (
              <>
                <div
                  className={`rounded-2xl rounded-tl-md border px-4 py-3 ${
                    msg.error
                      ? "border-red-200 bg-red-50/70 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
                      : "border-slate-200/80 bg-slate-50/70 dark:border-[#253247] dark:bg-[#0B1220]"
                  }`}
                >
                  {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {msg.toolsUsed.map((tool, index) => (
                        <span
                          key={`${msg.id}-${tool.name}-${index}`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300"
                        >
                          <CheckCircle2
                            size={11}
                            className={
                              tool.status === "error"
                                ? "text-amber-500"
                                : "text-emerald-600 dark:text-emerald-400"
                            }
                            aria-hidden="true"
                          />
                          {tool.label}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.error ? (
                    <div>
                      <p className="text-sm font-medium leading-relaxed">{msg.content}</p>
                      {msg.debugError && <ErrorDebugDetails debug={msg.debugError} />}
                    </div>
                  ) : (
                    <SafeMarkdown content={msg.content} />
                  )}

                  {msg.pendingActions?.map((action) => (
                    <PendingActionCard
                      key={action.id}
                      action={action}
                      busy={confirmingActionId === action.id}
                      onConfirm={() => onConfirmAction(msg.id, action)}
                      onCancel={() => onCancelAction(msg.id, action.id)}
                      onEditInInbox={
                        action.payload.actionType === "send_customer_reply"
                          ? () => {
                              if (action.payload.actionType !== "send_customer_reply") {
                                return;
                              }
                              onEditReplyInInbox(
                                action.payload.conversationId,
                                action.payload.replyText,
                              );
                            }
                          : undefined
                      }
                    />
                  ))}
                </div>

                {msg.error ? (
                  canRetry && onRetry ? (
                    <div className="mt-1 flex items-center gap-3 px-1">
                      <button
                        type="button"
                        onClick={onRetry}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 transition hover:text-red-700 dark:text-red-300 dark:hover:text-red-200"
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        Retry
                      </button>
                      {msg.errorKind === "timeout" && (
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          Timed out
                        </span>
                      )}
                    </div>
                  ) : null
                ) : (
                  <div className="mt-1 flex items-center gap-3 px-1">
                    <button
                      type="button"
                      onClick={() => onCopy(msg.id, msg.content)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                    >
                      {copied ? (
                        <>
                          <Check size={12} className="text-emerald-600 dark:text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </article>
  );
});

export default function BuzaidAiAssistant() {
  const router = useRouter();
  const { project, loadProject } = useUserWorkspace();
  const handleBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/user/queue");
  }, [router]);
  const [settings, setSettings] = useState<AiSettings>(DEFAULT_AI_SETTINGS);
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [statusLabel, setStatusLabel] = useState("");
  const [streamingContent, setStreamingContent] = useState("");
  const [streamingTools, setStreamingTools] = useState<AiExecutedToolMeta[]>([]);
  const [streamingActions, setStreamingActions] = useState<AiPendingAction[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmingActionId, setConfirmingActionId] = useState<string | null>(null);
  const [historyHydratedKey, setHistoryHydratedKey] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const abortReasonRef = useRef<"new_chat" | "superseded" | "unmount" | "user_stop" | null>(
    null,
  );
  const activeRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const confirmInFlightRef = useRef(false);
  const messagesRef = useRef<AiChatMessage[]>([]);
  const pendingStreamTextRef = useRef("");
  const streamRafRef = useRef<number | null>(null);
  const stickToBottomRef = useRef(true);

  const userId = project.data?.user_id ?? "";
  const projectId = project.data?.id ?? "";
  const scopeKey = userId && projectId ? `${userId}:${projectId}` : "";

  const activeModelMeta = useMemo(
    () =>
      ALLOWED_AI_MODELS.find((m) => m.id === settings.model) ??
      ALLOWED_AI_MODELS[0],
    [settings.model],
  );

  // Load business project once
  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  // Hydrate per-user, per-business settings and conversation history
  useEffect(() => {
    if (!userId || !projectId) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const loadedSettings = readStoredAiSettings(userId, projectId);
      setSettings(loadedSettings);
      if (loadedSettings.saveHistory) {
        setMessages(readStoredAiHistory(userId, projectId));
      } else {
        setMessages([]);
      }
      setHistoryHydratedKey(scopeKey);
    });

    const onSettingsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<AiSettings>).detail;
      if (detail) {
        setSettings(detail);
        if (!detail.saveHistory) {
          clearStoredAiHistory(userId, projectId);
        }
      }
    };
    window.addEventListener("buzaid:ai-settings-updated", onSettingsUpdated);
    return () => {
      active = false;
      window.removeEventListener("buzaid:ai-settings-updated", onSettingsUpdated);
    };
  }, [projectId, scopeKey, userId]);

  // Keep a ref mirror so sendMessage stays stable without recreating callbacks every render
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Persist history only when saveHistory is enabled (and not during rapid streaming ticks)
  useEffect(() => {
    if (!userId || !projectId || historyHydratedKey !== scopeKey) return;
    if (settings.saveHistory) {
      writeStoredAiHistory(userId, projectId, messages);
    } else {
      clearStoredAiHistory(userId, projectId);
    }
  }, [historyHydratedKey, messages, projectId, scopeKey, settings.saveHistory, userId]);

  // Check server chat assistant readiness (never exposes key)
  const checkAiStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const response = await fetch("/api/ai/status", {
        method: "GET",
        cache: "no-store",
      });
      const payload = (await response.json()) as AiStatusResponse & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(
          payload.error ?? "Unable to check BuzAid AI availability right now.",
        );
      }
      if (isMountedRef.current) {
        setStatus(payload);
      }
    } catch (error) {
      if (!isMountedRef.current) return;
      setStatusError(
        getFriendlyErrorMessage(
          error,
          "Unable to check BuzAid AI availability right now.",
          "BuzaidAiStatus",
        ),
      );
    } finally {
      if (isMountedRef.current) {
        setStatusLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (project.status !== "ready" || !project.data) return;
    let active = true;
    const controller = new AbortController();
    const loadInitialStatus = async () => {
      try {
        const response = await fetch("/api/ai/status", {
          method: "GET",
          cache: "no-store",
          signal: controller.signal,
        });
        const payload = (await response.json()) as AiStatusResponse & {
          error?: string;
        };
        if (!response.ok) {
          throw new Error(
            payload.error ?? "Unable to check BuzAid AI availability right now.",
          );
        }
        if (active) {
          setStatus(payload);
          setStatusError(null);
        }
      } catch (error) {
        if (active && (error as { name?: string })?.name !== "AbortError") {
          setStatusError(
            getFriendlyErrorMessage(
              error,
              "Unable to check BuzAid AI availability right now.",
              "BuzaidAiStatus",
            ),
          );
        }
      } finally {
        if (active) setStatusLoading(false);
      }
    };
    void loadInitialStatus();
    return () => {
      active = false;
      controller.abort();
    };
  }, [project.data, project.status]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 120;
  }, []);

  // Auto-scroll smoothly on new messages and cheaply (auto) during live token streaming
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    if (streamingContent) {
      const el = scrollContainerRef.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
      return;
    }
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, streamingContent, statusLabel, streamingActions.length]);

  // Auto-resize composer textarea based on content, capping height with a scrollbar
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const maxHeight = 180;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, maxHeight);
    el.style.height = `${Math.max(nextHeight, 44)}px`;
    el.style.overflowY = el.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [input]);

  // Close model menu on outside click or Escape
  useEffect(() => {
    if (!modelMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(event.target as Node)) {
        setModelMenuOpen(false);
      }
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setModelMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modelMenuOpen]);

  // Cancel any in-flight stream and RAF flush on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      activeRequestIdRef.current += 1;
      abortReasonRef.current = "unmount";
      abortRef.current?.abort();
      if (streamRafRef.current !== null) {
        window.cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
    };
  }, []);

  const handleCopy = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1800);
    } catch {
      // Ignore clipboard permission denials quietly
    }
  }, []);

  const handleNewChat = () => {
    activeRequestIdRef.current += 1;
    abortReasonRef.current = "new_chat";
    abortRef.current?.abort();
    abortRef.current = null;
    if (streamRafRef.current !== null) {
      window.cancelAnimationFrame(streamRafRef.current);
      streamRafRef.current = null;
    }
    pendingStreamTextRef.current = "";
    setIsSending(false);
    setStreamingContent("");
    setStreamingTools([]);
    setStreamingActions([]);
    setStatusLabel("");
    setMessages([]);
    setInput("");
    stickToBottomRef.current = true;
    if (userId && projectId) {
      clearStoredAiHistory(userId, projectId);
    }
    textareaRef.current?.focus();
  };

  const handleSelectModel = useCallback(
    (modelId: AllowedAiModel) => {
      const next: AiSettings = { ...settings, model: modelId };
      setSettings(next);
      setModelMenuOpen(false);
      if (userId && projectId) {
        writeStoredAiSettings(userId, projectId, next);
      }
      textareaRef.current?.focus();
    },
    [projectId, settings, userId],
  );

  const handleStopGenerating = useCallback(() => {
    if (!isSending) return;
    abortReasonRef.current = "user_stop";
    abortRef.current?.abort();
  }, [isSending]);

  const sendMessage = useCallback(
    async (
      rawPrompt: string,
      options?: { retryErrorMessageId?: string },
    ) => {
      const prompt = rawPrompt.trim();
      if (!prompt || !settings.enabled) return;

      // Cancel any earlier in-flight request safely so older responses never overwrite newer ones
      if (abortRef.current) {
        abortReasonRef.current = "superseded";
        abortRef.current.abort();
        abortRef.current = null;
      }
      if (streamRafRef.current !== null) {
        window.cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }

      const requestId = ++activeRequestIdRef.current;
      const isCurrentRequest = () =>
        isMountedRef.current && activeRequestIdRef.current === requestId;

      stickToBottomRef.current = true;
      abortReasonRef.current = null;

      const retryErrorMessageId = options?.retryErrorMessageId;
      let priorMessagesSnapshot = messagesRef.current;

      if (retryErrorMessageId) {
        // Retry in place: drop ONLY the failed error bubble and keep the existing user message intact
        const errorIndex = priorMessagesSnapshot.findIndex(
          (m) => m.id === retryErrorMessageId,
        );
        const filtered = priorMessagesSnapshot.filter(
          (m) => m.id !== retryErrorMessageId,
        );
        // Exclude the matching trailing user message from history because `prompt` is sent as the active turn
        const historySource =
          errorIndex > 0 && filtered[errorIndex - 1]?.role === "user"
            ? filtered.slice(0, errorIndex - 1).concat(filtered.slice(errorIndex))
            : filtered;
        priorMessagesSnapshot = historySource;
        setMessages(filtered);
        messagesRef.current = filtered;
      } else {
        const userMessage: AiChatMessage = {
          id: createId(),
          role: "user",
          content: prompt,
          createdAt: new Date().toISOString(),
        };
        const nextMessages = [...priorMessagesSnapshot, userMessage];
        setMessages(nextMessages);
        messagesRef.current = nextMessages;
        setInput("");
      }

      const priorHistory = priorMessagesSnapshot
        .filter((m) => !m.error)
        .slice(-16)
        .map((m) => ({ role: m.role, content: m.content }));

      setIsSending(true);
      setStatusLabel("Thinking through your request…");
      setStreamingContent("");
      setStreamingTools([]);
      setStreamingActions([]);
      pendingStreamTextRef.current = "";

      const controller = new AbortController();
      abortRef.current = controller;

      let finalText = "";
      let receivedDone = false;
      let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
      const collectedTools: AiExecutedToolMeta[] = [];
      const collectedActions: AiPendingAction[] = [];

      const scheduleStreamFlush = () => {
        if (!isCurrentRequest()) return;
        if (streamRafRef.current !== null) return;
        streamRafRef.current = window.requestAnimationFrame(() => {
          streamRafRef.current = null;
          if (isCurrentRequest()) {
            setStreamingContent(pendingStreamTextRef.current);
          }
        });
      };

      const processSseEvents = (events: Array<{ event: string; data: string }>) => {
        for (const evt of events) {
          if (!isCurrentRequest()) return;
          let data: Record<string, unknown> = {};
          try {
            data = JSON.parse(evt.data) as Record<string, unknown>;
          } catch {
            continue;
          }

          if (evt.event === "status" && typeof data.label === "string") {
            setStatusLabel(data.label);
          } else if (evt.event === "tool" && typeof data.name === "string") {
            const meta: AiExecutedToolMeta = {
              name: data.name,
              label:
                typeof data.label === "string"
                  ? data.label
                  : "Checked business data",
              status: data.status === "error" ? "error" : "ok",
            };
            collectedTools.push(meta);
            setStreamingTools([...collectedTools]);
          } else if (
            evt.event === "pending_action" &&
            typeof data.id === "string" &&
            typeof data.token === "string"
          ) {
            const action = data as unknown as AiPendingAction;
            collectedActions.push(action);
            setStreamingActions([...collectedActions]);
          } else if (evt.event === "delta" && typeof data.text === "string") {
            finalText += data.text;
            pendingStreamTextRef.current = finalText;
            setStatusLabel("");
            scheduleStreamFlush();
          } else if (evt.event === "error") {
            const isLimit =
              data.errorKind === "limit" ||
              data.category === "quota" ||
              data.category === "rate_limit" ||
              data.status === 429;
            const kind = isLimit
              ? "limit"
              : data.errorKind === "timeout"
                ? "timeout"
                : data.errorKind === "interrupted" || data.partial
                  ? "interrupted"
                  : "error";
            const resetSource =
              data.resetSource === "retry_after" ||
              data.resetSource === "cooldown" ||
              data.resetSource === "daily_pacific"
                ? data.resetSource
                : undefined;
            const reqId =
              typeof data.requestId === "string" ? data.requestId : undefined;
            const category =
              typeof data.category === "string" ? data.category : undefined;
            const statusCode =
              typeof data.status === "number" ? data.status : undefined;
            const msgText =
              typeof data.message === "string" && data.message.trim()
                ? data.message.trim()
                : "BuzAid AI couldn't complete that request right now.";
            throw new ChatStreamError(msgText, kind, data.retryable !== false, {
              category,
              status: statusCode,
              requestId: reqId,
              resetAt:
                typeof data.resetAt === "string" ? data.resetAt : undefined,
              resetSource,
              sharedQuotaSuspected: data.sharedQuotaSuspected === true,
              debugError: normalizeDebugError(data.debugError, {
                category,
                httpStatus: statusCode,
                requestId: reqId,
                model: settings.model,
                message: msgText,
              }),
            });
          } else if (evt.event === "done") {
            receivedDone = true;
            if (typeof data.content === "string" && data.content.trim()) {
              finalText = data.content;
              pendingStreamTextRef.current = finalText;
            }
          }
        }
      };

      try {
        const response = await fetch("/api/ai/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: prompt,
            history: priorHistory,
            model: settings.model,
            responseStyle: settings.responseStyle,
            customerMessageMonitoring: settings.customerMessageMonitoring,
          }),
          signal: controller.signal,
        });

        if (!isCurrentRequest()) return;

        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || !contentType.includes("text/event-stream")) {
          const payload = (await response.json().catch(() => null)) as {
            error?: string;
            errorKind?: string;
            retryable?: boolean;
            category?: string;
            requestId?: string;
            resetAt?: string;
            resetSource?: string;
            sharedQuotaSuspected?: boolean;
          } | null;
          const isLimit =
            response.status === 429 ||
            payload?.errorKind === "limit" ||
            payload?.category === "quota" ||
            payload?.category === "rate_limit";
          const kind = isLimit
            ? "limit"
            : response.status === 504 || payload?.errorKind === "timeout"
              ? "timeout"
              : "error";
          const resetSource =
            payload?.resetSource === "retry_after" ||
            payload?.resetSource === "cooldown" ||
            payload?.resetSource === "daily_pacific"
              ? payload.resetSource
              : undefined;
          const reqId =
            payload?.requestId ??
            response.headers.get("x-request-id") ??
            undefined;
          const baseMsg =
            payload?.error?.trim() ||
            "BuzAid AI couldn't answer right now. Please try again in a moment.";
          throw new ChatStreamError(baseMsg, kind, payload?.retryable !== false, {
            category: payload?.category,
            status: response.status,
            requestId: reqId,
            resetAt: payload?.resetAt,
            resetSource,
            sharedQuotaSuspected: payload?.sharedQuotaSuspected === true,
            debugError: normalizeDebugError(
              (payload as { debugError?: unknown } | null)?.debugError,
              {
                category: payload?.category ?? kind,
                httpStatus: response.status,
                errorName: response.statusText || undefined,
                message: baseMsg,
                requestId: reqId,
                model: settings.model,
              },
            ),
          });
        }

        if (!response.body) {
          throw new ChatStreamError(
            "The response stream was empty. Please tap Retry to try again.",
            "interrupted",
            true,
          );
        }

        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          if (!isCurrentRequest()) break;
          const { done, value } = await reader.read();
          if (!isCurrentRequest()) break;
          if (done) {
            buffer += decoder.decode();
            if (buffer.trim()) {
              const trailing = parseSseBuffer(buffer, true);
              processSseEvents(trailing.events);
            }
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const parsed = parseSseBuffer(buffer);
          buffer = parsed.remaining;
          processSseEvents(parsed.events);
        }

        if (!isCurrentRequest()) return;

        if (streamRafRef.current !== null) {
          window.cancelAnimationFrame(streamRafRef.current);
          streamRafRef.current = null;
        }

        const cleanedFinal = finalText.trim();

        // Incomplete stream detection: never silently fabricate a fake "success" reply
        if (!receivedDone && !cleanedFinal && collectedActions.length === 0) {
          throw new ChatStreamError(
            "The AI response ended before finishing. Please tap Retry to try again.",
            "interrupted",
            true,
          );
        }

        if (!receivedDone && cleanedFinal) {
          const partialAssistantMessage: AiChatMessage = {
            id: createId(),
            role: "assistant",
            content: `${cleanedFinal}\n\n*(Response stopped early due to a connection interruption. Tap Retry to get the full answer.)*`,
            createdAt: new Date().toISOString(),
            toolsUsed: collectedTools.length > 0 ? collectedTools : undefined,
            pendingActions:
              collectedActions.length > 0 ? collectedActions : undefined,
            error: true,
            errorKind: "interrupted",
            retryPrompt: prompt,
          };
          setMessages((current) => [...current, partialAssistantMessage]);
          return;
        }

        if (!cleanedFinal && collectedActions.length === 0) {
          throw new ChatStreamError(
            "I didn't receive a complete answer from the AI service. Please tap Retry to try again.",
            "error",
            true,
          );
        }

        const assistantMessage: AiChatMessage = {
          id: createId(),
          role: "assistant",
          content:
            cleanedFinal ||
            "I have prepared a confirmation card below. Please review the details before confirming.",
          createdAt: new Date().toISOString(),
          toolsUsed: collectedTools.length > 0 ? collectedTools : undefined,
          pendingActions:
            collectedActions.length > 0 ? collectedActions : undefined,
        };
        setMessages((current) => [...current, assistantMessage]);
      } catch (error) {
        if (!isCurrentRequest()) return;

        if (streamRafRef.current !== null) {
          window.cancelAnimationFrame(streamRafRef.current);
          streamRafRef.current = null;
        }

        const reason = abortReasonRef.current;
        if (reason === "unmount" || reason === "new_chat" || reason === "superseded") {
          return;
        }
        if (reason === "user_stop") {
          const stoppedText = finalText.trim();
          if (stoppedText) {
            setMessages((current) => [
              ...current,
              {
                id: createId(),
                role: "assistant",
                content: `${stoppedText}\n\n*(Stopped before finishing.)*`,
                createdAt: new Date().toISOString(),
                toolsUsed: collectedTools.length > 0 ? collectedTools : undefined,
                pendingActions:
                  collectedActions.length > 0 ? collectedActions : undefined,
              },
            ]);
          }
          return;
        }

        const errorKind: "error" | "timeout" | "interrupted" | "limit" =
          error instanceof ChatStreamError ? error.errorKind : "error";
        const limitMeta =
          error instanceof ChatStreamError && error.errorKind === "limit"
            ? {
                resetAt: error.resetAt,
                resetSource: error.resetSource,
                limitCategory:
                  error.category === "quota" || error.category === "rate_limit"
                    ? (error.category as "quota" | "rate_limit")
                    : undefined,
                sharedQuotaSuspected: error.sharedQuotaSuspected,
              }
            : undefined;

        let friendly: string;
        let debugError: AiDebugErrorInfo | undefined;
        if (error instanceof ChatStreamError) {
          console.warn("[BuzaidAiChat] stream_error", {
            category: error.category ?? error.errorKind,
            status: error.status ?? null,
            requestId: error.requestId ?? null,
            message: error.message,
            debugError: error.debugError ?? null,
          });
          friendly =
            error.message.trim() ||
            "BuzAid AI couldn't complete that request right now. Please try again.";
          debugError =
            error.debugError ??
            normalizeDebugError(undefined, {
              category: error.category ?? error.errorKind,
              httpStatus: error.status,
              errorName: error.name,
              message: error.message,
              requestId: error.requestId,
              model: settings.model,
            });
        } else {
          const rawMessage =
            error instanceof Error
              ? error.message
              : typeof error === "string"
                ? error
                : "";
          const rawName = error instanceof Error ? error.name : undefined;
          friendly = getFriendlyErrorMessage(
            error,
            "BuzAid AI couldn't complete that request right now. Please try again.",
            "BuzaidAiChat",
          );
          debugError = normalizeDebugError(undefined, {
            category: "client_error",
            errorName: rawName,
            message: rawMessage || undefined,
            model: settings.model,
          });
        }

        const partialText = finalText.trim();
        if (partialText && errorKind !== "limit") {
          setMessages((current) => [
            ...current,
            {
              id: createId(),
              role: "assistant",
              content: `${partialText}\n\n*(${friendly})*`,
              createdAt: new Date().toISOString(),
              toolsUsed: collectedTools.length > 0 ? collectedTools : undefined,
              pendingActions:
                collectedActions.length > 0 ? collectedActions : undefined,
              error: true,
              errorKind: "interrupted",
              debugError,
              retryPrompt: prompt,
            },
          ]);
        } else {
          setMessages((current) => [
            ...current,
            {
              id: createId(),
              role: "assistant",
              content: friendly,
              createdAt: new Date().toISOString(),
              toolsUsed: collectedTools.length > 0 ? collectedTools : undefined,
              pendingActions:
                collectedActions.length > 0 ? collectedActions : undefined,
              error: true,
              errorKind,
              debugError,
              retryPrompt: prompt,
              ...limitMeta,
            },
          ]);
        }
      } finally {
        if (reader) {
          void reader.cancel().catch(() => {});
        }
        // Only the active request may clean up shared UI loading state
        if (isCurrentRequest()) {
          if (streamRafRef.current !== null) {
            window.cancelAnimationFrame(streamRafRef.current);
            streamRafRef.current = null;
          }
          pendingStreamTextRef.current = "";
          abortRef.current = null;
          abortReasonRef.current = null;
          setIsSending(false);
          setStatusLabel("");
          setStreamingContent("");
          setStreamingTools([]);
          setStreamingActions([]);
        }
      }
    },
    [
      settings.customerMessageMonitoring,
      settings.enabled,
      settings.model,
      settings.responseStyle,
    ],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(input);
    }
  };

  const updateActionState = useCallback(
    (messageId: string, actionId: string, patch: Partial<AiPendingAction>) => {
      setMessages((current) =>
        current.map((msg) => {
          if (msg.id !== messageId || !msg.pendingActions) return msg;
          return {
            ...msg,
            pendingActions: msg.pendingActions.map((act) =>
              act.id === actionId ? { ...act, ...patch } : act,
            ),
          };
        }),
      );
    },
    [],
  );

  const handleConfirmAction = useCallback(
    async (messageId: string, action: AiPendingAction) => {
      if (confirmInFlightRef.current || confirmingActionId || !action.token) return;
      confirmInFlightRef.current = true;
      setConfirmingActionId(action.id);
      try {
        const response = await fetch("/api/ai/confirm-action", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: action.token }),
        });
        const data = (await response.json().catch(() => null)) as {
          ok?: boolean;
          message?: string;
          error?: string;
        } | null;

        if (!response.ok || !data?.ok) {
          updateActionState(messageId, action.id, {
            status: "failed",
            resultMessage:
              data?.error ?? "We couldn't save that change. Please try again.",
            token: "",
          });
          return;
        }

        updateActionState(messageId, action.id, {
          status: "confirmed",
          resultMessage: data.message ?? "Saved successfully.",
          token: "",
        });
      } catch (error) {
        updateActionState(messageId, action.id, {
          status: "failed",
          resultMessage: getFriendlyErrorMessage(
            error,
            "We couldn't save that change right now. Please try again.",
            "BuzaidAiConfirm",
          ),
          token: "",
        });
      } finally {
        confirmInFlightRef.current = false;
        if (isMountedRef.current) {
          setConfirmingActionId(null);
        }
      }
    },
    [confirmingActionId, updateActionState],
  );

  const handleCancelAction = useCallback(
    (messageId: string, actionId: string) => {
      updateActionState(messageId, actionId, {
        status: "cancelled",
        resultMessage: "Cancelled — no changes were saved to your business records.",
        token: "",
      });
    },
    [updateActionState],
  );

  const handleEditReplyInInbox = useCallback(
    (conversationId: string, replyText: string) => {
      savePendingCustomerReplyDraft(conversationId, replyText);
      router.push(
        `/user/inbox?conversationId=${encodeURIComponent(conversationId)}`,
      );
    },
    [router],
  );

  const handleRetryMessage = useCallback(
    (errorMessage: AiChatMessage) => {
      const idx = messagesRef.current.findIndex((m) => m.id === errorMessage.id);
      const inferredPrompt =
        errorMessage.retryPrompt ||
        (idx > 0 && messagesRef.current[idx - 1]?.role === "user"
          ? messagesRef.current[idx - 1].content
          : "");
      if (!inferredPrompt) return;
      void sendMessage(inferredPrompt, {
        retryErrorMessageId: errorMessage.id,
      });
    },
    [sendMessage],
  );

  if (project.status === "idle" || project.status === "loading") {
    return (
      <main className="flex min-h-dvh flex-col bg-slate-50 dark:bg-[#0B1220]">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-[#253247] dark:bg-[#080F1C] sm:px-5">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="shrink-0 rounded-full p-2 text-slate-600 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-[#253247]"
          >
            <ArrowLeft size={21} aria-hidden="true" />
          </button>
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            BuzAid ai
          </span>
        </header>
        <LoadingState
          variant="section"
          label="Loading BuzAid ai"
          description="Connecting to your business workspace…"
          className="flex-1"
        />
      </main>
    );
  }

  if (project.status === "error" || !project.data) {
    return (
      <main className="flex min-h-dvh flex-col bg-slate-50 dark:bg-[#0B1220]">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-[#253247] dark:bg-[#080F1C] sm:px-5">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="shrink-0 rounded-full p-2 text-slate-600 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-[#253247]"
          >
            <ArrowLeft size={21} aria-hidden="true" />
          </button>
          <span className="text-sm font-bold text-slate-900 dark:text-white">
            BuzAid ai
          </span>
        </header>
        <div className="flex flex-1 items-center justify-center p-4">
          <ErrorState
            compact
            title="We couldn't open BuzAid ai"
            description={
              project.error ??
              "Your business profile isn't available right now. Please try again."
            }
            onRetry={() => void loadProject(true)}
            retryLabel="Try again"
            homeHref="/user"
            homeLabel="Dashboard"
          />
        </div>
      </main>
    );
  }

  const aiUnconfigured = !statusLoading && status !== null && !status.configured;

  return (
    <main className="flex h-dvh w-full flex-col bg-slate-50 dark:bg-[#0B1220] lg:items-center lg:justify-center lg:p-4">
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-white dark:bg-[#111C2E] lg:max-w-5xl lg:rounded-3xl lg:border lg:border-slate-200/80 lg:shadow-sm lg:dark:border-[#253247]">
        {/* Top Bar */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-[#253247] dark:bg-[#080F1C] sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleBack}
              aria-label="Go back"
              title="Go back"
              className="shrink-0 rounded-full p-2 text-slate-600 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-[#253247]"
            >
              <ArrowLeft size={21} aria-hidden="true" />
            </button>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/20">
              <Sparkles size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-base font-bold text-slate-900 dark:text-white">
                  BuzAid ai
                </h1>
                <span className="hidden rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 sm:inline-block">
                  {activeModelMeta.label}
                </span>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                Intelligent assistant for {project.data.business_name}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New chat"
              title="New chat"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-[#172A46] dark:hover:text-white sm:px-3"
            >
              <Plus size={15} aria-hidden="true" />
              <span className="hidden sm:inline">New chat</span>
            </button>
            <Link
              href="/user/ai/settings"
              aria-label="AI settings"
              title="AI settings"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300 dark:hover:bg-[#172A46] dark:hover:text-white sm:px-3"
            >
              <Settings size={14} aria-hidden="true" />
              <span className="hidden sm:inline">Settings</span>
            </Link>
          </div>
        </header>

        {/* Status Alerts */}
        {!settings.enabled && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 sm:px-6"
          >
            <span>BuzAid ai is currently paused in your AI settings.</span>
            <Link
              href="/user/ai/settings"
              className="font-semibold underline underline-offset-2"
            >
              Re-enable in Settings
            </Link>
          </div>
        )}

        {aiUnconfigured && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100 sm:px-6"
          >
            <span>
              Server setup needed: set <code className="font-mono font-semibold">GERMINI_API_KEY</code> in your deployment environment variables to enable live AI responses.
            </span>
            <button
              type="button"
              onClick={() => void checkAiStatus()}
              className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
            >
              <RotateCcw size={12} aria-hidden="true" />
              Recheck
            </button>
          </div>
        )}

        {statusError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200 sm:px-6"
          >
            <span>{statusError}</span>
            <button
              type="button"
              onClick={() => void checkAiStatus()}
              className="shrink-0 font-semibold underline"
            >
              Retry
            </button>
          </div>
        )}

        {/* Messages Scroll Area */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="chat-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6"
        >
          {messages.length === 0 && !isSending ? (
            <div className="mx-auto flex max-w-2xl flex-col items-center py-6 text-center sm:py-10">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Sparkles size={26} aria-hidden="true" />
              </div>
              <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                Meet BuzAid ai
              </h2>
              <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {BUZAID_AI_WELCOME_MESSAGE}
              </p>

              <div className="mt-7 grid w-full grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                {SUGGESTED_AI_QUESTIONS.map((item, idx) => {
                  const Icon = SHORTCUT_ICONS[idx % SHORTCUT_ICONS.length];
                  return (
                    <button
                      key={item.label}
                      type="button"
                      disabled={!settings.enabled || aiUnconfigured}
                      onClick={() => void sendMessage(item.prompt)}
                      className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-left transition hover:border-blue-300 hover:bg-blue-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:hover:border-blue-500/40 dark:hover:bg-[#172A46]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-sm dark:bg-[#111C2E] dark:text-blue-400">
                        <Icon size={17} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                          {item.label}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">
                          {item.prompt}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((msg) => (
                <ChatMessageRow
                  key={msg.id}
                  msg={msg}
                  copied={copiedId === msg.id}
                  confirmingActionId={confirmingActionId}
                  onCopy={handleCopy}
                  onConfirmAction={handleConfirmAction}
                  onCancelAction={handleCancelAction}
                  onEditReplyInInbox={handleEditReplyInInbox}
                  onRetry={() => handleRetryMessage(msg)}
                  canRetry={Boolean(msg.error)}
                />
              ))}

              {/* Active streaming / thinking message */}
              {isSending && (
                <article className="flex justify-start">
                  <div className="flex min-w-0 max-w-[95%] items-start gap-2.5 sm:max-w-[88%]">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                      <Sparkles size={15} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-[#253247] dark:bg-[#0B1220]">
                      {streamingTools.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {streamingTools.map((tool, index) => (
                            <span
                              key={`stream-${tool.name}-${index}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300"
                            >
                              <CheckCircle2
                                size={11}
                                className={
                                  tool.status === "error"
                                    ? "text-amber-500"
                                    : "text-emerald-600 dark:text-emerald-400"
                                }
                                aria-hidden="true"
                              />
                              {tool.label}
                            </span>
                          ))}
                        </div>
                      )}

                      {streamingContent ? (
                        <div>
                          <SafeMarkdown content={streamingContent} />
                          <span
                            aria-hidden="true"
                            className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-blue-600 align-middle"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                          <Loader2
                            size={14}
                            className="animate-spin text-blue-600 dark:text-blue-400"
                            aria-hidden="true"
                          />
                          <span>{statusLabel || "Thinking…"}</span>
                        </div>
                      )}

                      {streamingActions.map((action) => (
                        <div
                          key={action.id}
                          className="mt-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs font-medium text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                        >
                          Preparing confirmation: {action.title}
                        </div>
                      ))}
                    </div>
                  </div>
                </article>
              )}

              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Composer — AI Studio inspired prompt bar */}
        <footer className="shrink-0 bg-gradient-to-t from-white via-white to-white/95 px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2 dark:from-[#111C2E] dark:via-[#111C2E] dark:to-[#111C2E]/95 sm:px-5 lg:pb-4">
          <form onSubmit={handleSubmit} className="mx-auto max-w-3xl">
            <div
              className={
                isSending
                  ? "buzaid-ai-input-glow transition-all duration-200"
                  : "rounded-[26px] transition-all duration-200"
              }
            >
              <div
                className={`relative rounded-[24px] transition-all duration-200 ${
                  isSending
                    ? "bg-white dark:bg-[#0B1220]"
                    : "border border-slate-200/90 bg-[#F8FAFC] shadow-[0_6px_24px_-12px_rgba(15,23,42,0.12)] focus-within:border-[#2563EB] focus-within:bg-white focus-within:shadow-[0_10px_32px_-12px_rgba(37,99,235,0.22)] focus-within:ring-2 focus-within:ring-[#2563EB]/15 dark:border-[#253247] dark:bg-[#0B1220] dark:shadow-[0_10px_28px_-14px_rgba(0,0,0,0.55)] dark:focus-within:border-[#3B82F6] dark:focus-within:bg-[#0D1626] dark:focus-within:ring-[#2563EB]/25"
                }`}
              >
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={!settings.enabled}
                  maxLength={2000}
                  placeholder={
                    !settings.enabled
                      ? "BuzAid ai is paused — enable it in Settings"
                      : isSending
                        ? "Thinking… press Stop or type a follow-up"
                        : "Ask about sales, debts, queues, services, or record a sale…"
                  }
                  aria-label="Message BuzAid ai"
                  className="chat-scrollbar block max-h-[180px] min-h-[44px] w-full resize-none overflow-y-hidden bg-transparent px-4 pb-2 pt-3.5 text-[15px] leading-6 text-[#0F172A] outline-none placeholder:text-[#64748B] disabled:cursor-not-allowed disabled:opacity-65 dark:text-[#F8FAFC] dark:placeholder:text-[#94A3B8] sm:px-5"
                />

                {/* Bottom Studio Toolbar */}
                <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1 sm:px-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div ref={modelMenuRef} className="relative">
                      <button
                        type="button"
                        onClick={() => setModelMenuOpen((open) => !open)}
                        aria-haspopup="listbox"
                        aria-expanded={modelMenuOpen}
                        aria-label="Select AI mode"
                        className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-medium text-[#0F172A] transition hover:bg-slate-200/65 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] dark:text-[#F8FAFC] dark:hover:bg-[#172A46]"
                      >
                        <Sparkles
                          size={13}
                          className="shrink-0 text-[#2563EB] dark:text-blue-400"
                          aria-hidden="true"
                        />
                        <span className="max-w-[140px] truncate sm:max-w-none">
                          {activeModelMeta.label}
                        </span>
                        <ChevronDown
                          size={13}
                          className={`shrink-0 text-[#64748B] transition-transform duration-150 dark:text-[#94A3B8] ${
                            modelMenuOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </button>

                      {modelMenuOpen && (
                        <div
                          role="listbox"
                          aria-label="AI modes"
                          className="absolute bottom-full left-0 z-30 mb-2 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-[#253247] dark:bg-[#111C2E]"
                        >
                          {ALLOWED_AI_MODELS.map((option) => {
                            const selected = option.id === settings.model;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => handleSelectModel(option.id)}
                                className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                                  selected
                                    ? "bg-[#EFF6FF] dark:bg-[#172A46]"
                                    : "hover:bg-slate-50 dark:hover:bg-[#0B1220]"
                                }`}
                              >
                                <Check
                                  size={14}
                                  className={`mt-0.5 shrink-0 ${
                                    selected
                                      ? "text-[#2563EB] opacity-100 dark:text-blue-400"
                                      : "opacity-0"
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="min-w-0 flex-1">
                                  <span className="block text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                                    {option.label}
                                  </span>
                                  <span className="mt-0.5 block text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8]">
                                    {option.description}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <span className="hidden text-[11px] text-[#64748B] dark:text-[#94A3B8] sm:inline">
                      Enter to send · Shift+Enter for new line
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {input.length > 0 && (
                      <span
                        className={`text-[11px] tabular-nums ${
                          input.length > 1800
                            ? "font-medium text-amber-600 dark:text-amber-400"
                            : "text-[#64748B] dark:text-[#94A3B8]"
                        }`}
                      >
                        {input.length}/2000
                      </span>
                    )}

                    {isSending && !input.trim() ? (
                      <button
                        type="button"
                        onClick={handleStopGenerating}
                        aria-label="Stop response"
                        title="Stop response"
                        className="buzaid-ai-send-glow flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                      >
                        <Square size={14} fill="currentColor" aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!input.trim() || !settings.enabled || aiUnconfigured}
                        aria-label="Send message"
                        title="Send message"
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                          input.trim() && settings.enabled && !aiUnconfigured
                            ? "bg-[#2563EB] text-white shadow-sm shadow-[#2563EB]/30 hover:bg-blue-700 active:scale-95"
                            : "cursor-not-allowed bg-slate-200 text-[#64748B] dark:bg-[#1E293B] dark:text-[#94A3B8]"
                        }`}
                      >
                        <ArrowUp size={19} strokeWidth={2.25} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </form>
        </footer>
      </div>
    </main>
  );
}
