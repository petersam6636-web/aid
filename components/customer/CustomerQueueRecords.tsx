"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  BellRing,
  Check,
  Clock3,
  Copy,
  History as HistoryIcon,
  KeyRound,
  LoaderCircle,
  LogIn,
  MessageCircle,
  RefreshCw,
  Store,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchCustomerQueueRecords, type CustomerQueueRecord } from "@/lib/customer/queue-records";

type QueueRecordsMode = "active" | "history" | "codes";
type QueueStatus = "Served" | "Cancelled" | "Called" | "Waiting";

const pageContent: Record<
  QueueRecordsMode,
  {
    title: string;
    description: string;
    emptyTitle: string;
    emptyText: string;
    countLabel: string;
    icon: typeof Store;
  }
> = {
  active: {
    title: "Your queue",
    description: "See your active queue entries and how busy each service is.",
    emptyTitle: "No active queues",
    emptyText: "When you join a business queue, your entry will appear here.",
    countLabel: "active",
    icon: Ticket,
  },
  history: {
    title: "Queue history",
    description: "Review the services you have completed or cancelled.",
    emptyTitle: "No queue history yet",
    emptyText: "Completed and cancelled queue entries will appear here.",
    countLabel: "past",
    icon: HistoryIcon,
  },
  codes: {
    title: "Queue codes",
    description: "Find and copy the queue codes for services you have joined.",
    emptyTitle: "No queue codes yet",
    emptyText: "Your queue codes will be saved here after you join a queue.",
    countLabel: "saved",
    icon: KeyRound,
  },
};

const statusStyles: Record<QueueStatus, { badge: string; dot: string }> = {
  Waiting: {
    badge:
      "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25",
    dot: "bg-amber-500",
  },
  Called: {
    badge:
      "bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/30",
    dot: "animate-pulse bg-blue-500",
  },
  Served: {
    badge:
      "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-400/25",
    dot: "bg-emerald-500",
  },
  Cancelled: {
    badge:
      "bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-400/20",
    dot: "bg-slate-400",
  },
};

const cardClass =
  "rounded-3xl border border-slate-200/80 bg-white shadow-sm dark:border-slate-700/70 dark:bg-[#111C2E]";

const focusClass =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E]";

const inputClass =
  "h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/15 dark:border-slate-600 dark:bg-[#080F1C] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-[#080F1C] dark:focus:ring-blue-500/20";

function getQueueStatus(queue: CustomerQueueRecord): QueueStatus {
  if (queue.served) return "Served";
  if (queue.cancelled) return "Cancelled";
  if (queue.called_at) return "Called";
  return "Waiting";
}

function formatQueueDate(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
}

function QueueProjectAvatar({
  src,
  businessName,
}: {
  src: string | null;
  businessName: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  if (!src || imageFailed) {
    return (
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 text-white shadow-md shadow-blue-600/20 dark:shadow-none">
        <Store size={24} aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={`${businessName} logo`}
      onError={() => setImageFailed(true)}
      className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-slate-200 dark:ring-slate-700"
    />
  );
}

export default function CustomerQueueRecords({
  mode,
}: {
  mode: QueueRecordsMode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [records, setRecords] = useState<CustomerQueueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [signedIn, setSignedIn] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [copyErrorCode, setCopyErrorCode] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [queueToCancel, setQueueToCancel] =
    useState<CustomerQueueRecord | null>(null);
  const [cancelName, setCancelName] = useState("");
  const [cancelPin, setCancelPin] = useState("");
  const [cancelQueueCode, setCancelQueueCode] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [cancelDialogVisible, setCancelDialogVisible] = useState(false);
  const [cancellingQueueId, setCancellingQueueId] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    try {
      const {
        data: sessionData,
        error: sessionError,
      } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      setError(null);
      setCopyError(null);
      if (!sessionData.session) {
        setSignedIn(false);
        setCurrentUserId(null);
        setRecords([]);
        return;
      }

      const {
        data: authData,
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) {
        setSignedIn(false);
        setCurrentUserId(null);
        setRecords([]);
        return;
      }

      setCurrentUserId(authData.user.id);
      const nextRecords = await fetchCustomerQueueRecords(
        supabase,
        authData.user.id,
      );
      setSignedIn(true);
      setRecords(nextRecords);
    } catch (loadError) {
      console.error("Could not load customer queue records:", loadError);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Your queue records could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    void loadRecords();
    const refreshRecords = () => void loadRecords();
    window.addEventListener("buzaid:queue-records-updated", refreshRecords);
    return () => {
      window.removeEventListener("buzaid:queue-records-updated", refreshRecords);
    };
  }, [loadRecords]);

  const activeProjectIdsKey = useMemo(
    () =>
      [
        ...new Set(
          records
            .filter((queue) => !queue.served && !queue.cancelled)
            .map((queue) => queue.project_id),
        ),
      ]
        .sort()
        .join(","),
    [records],
  );

  useEffect(() => {
    if (!currentUserId) return;
    const channel = supabase
      .channel(`customer-queue-records:${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `user_id=eq.${currentUserId}`,
        },
        () => void loadRecords(),
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live queue-history updates are unavailable:", status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, loadRecords, supabase]);

  useEffect(() => {
    if (!currentUserId || !activeProjectIdsKey || mode !== "active") return;
    const projectIds = activeProjectIdsKey.split(",").filter(Boolean);
    const channel = supabase.channel(`customer-queue-positions:${currentUserId}`);
    for (const projectId of projectIds) {
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${projectId}`,
        },
        () => void loadRecords(),
      );
    }
    channel.subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Live queue position updates are unavailable:", status);
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [activeProjectIdsKey, currentUserId, loadRecords, mode, supabase]);

  // Change the "Copied" button back to "Copy" after 2 seconds.
  useEffect(() => {
    if (!copiedCode) return;
    const timer = window.setTimeout(() => setCopiedCode(null), 2000);
    return () => window.clearTimeout(timer);
  }, [copiedCode]);

  const visibleRecords = useMemo(
    () =>
      records.filter((queue) => {
        if (mode === "active") return !queue.served && !queue.cancelled;
        if (mode === "history") return queue.served || queue.cancelled;
        return true;
      }),
    [mode, records],
  );

  const copyQueueCode = async (queueCode: string) => {
    setCopyErrorCode(null);
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(queueCode);
      setCopiedCode(queueCode);
    } catch (copyFailure) {
      console.error("Could not copy the queue code:", copyFailure);
      setCopiedCode(null);
      setCopyErrorCode(queueCode);
      setCopyError("Could not copy automatically. Select and copy the code.");
    }
  };

  const cancelQueue = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!queueToCancel || cancelBusy) return;

    setCancelBusy(true);
    setCancelError(null);
    setCancelSuccess(null);
    try {
      const response = await fetch("/api/queue-cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          queueId: queueToCancel.id,
          projectId: queueToCancel.project_id,
          customerName: cancelName,
          pin: cancelPin,
          queueCode: cancelQueueCode,
        }),
      });
      const result: unknown = await response.json();
      if (
        typeof result !== "object" ||
        result === null ||
        !("error" in result || "cancelledAt" in result)
      ) {
        throw new Error("The queue cancellation response was invalid.");
      }
      if (!response.ok) {
        throw new Error(
          "error" in result && typeof result.error === "string"
            ? result.error
            : "This queue could not be cancelled.",
        );
      }
      if (!("cancelledAt" in result) || typeof result.cancelledAt !== "string") {
        throw new Error("The queue cancellation response was incomplete.");
      }

      const cancelledAt = result.cancelledAt;
      const cancelledQueue = queueToCancel;
      const messageSent =
        "messageSent" in result && result.messageSent === true;
      setCancelDialogVisible(false);
      setCancellingQueueId(cancelledQueue.id);
      setCancelSuccess(
        messageSent
          ? `Your queue at ${cancelledQueue.project?.business_name ?? "the business"} was cancelled and a message was sent to the business.`
          : `Your queue at ${cancelledQueue.project?.business_name ?? "the business"} was cancelled.`,
      );
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
      window.setTimeout(() => {
        setRecords((current) =>
          current.map((record) =>
            record.id === cancelledQueue.id
              ? { ...record, cancelled: true, cancelled_at: cancelledAt }
              : record,
          ),
        );
        setQueueToCancel(null);
        setCancelName("");
        setCancelPin("");
        setCancelQueueCode("");
        setCancellingQueueId(null);
        window.dispatchEvent(new Event("buzaid:queue-records-updated"));
      }, 300);
    } catch (cancelFailure) {
      console.error("Could not cancel customer queue:", cancelFailure);
      setCancelError(
        cancelFailure instanceof Error
          ? cancelFailure.message
          : "This queue could not be cancelled.",
      );
    } finally {
      setCancelBusy(false);
    }
  };

  const closeCancelDialog = () => {
    if (cancelBusy) return;
    setCancelDialogVisible(false);
    window.setTimeout(() => {
      setQueueToCancel(null);
      setCancelName("");
      setCancelPin("");
      setCancelQueueCode("");
      setCancelError(null);
    }, 280);
  };

  const content = pageContent[mode];
  const HeaderIcon = content.icon;
  const showList = signedIn && !loading && !error;

  return (
    <main className="mx-auto min-h-[calc(100dvh-120px)] w-full max-w-4xl px-4 pb-32 pt-5 sm:px-6">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-500 via-blue-600 to-blue-800 p-5 text-white shadow-xl shadow-blue-600/20 dark:from-blue-600 dark:via-blue-800 dark:to-[#0F1F45] dark:shadow-none dark:ring-1 dark:ring-blue-400/20 sm:p-7">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-14 h-48 w-48 rounded-full bg-white/10"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 right-20 h-40 w-40 rounded-full bg-white/5"
        />

        <div className="relative flex items-center justify-between gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
            <HeaderIcon size={23} aria-hidden="true" />
          </span>
          {mode === "codes" ? (
            <Link
              href="/settings"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white/15 px-4 text-sm font-semibold ring-1 ring-white/25 transition hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </Link>
          ) : null}
        </div>

        <h1 className="relative mt-5 text-2xl font-extrabold tracking-tight sm:text-3xl">
          {content.title}
        </h1>
        <p className="relative mt-1 max-w-md text-sm text-blue-100">
          {content.description}
        </p>
        {showList && visibleRecords.length > 0 && (
          <p className="relative mt-4 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-700">
            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
            {visibleRecords.length} {content.countLabel}
          </p>
        )}
      </header>

      {!signedIn && !loading && (
        <section className={`${cardClass} mt-5 px-6 py-10 text-center`}>
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
            <LogIn size={28} aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            You are not logged in
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Log in to access your queue entries and saved queue codes.
          </p>
          <Link
            href={`/register?next=${encodeURIComponent(
              mode === "codes"
                ? "/settings/queue-codes"
                : mode === "history"
                  ? "/history"
                  : "/queue",
            )}`}
            className={`${focusClass} mt-5 inline-flex min-h-12 items-center justify-center rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700 dark:shadow-none`}
          >
            Log in or create an account
          </Link>
        </section>
      )}

      {error && !loading && (
        <section
          role="alert"
          className="mt-5 flex items-start gap-3 rounded-3xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
        >
          <AlertCircle size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="break-words">{error}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadRecords();
              }}
              className={`${focusClass} mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 font-semibold text-white hover:bg-red-700`}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Try again
            </button>
          </div>
        </section>
      )}

      {cancelSuccess && mode === "active" && (
        <p
          role="status"
          className="mt-5 flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <Check size={18} aria-hidden="true" className="shrink-0" />
          {cancelSuccess}
        </p>
      )}

      {loading && (
        <div role="status" className="mt-5 space-y-4">
          <span className="sr-only">Loading your queue records...</span>
          {[0, 1].map((item) => (
            <div
              key={item}
              aria-hidden="true"
              className={`${cardClass} animate-pulse p-5`}
            >
              <div className="flex items-center gap-3">
                <div className="h-14 w-14 rounded-2xl bg-slate-200 dark:bg-slate-700" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-3 w-1/3 rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              </div>
              <div className="mt-5 h-20 rounded-2xl bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      )}

      {showList && visibleRecords.length === 0 && (
        <section className="mt-5 rounded-3xl border-2 border-dashed border-slate-200 bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-[#111C2E]">
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
            <HeaderIcon size={28} aria-hidden="true" />
          </span>
          <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            {content.emptyTitle}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            {content.emptyText}
          </p>
          {mode === "active" && (
            <Link
              href="/home"
              className={`${focusClass} mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-700 dark:shadow-none`}
            >
              Explore businesses
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          )}
        </section>
      )}

      {showList && visibleRecords.length > 0 && (
        <div className="mt-5 space-y-4">
          {visibleRecords.map((queue) => {
            const status = getQueueStatus(queue);
            const businessName = queue.project?.business_name ?? "Business";
            const isCopied = copiedCode === queue.queue_code;
            const showWaiting = mode === "active" && !queue.called_at;
            const isCalled = mode === "active" && status === "Called";

            return (
              <article
                key={queue.id}
                className={`${cardClass} overflow-hidden transition-[transform,opacity,box-shadow] duration-300 ease-out hover:shadow-lg motion-reduce:transition-none ${
                  isCalled ? "ring-2 ring-blue-500" : ""
                } ${
                  cancellingQueueId === queue.id
                    ? "translate-y-10 scale-[0.98] opacity-0"
                    : "translate-y-0 scale-100 opacity-100"
                }`}
              >
                {isCalled && (
                  <p className="flex items-center gap-2 bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white">
                    <BellRing size={16} aria-hidden="true" className="shrink-0" />
                    It&apos;s your turn. You have been called.
                  </p>
                )}

                <div className="p-4 sm:p-5">
                  <div className="flex items-start gap-3">
                    <QueueProjectAvatar
                      src={queue.project?.business_logo ?? null}
                      businessName={businessName}
                    />
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                        {businessName}
                      </h2>
                      <p className="mt-0.5 truncate text-sm text-slate-500 dark:text-slate-400">
                        {queue.service?.service_name ?? "Service"}
                      </p>
                      {mode !== "codes" && (
                        <span
                          className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${statusStyles[status].badge}`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 rounded-full ${statusStyles[status].dot}`}
                          />
                          {status}
                        </span>
                      )}
                    </div>
                  </div>

                  {mode !== "codes" && (
                    <div className="mt-4 space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {mode === "history" && (
                        <p className="truncate">
                          Queue name:{" "}
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {queue.name}
                          </span>
                        </p>
                      )}
                      <p className="flex items-center gap-1.5">
                        <Clock3 size={14} aria-hidden="true" className="shrink-0" />
                        Joined {formatQueueDate(queue.created_at)}
                      </p>
                      {queue.served && queue.served_at && (
                        <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                          <Check size={14} aria-hidden="true" className="shrink-0" />
                          Served {formatQueueDate(queue.served_at)} · PIN verified
                        </p>
                      )}
                      {queue.cancelled && queue.cancelled_at && (
                        <p className="flex items-center gap-1.5">
                          <Ban size={14} aria-hidden="true" className="shrink-0" />
                          Cancelled {formatQueueDate(queue.cancelled_at)}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Ticket section: queue code and people waiting */}
                <div className="border-t-2 border-dashed border-slate-200 bg-slate-50/70 p-4 dark:border-slate-700 dark:bg-[#0B1220]/60 sm:p-5">
                  <div className={showWaiting ? "grid gap-3 sm:grid-cols-[1fr_auto]" : ""}>
                    <div className="flex items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-blue-50 py-3 pl-4 pr-3 dark:border-blue-500/30 dark:bg-blue-500/10">
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700/80 dark:text-blue-300/80">
                          Queue code
                        </p>
                        <p className="mt-0.5 select-all font-mono text-2xl font-extrabold tracking-[0.18em] text-blue-800 dark:text-blue-100 sm:text-3xl">
                          {queue.queue_code}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void copyQueueCode(queue.queue_code)}
                        aria-label={`Copy queue code ${queue.queue_code}`}
                        className={`${focusClass} inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold text-white transition active:scale-95 ${
                          isCopied
                            ? "bg-emerald-600"
                            : "bg-blue-600 shadow-md shadow-blue-600/25 hover:bg-blue-700 dark:shadow-none"
                        }`}
                      >
                        {isCopied ? (
                          <Check size={16} aria-hidden="true" />
                        ) : (
                          <Copy size={16} aria-hidden="true" />
                        )}
                        {isCopied ? "Copied" : "Copy"}
                      </button>
                    </div>

                    {showWaiting && (
                      <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col justify-center gap-1 rounded-2xl border border-blue-200 bg-white px-4 py-3 dark:border-blue-500/30 dark:bg-[#111C2E] sm:min-w-[120px] sm:items-center">
                          <p className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                            Your position
                          </p>
                          <p className="text-2xl font-extrabold text-slate-900 dark:text-white">
                            {queue.position !== null ? `#${queue.position}` : "—"}
                          </p>
                        </div>
                        <div className="flex flex-col justify-center gap-1 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700 dark:bg-[#111C2E] sm:min-w-[120px] sm:items-center">
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            <Users size={15} aria-hidden="true" />
                            People waiting
                          </p>
                          <p className="text-2xl font-extrabold text-slate-900 dark:text-white">
                            {queue.waitingCount}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {isCopied && (
                    <p role="status" className="sr-only">
                      Queue code copied.
                    </p>
                  )}
                  {copyError && copyErrorCode === queue.queue_code && (
                    <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">
                      {copyError}
                    </p>
                  )}
                </div>

                {mode !== "codes" && (mode === "active" || queue.project) && (
                  <div className="border-t border-slate-100 p-4 dark:border-slate-700/70 sm:px-5">
                    <div className="flex flex-wrap gap-2">
                      {mode === "active" && (
                        <Link
                          href={`/indox?project=${encodeURIComponent(queue.project_id)}`}
                          className={`${focusClass} inline-flex min-h-11 flex-1 basis-40 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white transition hover:bg-blue-700`}
                        >
                          <MessageCircle size={16} aria-hidden="true" />
                          Chat with business
                        </Link>
                      )}
                      {queue.project && (
                        <Link
                          href={`/queue/${encodeURIComponent(queue.project_id)}`}
                          className={`${focusClass} inline-flex min-h-11 flex-1 basis-32 items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/10 dark:hover:text-blue-300`}
                        >
                          {mode === "history" ? "Visit business" : "View business"}
                        </Link>
                      )}
                    </div>
                    {mode === "active" && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelError(null);
                          setCancelName(queue.name);
                          setCancelPin("");
                          setCancelQueueCode(queue.queue_code);
                          setQueueToCancel(queue);
                          setCancelDialogVisible(false);
                          window.requestAnimationFrame(() => {
                            window.requestAnimationFrame(() =>
                              setCancelDialogVisible(true),
                            );
                          });
                        }}
                        className={`${focusClass} mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-red-600 transition-[transform,background-color] duration-200 hover:bg-red-50 active:scale-[0.98] dark:text-red-300 dark:hover:bg-red-500/10`}
                      >
                        <Ban size={16} aria-hidden="true" />
                        Cancel queue
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {queueToCancel && (
        <div
          className={`fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/60 backdrop-blur-sm transition-[opacity,background-color] duration-[280ms] ease-out sm:items-center sm:p-4 ${
            cancelDialogVisible ? "opacity-100" : "opacity-0"
          }`}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancelBusy) {
              closeCancelDialog();
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeCancelDialog();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-queue-title"
            className={`max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl transition-[transform,opacity] duration-[280ms] ease-out dark:border-slate-700 dark:bg-[#111C2E] sm:rounded-3xl sm:p-6 ${
              cancelDialogVisible
                ? "translate-y-0 opacity-100"
                : "translate-y-full opacity-0 sm:translate-y-6 sm:scale-[0.98]"
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300">
                <Ban size={22} aria-hidden="true" />
              </span>
              <button
                type="button"
                disabled={cancelBusy}
                onClick={closeCancelDialog}
                aria-label="Close"
                className={`${focusClass} flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800`}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <h2
              id="cancel-queue-title"
              className="mt-4 text-xl font-bold text-slate-900 dark:text-white"
            >
              Cancel your queue?
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Verify your name, 6-digit PIN and queue code to leave{" "}
              {queueToCancel.project?.business_name ?? "this queue"}.
            </p>

            <form className="mt-5 space-y-4" onSubmit={cancelQueue}>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Customer name
                </span>
                <input
                  type="text"
                  autoComplete="name"
                  maxLength={120}
                  required
                  value={cancelName}
                  onChange={(event) => setCancelName(event.target.value)}
                  className={`${inputClass} text-base`}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    6-digit PIN
                  </span>
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    autoFocus
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={cancelPin}
                    onChange={(event) =>
                      setCancelPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className={`${inputClass} text-center font-mono text-base tracking-[0.3em]`}
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Queue code
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={cancelQueueCode}
                    onChange={(event) =>
                      setCancelQueueCode(
                        event.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                    className={`${inputClass} text-center font-mono text-base tracking-[0.2em]`}
                  />
                </label>
              </div>
              {cancelError && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  <AlertCircle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
                  {cancelError}
                </p>
              )}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  disabled={cancelBusy}
                  onClick={closeCancelDialog}
                  className={`${focusClass} min-h-12 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800`}
                >
                  Keep queue
                </button>
                <button
                  type="submit"
                  disabled={cancelBusy}
                  className={`${focusClass} inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60`}
                >
                  {cancelBusy && (
                    <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
                  )}
                  {cancelBusy ? "Cancelling..." : "Confirm cancel"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}