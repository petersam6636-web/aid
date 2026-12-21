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
  Ban,
  Check,
  Clock3,
  Copy,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Store,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { fetchCustomerQueueRecords, type CustomerQueueRecord } from "@/lib/customer/queue-records";

type QueueRecordsMode = "active" | "history" | "codes";

const pageContent: Record<
  QueueRecordsMode,
  { title: string; description: string; emptyTitle: string; emptyText: string }
> = {
  active: {
    title: "Your queue",
    description: "See your active queue entries and how busy each service is.",
    emptyTitle: "No active queues",
    emptyText: "When you join a business queue, your entry will appear here.",
  },
  history: {
    title: "Queue history",
    description: "Review the services you have completed or cancelled.",
    emptyTitle: "No queue history yet",
    emptyText: "Completed and cancelled queue entries will appear here.",
  },
  codes: {
    title: "Queue codes",
    description: "Find and copy the queue codes for services you have joined.",
    emptyTitle: "No queue codes yet",
    emptyText: "Your queue codes will be saved here after you join a queue.",
  },
};

function getQueueStatus(queue: CustomerQueueRecord) {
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
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
        <Store size={21} aria-hidden="true" />
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={`${businessName} logo`}
      onError={() => setImageFailed(true)}
      className="h-12 w-12 shrink-0 rounded-xl object-cover"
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
      setRecords((current) =>
        current.map((record) =>
          record.id === queueToCancel.id
            ? { ...record, cancelled: true, cancelled_at: cancelledAt }
            : record,
        ),
      );
      setCancelSuccess(
        `Your queue at ${queueToCancel.project?.business_name ?? "the business"} was cancelled.`,
      );
      setQueueToCancel(null);
      setCancelName("");
      setCancelPin("");
      setCancelQueueCode("");
      window.dispatchEvent(new Event("buzaid:queue-records-updated"));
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
    setQueueToCancel(null);
    setCancelName("");
    setCancelPin("");
    setCancelQueueCode("");
    setCancelError(null);
  };

  const content = pageContent[mode];

  return (
    <main className="mx-auto min-h-[calc(100dvh-120px)] w-full max-w-3xl px-4 pb-32 pt-6 sm:px-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {content.title}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {content.description}
          </p>
        </div>
        {mode === "codes" ? (
          <Link
            href="/settings"
            className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              void loadRecords();
            }}
            disabled={loading}
            aria-label="Refresh queue records"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        )}
      </header>

      {!signedIn && !loading && (
        <section className="mt-6 rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-500/30 dark:bg-blue-500/10">
          <h2 className="font-semibold text-slate-900 dark:text-white">
            You are not logged in
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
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
            className="mt-4 inline-flex min-h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Log in or create an account
          </Link>
        </section>
      )}

      {error && !loading && (
        <section
          role="alert"
          className="mt-6 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
        >
          <AlertCircle size={19} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void loadRecords();
              }}
              className="mt-3 font-semibold underline underline-offset-2"
            >
              Try again
            </button>
          </div>
        </section>
      )}

      {cancelSuccess && mode === "active" && (
        <p
          role="status"
          className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          {cancelSuccess}
        </p>
      )}

      {loading && (
        <div
          role="status"
          className="flex items-center justify-center gap-3 py-20 text-sm text-slate-500 dark:text-slate-400"
        >
          <LoaderCircle size={20} className="animate-spin text-blue-600" />
          Loading your queue records...
        </div>
      )}

      {signedIn && !loading && !error && visibleRecords.length === 0 && (
        <section className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center dark:border-slate-700 dark:bg-[#111C2E]">
          <Store
            size={32}
            className="mx-auto mb-3 text-slate-400"
            aria-hidden="true"
          />
          <h2 className="font-semibold text-slate-900 dark:text-white">
            {content.emptyTitle}
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            {content.emptyText}
          </p>
          {mode === "active" && (
            <Link
              href="/home"
              className="mt-5 inline-flex min-h-10 items-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Explore businesses
            </Link>
          )}
        </section>
      )}

      {signedIn && !loading && !error && visibleRecords.length > 0 && (
        <div className="mt-6 space-y-3">
          {visibleRecords.map((queue) => {
            const status = getQueueStatus(queue);
            return (
              <article
                key={queue.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-[#111C2E] sm:p-5"
              >
                <div className="flex items-start gap-3">
                  <QueueProjectAvatar
                    src={queue.project?.business_logo ?? null}
                    businessName={queue.project?.business_name ?? "Business"}
                  />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold text-slate-900 dark:text-white">
                      {queue.project?.business_name ?? "Business"}
                    </h2>
                    <p className="mt-0.5 truncate text-sm text-slate-600 dark:text-slate-300">
                      {queue.service?.service_name ?? "Service"}
                    </p>
                    {mode === "history" && (
                      <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                        Queue name: {queue.name}
                      </p>
                    )}
                    {mode !== "codes" && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <Clock3 size={13} aria-hidden="true" />
                        Joined {formatQueueDate(queue.created_at)}
                      </p>
                    )}
                    {queue.served && queue.served_at && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300">
                        <Check size={13} aria-hidden="true" />
                        Served {formatQueueDate(queue.served_at)} · PIN verified
                      </p>
                    )}
                    {queue.cancelled && queue.cancelled_at && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                        <Ban size={13} aria-hidden="true" />
                        Cancelled {formatQueueDate(queue.cancelled_at)}
                      </p>
                    )}
                  </div>
                  {mode !== "codes" && (
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                        status === "Served"
                          ? "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"
                          : status === "Cancelled"
                            ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            : status === "Called"
                              ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                              : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                      }`}
                    >
                      {status}
                    </span>
                  )}
                </div>

                <div
                  className={
                    mode === "codes"
                      ? "mt-3"
                      : "mt-4 grid gap-3 sm:grid-cols-2"
                  }
                >
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-3 dark:bg-[#0B1220]">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          Queue code
                        </p>
                        <p className="mt-1 font-mono text-lg font-bold tracking-widest text-slate-900 dark:text-white">
                          {queue.queue_code}
                        </p>
                      </div>
                      {mode !== "history" && (
                        <button
                          type="button"
                          onClick={() => void copyQueueCode(queue.queue_code)}
                          aria-label={`Copy queue code ${queue.queue_code}`}
                          className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {copiedCode === queue.queue_code ? (
                            <Check size={15} aria-hidden="true" />
                          ) : (
                            <Copy size={15} aria-hidden="true" />
                          )}
                          {copiedCode === queue.queue_code ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                    {mode === "active" && !queue.called_at && (
                      <div className="rounded-xl bg-blue-50 px-3 py-3 dark:bg-blue-500/10">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                          People waiting
                        </p>
                        <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                          {queue.waitingCount}
                        </p>
                      </div>
                    )}
                </div>

                {mode !== "history" && copiedCode === queue.queue_code && (
                  <p role="status" className="mt-2 text-xs text-green-700 dark:text-green-300">
                    Queue code copied.
                  </p>
                )}
                {mode !== "history" && copyError && copyErrorCode === queue.queue_code && (
                  <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">
                    {copyError}
                  </p>
                )}

                {mode !== "codes" && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4 dark:border-slate-700">
                    {mode !== "history" && (
                      <Link
                        href={`/indox?project=${encodeURIComponent(queue.project_id)}`}
                        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <MessageCircle size={15} aria-hidden="true" />
                        Chat with business
                      </Link>
                    )}
                    {queue.project && (
                      <Link
                        href={`/queue/${encodeURIComponent(queue.project_id)}`}
                        className="inline-flex min-h-10 items-center rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {mode === "history" ? "Visit business" : "View business"}
                      </Link>
                    )}
                    {mode === "active" && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelError(null);
                          setCancelName(queue.name);
                          setCancelPin("");
                          setCancelQueueCode(queue.queue_code);
                          setQueueToCancel(queue);
                        }}
                        className="inline-flex min-h-10 w-full basis-full items-center justify-center gap-2 rounded-lg border border-red-200 px-3 text-xs font-semibold text-red-700 transition hover:bg-red-50 dark:border-red-500/30 dark:text-red-300 dark:hover:bg-red-500/10"
                      >
                        <Ban size={15} aria-hidden="true" />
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancelBusy) {
              closeCancelDialog();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-queue-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E] sm:p-6"
          >
            <h2
              id="cancel-queue-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Cancel your queue?
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Verify your name, 6-digit PIN and queue code to leave{" "}
              {queueToCancel.project?.business_name ?? "this queue"}.
            </p>

            <form className="mt-5 space-y-3" onSubmit={cancelQueue}>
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
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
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
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={cancelPin}
                    onChange={(event) =>
                      setCancelPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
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
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                  />
                </label>
              </div>
              {cancelError && (
                <p
                  role="alert"
                  className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  {cancelError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={cancelBusy}
                  onClick={closeCancelDialog}
                  className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Keep queue
                </button>
                <button
                  type="submit"
                  disabled={cancelBusy}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {cancelBusy && <LoaderCircle size={16} className="animate-spin" />}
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
