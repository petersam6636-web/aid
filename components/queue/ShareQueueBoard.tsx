"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock3,
  LoaderCircle,
  Lock,
  Phone,
  Unlock,
  UserRound,
  Users,
  X,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import {
  clearShareQueueLock,
  readShareQueueLock,
  verifyShareQueuePassword,
} from "@/lib/queue/share-queue-lock";
import type { QueueCustomerPreview } from "@/components/customer-dashboard/types";
import { getSafeProfileImageUrl } from "@/lib/profile/validation";
import {
  formatQueueCustomers,
  getQueuePositionStatus,
  type QueueCustomerRoleInput,
  type QueuePersonInput,
  type QueueServiceInput,
} from "@/lib/queue/format-customers";
import {
  getAppErrorDetails,
  isSessionError,
  type AppErrorDetails,
} from "@/lib/errors";
import { ErrorBanner } from "@/components/ui/ErrorState";

const rankStyles = [
  "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  "bg-slate-200 text-slate-700 dark:bg-slate-600/40 dark:text-slate-200",
  "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300",
];

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function formatJoinedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Join time unavailable";
  return date.toLocaleString("en-GH", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function QueueCustomerAvatar({
  photoUrl,
  customerName,
}: {
  photoUrl: string | null | undefined;
  customerName: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const safeUrl = getSafeProfileImageUrl(photoUrl);
  const showImage = Boolean(safeUrl && failedUrl !== safeUrl);

  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
      {showImage && safeUrl ? (
        <Image
          src={safeUrl}
          alt={customerName}
          width={44}
          height={44}
          unoptimized
          onError={() => setFailedUrl(safeUrl)}
          className="h-full w-full object-cover"
        />
      ) : (
        getInitials(customerName) || <UserRound size={18} />
      )}
    </div>
  );
}

export default function ShareQueueBoard({ projectId }: { projectId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [customers, setCustomers] = useState<QueueCustomerPreview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AppErrorDetails | null>(null);
  const [live, setLive] = useState(false);

  // Lock state loaded from localStorage
  const [isLocked, setIsLocked] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);

  const requestIdRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);
  const activeIdsRef = useRef<Set<string>>(new Set());
  const activeUserIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const nextIds = new Set<string>();
    const nextUserIds = new Set<string>();
    for (const customer of customers) {
      nextIds.add(customer.id);
      if (customer.userId) nextUserIds.add(customer.userId);
    }
    activeIdsRef.current = nextIds;
    activeUserIdsRef.current = nextUserIds;
  }, [customers]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const lock = readShareQueueLock(projectId);
      setIsLocked(Boolean(lock?.locked));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectId]);

  useEffect(() => {
    if (!unlockModalOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !unlockBusy) {
        setUnlockModalOpen(false);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [unlockBusy, unlockModalOpen]);

  const loadBoardData = useCallback(
    async (silent = false) => {
      const normalizedProjectId = projectId.trim();
      if (!normalizedProjectId) {
        setCustomers([]);
        setError({
          kind: "not_found",
          title: "Queue link unavailable",
          message:
            "This queue display link is missing business details. Please go back and open Share Queue again.",
          isSessionError: false,
        });
        setLoading(false);
        return;
      }

      const requestId = ++requestIdRef.current;
      if (!silent) {
        setLoading(true);
      }

      try {
        // Ensure any persisted Supabase auth session is hydrated before querying under RLS.
        await supabase.auth.getSession().catch(() => null);
        if (requestId !== requestIdRef.current) return;

        const [servicesRes, queuesRes] = await Promise.all([
          supabase
            .from("services")
            .select("id,service_name")
            .eq("project_id", normalizedProjectId),
          supabase
            .from("service_queues")
            .select(
              "id,user_id,name,phone_number,project_id,service_id,userMode,served,served_at,created_at,cancelled,cancelled_at,called_at",
            )
            .eq("project_id", normalizedProjectId)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true }),
        ]);

        if (requestId !== requestIdRef.current) return;
        if (queuesRes.error) throw queuesRes.error;
        if (servicesRes.error) {
          if (isSessionError(servicesRes.error)) throw servicesRes.error;
          console.warn(
            "Could not load service names for shared queue board:",
            servicesRes.error,
          );
        }

        const activeQueueRows = (queuesRes.data ?? [])
          .filter((row) => row.served !== true && row.cancelled !== true)
          .sort((left, right) => {
            const diff =
              new Date(left.created_at).getTime() -
              new Date(right.created_at).getTime();
            if (diff !== 0) return diff;
            return left.id.localeCompare(right.id);
          });

        const customerUserIds = [
          ...new Set(
            activeQueueRows
              .map((queue) => queue.user_id)
              .filter((userId): userId is string => Boolean(userId)),
          ),
        ];

        const rolesRes = customerUserIds.length
          ? await supabase
              .from("roles")
              .select("user_id,user_name,photo,phone_number")
              .in("user_id", customerUserIds)
          : { data: [], error: null };

        if (requestId !== requestIdRef.current) return;
        if (rolesRes.error) {
          if (isSessionError(rolesRes.error)) throw rolesRes.error;
          console.warn(
            "Could not load customer profile details for shared queue board:",
            rolesRes.error,
          );
        }

        const mapped = formatQueueCustomers({
          people: activeQueueRows as QueuePersonInput[],
          customers: (rolesRes.data ?? []) as QueueCustomerRoleInput[],
          services: (servicesRes.data ?? []) as QueueServiceInput[],
        });

        setCustomers(mapped);
        setError(null);
      } catch (loadError) {
        if (requestId !== requestIdRef.current) return;
        const details = getAppErrorDetails(
          loadError,
          "We couldn't load the queue display right now. Please try again in a moment.",
          "ShareQueueBoard",
        );
        if (!silent || details.isSessionError) {
          setError(details);
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [projectId, supabase],
  );

  const scheduleRefresh = useCallback(
    (delayMs = 60) => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void loadBoardData(true);
      }, delayMs);
    },
    [loadBoardData],
  );

  useEffect(() => {
    let active = true;
    const initialTimer = window.setTimeout(() => {
      if (!active) return;
      void loadBoardData(false);
    }, 0);

    const handleQueueChange = (payload: {
      eventType?: string;
      new?: unknown;
      old?: unknown;
    }) => {
      const nextRow = isRecord(payload.new) ? payload.new : null;
      const oldRow = isRecord(payload.old) ? payload.old : null;
      const eventType = payload.eventType;

      if (eventType === "DELETE") {
        const deletedId = typeof oldRow?.id === "string" ? oldRow.id : null;
        if (!deletedId || !activeIdsRef.current.has(deletedId)) return;
        setCustomers((previous) =>
          previous.filter((customer) => customer.id !== deletedId),
        );
        scheduleRefresh(40);
        return;
      }

      if (nextRow && typeof nextRow.id === "string") {
        const rowId = nextRow.id;
        const isRemoved = nextRow.served === true || nextRow.cancelled === true;
        if (isRemoved) {
          setCustomers((previous) =>
            previous.filter((customer) => customer.id !== rowId),
          );
        } else if (eventType === "UPDATE") {
          const isCalled = Boolean(nextRow.called_at);
          setCustomers((previous) =>
            previous.map((customer) =>
              customer.id === rowId
                ? { ...customer, status: isCalled ? "called" : "waiting" }
                : customer,
            ),
          );
        }
      }

      scheduleRefresh(40);
    };

    const normalizedProjectId = projectId.trim();
    const channel = supabase
      .channel(`share-queue-board:${normalizedProjectId || "empty"}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${normalizedProjectId}`,
        },
        handleQueueChange,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${normalizedProjectId}`,
        },
        handleQueueChange,
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "service_queues",
        },
        handleQueueChange,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "services",
          filter: `project_id=eq.${normalizedProjectId}`,
        },
        () => scheduleRefresh(80),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "roles",
        },
        (payload) => {
          const row = isRecord(payload.new) ? payload.new : null;
          const userId = typeof row?.user_id === "string" ? row.user_id : null;
          if (!userId || !activeUserIdsRef.current.has(userId)) return;
          scheduleRefresh(80);
        },
      )
      .subscribe((status) => {
        if (!active) return;
        const isSubscribed = status === "SUBSCRIBED";
        setLive(isSubscribed);
        if (isSubscribed) {
          void loadBoardData(true);
        }
      });

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void loadBoardData(true);
      }
    };

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange(() => {
      scheduleRefresh(40);
    });

    window.addEventListener("focus", handleVisibilityOrFocus);
    window.addEventListener("online", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      authSubscription.unsubscribe();
      window.removeEventListener("focus", handleVisibilityOrFocus);
      window.removeEventListener("online", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      void supabase.removeChannel(channel);
    };
  }, [loadBoardData, projectId, scheduleRefresh, supabase]);

  // Safety-net sync: faster when reconnecting, gentle periodic sweep while live
  useEffect(() => {
    const intervalMs = live ? 12_000 : 4_000;
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadBoardData(true);
      }
    }, intervalMs);
    return () => window.clearInterval(interval);
  }, [live, loadBoardData]);

  const handleBackOrUnlock = () => {
    if (isLocked) {
      setUnlockPassword("");
      setUnlockError("");
      setUnlockModalOpen(true);
      return;
    }
    router.push("/user/settings");
  };

  const handleUnlockSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (unlockBusy) return;
    setUnlockBusy(true);
    setUnlockError("");
    try {
      const ok = await verifyShareQueuePassword(projectId, unlockPassword);
      if (!ok) {
        setUnlockError("Incorrect password. Please try again.");
        return;
      }
      clearShareQueueLock(projectId);
      setIsLocked(false);
      setUnlockModalOpen(false);
      setUnlockPassword("");
      router.push("/user/settings");
    } catch {
      setUnlockError("Could not verify password on this browser.");
    } finally {
      setUnlockBusy(false);
    }
  };

  return (
    <main className="min-h-dvh w-full bg-slate-50 text-slate-900 dark:bg-[#0B1220] dark:text-slate-100">
      <div className="mx-auto flex min-h-dvh w-full max-w-[1440px] flex-col px-4 py-4 sm:px-6 sm:py-6 lg:px-8">
        {/* Back / Unlock button only */}
        <div className="mb-4 flex items-center justify-start">
          <button
            type="button"
            onClick={handleBackOrUnlock}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              isLocked
                ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
            }`}
          >
            {isLocked ? (
              <>
                <Lock size={14} aria-hidden="true" />
                Back
              </>
            ) : (
              <>
                <ArrowLeft size={14} aria-hidden="true" />
                Back
              </>
            )}
          </button>
        </div>

        {/* Full scrollable waiting queue list */}
        <section
          aria-label="Live queue customers"
          className="flex-1 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 dark:border-[#253247] dark:bg-[#111C2E]"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                Current queue
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Earliest joiners first · Updates automatically in real time.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
              <Users size={14} aria-hidden="true" />
              All ({customers.length})
            </span>
          </div>

          {loading ? (
            <div className="space-y-3" role="status" aria-label="Loading queue">
              {Array.from({ length: 6 }, (_, index) => (
                <div
                  key={index}
                  className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 dark:border-slate-800"
                >
                  <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
                  <span className="h-11 flex-1 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
                </div>
              ))}
            </div>
          ) : error ? (
            <ErrorBanner
              title={error.title}
              message={error.message}
              showSignOut={error.isSessionError}
              signOutLabel="Sign out & log in again"
              onRetry={() => void loadBoardData(false)}
              retryLabel="Try again"
            />
          ) : customers.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 text-center dark:border-slate-700">
              <Users size={28} className="text-slate-400" />
              <p className="mt-3 text-base font-semibold text-slate-800 dark:text-slate-200">
                No customers waiting right now
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                As soon as customers join the queue, they will appear here automatically.
              </p>
            </div>
          ) : (
            <ol className="space-y-3" aria-label="All active queue customers">
              {customers.map((customer, index) => {
                const isFirst = index === 0;
                const positionStatus = getQueuePositionStatus(
                  index,
                  customer.status,
                );
                const statusBadgeStyles = {
                  turn: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
                  prepare:
                    "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
                  ready:
                    "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
                  called:
                    "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
                  waiting:
                    "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
                } as const;
                const statusClass = statusBadgeStyles[positionStatus.tone];
                const statusText = positionStatus.label;

                return (
                  <li
                    key={customer.id}
                    className={`flex min-w-0 items-center gap-3 rounded-xl border p-3 transition-colors sm:gap-4 sm:p-3.5 ${
                      isFirst
                        ? "border-blue-300 bg-blue-50/70 dark:border-blue-500/40 dark:bg-blue-500/10"
                        : "border-slate-100 bg-slate-50/60 hover:border-blue-200 hover:bg-blue-50/40 dark:border-slate-800 dark:bg-slate-900/30 dark:hover:border-blue-500/30"
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${
                        rankStyles[index] ??
                        "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                      }`}
                      aria-label={`Queue position ${index + 1}`}
                    >
                      {index + 1}
                    </span>

                    <QueueCustomerAvatar
                      photoUrl={customer.photoUrl}
                      customerName={customer.customerName}
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="max-w-full truncate text-sm font-extrabold tracking-tight text-slate-950 dark:text-white sm:text-base">
                          {customer.customerName}
                        </p>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusClass}`}
                        >
                          {statusText}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        {customer.serviceName}
                      </p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock3 size={12} aria-hidden="true" />
                          Joined {formatJoinedAt(customer.joinedAt)}
                        </span>
                        {customer.phoneNumber && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">
                            <Phone size={12} aria-hidden="true" />
                            {customer.phoneNumber}
                          </span>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Unlock modal */}
      {unlockModalOpen && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!unlockBusy) setUnlockModalOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-share-queue-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                <Unlock size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="unlock-share-queue-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  Unlock queue display
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Enter your password to unlock and return to business settings.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUnlockModalOpen(false)}
                aria-label="Close unlock dialog"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#172A46]"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={handleUnlockSubmit} className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Password
                </span>
                <input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={unlockPassword}
                  onChange={(event) => {
                    setUnlockPassword(event.target.value);
                    setUnlockError("");
                  }}
                  placeholder="Enter unlock password"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-[#0B1220]"
                />
              </label>

              {unlockError && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                  {unlockError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(false)}
                  className="min-h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={unlockBusy || !unlockPassword}
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {unlockBusy ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : (
                    <Unlock size={14} />
                  )}
                  Unlock
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
