"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock3,
  Download,
  LoaderCircle,
  Lock,
  Phone,
  QrCode,
  Send,
  ShieldCheck,
  Ticket,
  Unlock,
  UserRound,
  Users,
  X,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { postQueueServiceApproval } from "@/lib/queue/approval";
import { cleanupServedQueue } from "@/lib/queue/served-cleanup";
import { downloadCenteredA4QrSheet } from "@/lib/queue/download-a4-qr";
import {
  clearShareQueueLock,
  readShareQueueLock,
  verifyShareQueuePassword,
} from "@/lib/queue/share-queue-lock";
import type { QueueCustomerPreview } from "@/components/customer-dashboard/types";
import type { QueueServiceRequestStatus } from "@/types";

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

function getApprovalStatusRow(
  value: unknown,
): { queue_id: string; status: QueueServiceRequestStatus } | null {
  if (typeof value !== "object" || value === null) return null;
  if (!("queue_id" in value) || !("status" in value)) return null;
  const { queue_id, status } = value;
  if (typeof queue_id !== "string") return null;
  if (status !== "pending" && status !== "approved" && status !== "declined") {
    return null;
  }
  return { queue_id, status };
}

export default function ShareQueueBoard({ projectId }: { projectId: string }) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [businessName, setBusinessName] = useState<string>("Queue display");
  const [businessLogo, setBusinessLogo] = useState<string | null>(null);
  const [customers, setCustomers] = useState<QueueCustomerPreview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);

  // Lock state loaded from localStorage
  const [isLocked, setIsLocked] = useState(false);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockPassword, setUnlockPassword] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [unlockBusy, setUnlockBusy] = useState(false);

  // Serve flows matching CurrentQueueCard
  const [serveMethodOpen, setServeMethodOpen] = useState(false);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [manualPickerOpen, setManualPickerOpen] = useState(false);
  const [qrVerificationUrl, setQrVerificationUrl] = useState<string | null>(null);
  const [qrDownloadFeedback, setQrDownloadFeedback] = useState("");
  const [qrDownloadError, setQrDownloadError] = useState("");
  const qrServeContainerRef = useRef<HTMLDivElement>(null);

  const [requestStatuses, setRequestStatuses] = useState<
    Record<string, QueueServiceRequestStatus>
  >({});
  const [requestingQueueId, setRequestingQueueId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [verificationFeedback, setVerificationFeedback] = useState<
    "approved" | "declined" | null
  >(null);

  const [manualCustomer, setManualCustomer] =
    useState<QueueCustomerPreview | null>(null);
  const [manualName, setManualName] = useState("");
  const [manualPin, setManualPin] = useState("");
  const [manualQueueCode, setManualQueueCode] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualConfirmationOpen, setManualConfirmationOpen] = useState(false);

  const feedbackTimerRef = useRef<number | null>(null);
  const verificationTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const lock = readShareQueueLock(projectId);
      setIsLocked(Boolean(lock?.locked));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [projectId]);

  useEffect(
    () => () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (verificationTimerRef.current !== null) {
        window.clearTimeout(verificationTimerRef.current);
      }
    },
    [],
  );

  const showActionFeedback = useCallback(
    (feedback: { type: "success" | "error"; message: string } | null) => {
      setActionFeedback(feedback);
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (feedback?.type === "success") {
        feedbackTimerRef.current = window.setTimeout(() => {
          setActionFeedback(null);
          feedbackTimerRef.current = null;
        }, 4_000);
      }
    },
    [],
  );

  const showVerificationFeedback = useCallback((status: "approved" | "declined") => {
    setVerificationFeedback(status);
    if (verificationTimerRef.current !== null) {
      window.clearTimeout(verificationTimerRef.current);
    }
    verificationTimerRef.current = window.setTimeout(() => {
      setVerificationFeedback(null);
      verificationTimerRef.current = null;
    }, 1_600);
  }, []);

  const loadBoardData = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      try {
        const [projectRes, servicesRes, queuesRes] = await Promise.all([
          supabase
            .from("project")
            .select("id,business_name,business_logo")
            .eq("id", projectId)
            .maybeSingle(),
          supabase
            .from("services")
            .select("id,service_name")
            .eq("project_id", projectId),
          supabase
            .from("service_queues")
            .select(
              "id,user_id,name,project_id,service_id,userMode,served,cancelled,called_at,created_at",
            )
            .eq("project_id", projectId)
            .eq("served", false)
            .eq("cancelled", false)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true }),
        ]);

        if (projectRes.error) throw projectRes.error;
        if (servicesRes.error) throw servicesRes.error;
        if (queuesRes.error) throw queuesRes.error;

        if (projectRes.data) {
          setBusinessName(projectRes.data.business_name);
          setBusinessLogo(projectRes.data.business_logo ?? null);
        }

        const serviceById = new Map(
          (servicesRes.data ?? []).map((s) => [s.id, s.service_name]),
        );

        const queueRows = queuesRes.data ?? [];
        const phoneUserIds = [
          ...new Set(
            queueRows
              .filter((q) => q.userMode === "phone" && q.user_id)
              .map((q) => q.user_id as string),
          ),
        ];

        const rolesRes = phoneUserIds.length
          ? await supabase
              .from("roles")
              .select("user_id,user_name,photo,phone_number")
              .in("user_id", phoneUserIds)
          : { data: [], error: null };

        const customerById = new Map(
          (rolesRes.data ?? []).map((role) => [role.user_id, role]),
        );

        const mapped: QueueCustomerPreview[] = queueRows.map((person) => {
          const customer = person.user_id
            ? customerById.get(person.user_id)
            : undefined;
          return {
            id: person.id,
            userId: person.user_id,
            projectId: person.project_id,
            customerName:
              person.userMode === "phoneless"
                ? person.name || "Customer"
                : customer?.user_name || person.name || "Customer",
            photoUrl:
              person.userMode === "phoneless" ? null : customer?.photo ?? null,
            phoneNumber:
              person.userMode === "phoneless"
                ? null
                : customer?.phone_number ?? null,
            userMode: person.userMode,
            serviceName: serviceById.get(person.service_id) ?? "Service",
            joinedAt: person.created_at,
            served: person.served,
            status: person.called_at ? "called" : "waiting",
          };
        });

        setCustomers(mapped);
        setError(null);
      } catch (loadError) {
        console.error("Could not load shared queue board:", loadError);
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the queue display right now.",
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [projectId, supabase],
  );

  const loadRequestStatuses = useCallback(async () => {
    try {
      const { data, error: reqError } = await supabase
        .from("queue_service_requests")
        .select("queue_id,status,created_at")
        .eq("project_id", projectId)
        .order("created_at", { ascending: false });
      if (reqError || !data) return;
      const latest: Record<string, QueueServiceRequestStatus> = {};
      for (const row of data) {
        if (latest[row.queue_id]) continue;
        latest[row.queue_id] = row.status;
      }
      setRequestStatuses(latest);
    } catch {
      // Ignore if caller cannot read service requests
    }
  }, [projectId, supabase]);

  useEffect(() => {
    let active = true;
    const initialTimer = window.setTimeout(() => {
      if (!active) return;
      void loadBoardData(false);
      void loadRequestStatuses();
    }, 0);

    const channel = supabase
      .channel(`share-queue-board:${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${projectId}`,
        },
        () => {
          void loadBoardData(true);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_service_requests",
          filter: `project_id=eq.${projectId}`,
        },
        (payload) => {
          const row = getApprovalStatusRow(payload.new);
          if (!row) return;
          setRequestStatuses((previous) => {
            if (previous[row.queue_id] === row.status) return previous;
            if (row.status === "approved" || row.status === "declined") {
              showVerificationFeedback(row.status);
            }
            return { ...previous, [row.queue_id]: row.status };
          });
        },
      )
      .subscribe((status) => {
        setLive(status === "SUBSCRIBED");
      });

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadBoardData, loadRequestStatuses, projectId, showVerificationFeedback, supabase]);

  const approvalCustomers = useMemo(
    () =>
      customers
        .slice(0, 6)
        .filter(
          (customer) =>
            customer.userMode === "phone" && Boolean(customer.userId),
        ),
    [customers],
  );
  const manualCustomers = useMemo(
    () =>
      customers
        .slice(0, 6)
        .filter((customer) => customer.userMode === "phoneless"),
    [customers],
  );
  const canRequestApproval = approvalCustomers.length > 0;

  const requestCustomerApproval = async (customer: QueueCustomerPreview) => {
    if (requestingQueueId) return;
    setRequestingQueueId(customer.id);
    showActionFeedback(null);
    try {
      await postQueueServiceApproval({
        action: "request",
        queueId: customer.id,
      });
      setRequestStatuses((previous) => ({
        ...previous,
        [customer.id]: "pending",
      }));
      setApprovalDialogOpen(false);
      showActionFeedback({
        type: "success",
        message: `Service approval request sent to ${customer.customerName}.`,
      });
    } catch (requestError) {
      showActionFeedback({
        type: "error",
        message:
          requestError instanceof Error
            ? requestError.message
            : "Could not send the approval request.",
      });
    } finally {
      setRequestingQueueId(null);
    }
  };

  const openManualServe = (customer: QueueCustomerPreview) => {
    setManualCustomer(customer);
    setManualName(customer.customerName);
    setManualPin("");
    setManualQueueCode("");
    setManualError(null);
    setManualConfirmationOpen(false);
  };

  const confirmManualServe = async () => {
    if (!manualCustomer || manualBusy) return;
    const customer = manualCustomer;
    setManualBusy(true);
    setManualError(null);
    try {
      const result = await postQueueServiceApproval({
        action: "manual_serve",
        queueId: customer.id,
        projectId: customer.projectId ?? projectId,
        customerName: manualName,
        pin: manualPin,
        queueCode: manualQueueCode,
      });
      setManualCustomer(null);
      setManualConfirmationOpen(false);
      showVerificationFeedback("approved");
      const servedProjectId = customer.projectId ?? result.projectId ?? projectId;
      const servedUserId = customer.userId ?? result.userId ?? null;
      void cleanupServedQueue({
        queue_id: customer.id,
        project_id: servedProjectId,
        queue_code: manualQueueCode,
        user_id: servedUserId,
      }).catch((cleanupError: unknown) => {
        console.error("Could not clean up the served queue:", cleanupError);
      });
      setManualPin("");
      setManualQueueCode("");
    } catch (serveError) {
      setManualConfirmationOpen(false);
      setManualError(
        serveError instanceof Error
          ? serveError.message
          : "The customer could not be verified.",
      );
    } finally {
      setManualBusy(false);
    }
  };

  const handleDownloadServeQr = () => {
    setQrDownloadFeedback("");
    setQrDownloadError("");
    try {
      downloadCenteredA4QrSheet({
        container: qrServeContainerRef.current,
        fileName: `${businessName}-serve-qr-a4`,
      });
      setQrDownloadFeedback("A4 QR sheet downloaded.");
    } catch (downloadError) {
      setQrDownloadError(
        downloadError instanceof Error
          ? downloadError.message
          : "Could not download the A4 QR sheet.",
      );
    }
  };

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
      <div className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 py-6 sm:px-6 lg:px-8">
        {/* Clean board bar (no sidebar, no app header, no bottom navigation) */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 pb-5 dark:border-[#253247]">
          <div className="flex min-w-0 items-center gap-3.5">
            {businessLogo ? (
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-[#253247]">
                <Image
                  src={businessLogo}
                  alt={businessName}
                  fill
                  unoptimized
                  className="object-cover"
                />
              </div>
            ) : (
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
                <Ticket size={22} aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                {businessName}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Users size={13} aria-hidden="true" />
                  {customers.length} {customers.length === 1 ? "person" : "people"} in queue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      live ? "bg-green-500" : "bg-amber-500"
                    }`}
                    aria-hidden="true"
                  />
                  {live ? "Live updates on" : "Syncing queue"}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                showActionFeedback(null);
                setServeMethodOpen(true);
              }}
              disabled={customers.length === 0 || loading}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShieldCheck size={15} aria-hidden="true" />
              Request to serve
            </button>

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
                  Unlock
                </>
              ) : (
                <>
                  <ArrowLeft size={14} aria-hidden="true" />
                  Back to settings
                </>
              )}
            </button>
          </div>
        </header>

        {actionFeedback && (
          <p
            role={actionFeedback.type === "error" ? "alert" : "status"}
            className={`mt-4 flex items-start gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
              actionFeedback.type === "success"
                ? "border border-green-200 bg-green-50 text-green-800 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
                : "border border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            }`}
          >
            {actionFeedback.type === "success" ? (
              <Check size={15} className="mt-0.5 shrink-0" />
            ) : (
              <AlertCircle size={15} className="mt-0.5 shrink-0" />
            )}
            {actionFeedback.message}
          </p>
        )}

        {/* Full scrollable queue list */}
        <section
          aria-label="Live queue customers"
          className="mt-6 flex-1 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 dark:border-[#253247] dark:bg-[#111C2E]"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Current queue
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Earliest joiners first · Watch your position to know when it&apos;s your turn.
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
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-5 text-sm text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
              Could not load the queue: {error}
            </div>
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
                const isThird = index === 2;
                const statusClass =
                  customer.status === "called"
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                    : isFirst
                      ? "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300"
                      : isThird
                        ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300"
                        : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300";
                const statusText =
                  customer.status === "called"
                    ? "Called"
                    : isFirst
                      ? "Your turn"
                      : isThird
                        ? "Get ready"
                        : "Waiting";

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

                    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                      {customer.photoUrl ? (
                        <Image
                          src={customer.photoUrl}
                          alt=""
                          width={44}
                          height={44}
                          unoptimized
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        getInitials(customer.customerName) || <UserRound size={18} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="max-w-full truncate text-sm font-bold text-slate-900 dark:text-white">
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
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock3 size={12} aria-hidden="true" />
                          Joined {formatJoinedAt(customer.joinedAt)}
                        </span>
                        {customer.phoneNumber && (
                          <span className="inline-flex items-center gap-1">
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

      {/* Choose how to serve modal */}
      {serveMethodOpen && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-serve-method-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="board-serve-method-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Choose how to serve
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select a secure verification method for this queue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setServeMethodOpen(false)}
                aria-label="Close serve method selection"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>
            <div className="space-y-2 p-4">
              <button
                type="button"
                disabled={!canRequestApproval}
                onClick={() => {
                  setServeMethodOpen(false);
                  setApprovalDialogOpen(true);
                }}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
              >
                <Send size={17} className="shrink-0 text-blue-600 dark:text-blue-400" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                    Request approval
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    Ask a customer to approve service using their PIN.
                  </span>
                </span>
              </button>
              <button
                type="button"
                disabled={manualCustomers.length === 0}
                onClick={() => {
                  setServeMethodOpen(false);
                  setManualPickerOpen(true);
                }}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
              >
                <ShieldCheck size={17} className="shrink-0 text-blue-600 dark:text-blue-400" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                    Manual verification
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    Verify a customer&apos;s name, PIN and queue code.
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setServeMethodOpen(false);
                  setQrDownloadFeedback("");
                  setQrDownloadError("");
                  const path = `/qrcode/${encodeURIComponent(projectId)}`;
                  setQrVerificationUrl(
                    new URL(path, window.location.origin).toString(),
                  );
                }}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
              >
                <QrCode size={17} className="shrink-0 text-blue-600 dark:text-blue-400" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                    QR verification
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    Use the business QR; the customer enters their credentials.
                  </span>
                </span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Request approval picker */}
      {approvalDialogOpen && (
        <div
          className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && requestingQueueId === null) {
              setApprovalDialogOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-approval-picker-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Send size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="board-approval-picker-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Request service approval
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Choose the customer to request approval from.
                </p>
              </div>
              <button
                type="button"
                disabled={requestingQueueId !== null}
                onClick={() => setApprovalDialogOpen(false)}
                aria-label="Close approval customer picker"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>
            <ul className="max-h-[min(60vh,28rem)] space-y-2 overflow-y-auto p-4">
              {approvalCustomers.map((customer) => {
                const status = requestStatuses[customer.id];
                const isRequesting = requestingQueueId === customer.id;
                const unavailable =
                  status === "pending" ||
                  status === "approved" ||
                  requestingQueueId !== null;
                return (
                  <li key={customer.id}>
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={() => void requestCustomerApproval(customer)}
                      className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 disabled:cursor-not-allowed disabled:opacity-70 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                        {getInitials(customer.customerName) || <UserRound size={16} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {customer.customerName}
                        </span>
                        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                          {customer.serviceName}
                        </span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-300">
                        {isRequesting ? (
                          <>
                            <LoaderCircle size={13} className="animate-spin" />
                            Sending
                          </>
                        ) : status === "approved" ? (
                          "Approved"
                        ) : status === "pending" ? (
                          "Waiting"
                        ) : status === "declined" ? (
                          "Cancelled · Request again"
                        ) : (
                          "Select"
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}

      {/* Manual picker */}
      {manualPickerOpen && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-manual-picker-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <h2
                  id="board-manual-picker-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Choose a customer
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select one of the first six customers for manual verification.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualPickerOpen(false)}
                aria-label="Close customer selection"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>
            <ul className="max-h-[min(60vh,28rem)] space-y-2 overflow-y-auto p-4">
              {manualCustomers.map((customer, index) => (
                <li key={customer.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setManualPickerOpen(false);
                      openManualServe(customer);
                    }}
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {customer.customerName}
                      </span>
                      <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                        {customer.serviceName}
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                      Select
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* Manual serve form */}
      {manualCustomer && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-manual-verify-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="board-manual-verify-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Verify customer
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Enter the details provided by {manualCustomer.customerName}.
                </p>
              </div>
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => {
                  setManualCustomer(null);
                  setManualConfirmationOpen(false);
                }}
                aria-label="Close verification"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                setManualError(null);
                setManualConfirmationOpen(true);
              }}
              className="space-y-4 p-4"
            >
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Customer name
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  required
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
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
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={manualPin}
                    onChange={(event) =>
                      setManualPin(event.target.value.replace(/\D/g, "").slice(0, 6))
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
                    maxLength={6}
                    pattern="[0-9]{6}"
                    required
                    value={manualQueueCode}
                    onChange={(event) =>
                      setManualQueueCode(
                        event.target.value.replace(/\D/g, "").slice(0, 6),
                      )
                    }
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                  />
                </label>
              </div>
              {manualError && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  {manualError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={manualBusy}
                  onClick={() => setManualCustomer(null)}
                  className="min-h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    manualBusy ||
                    !manualName.trim() ||
                    manualPin.length !== 6 ||
                    manualQueueCode.length !== 6
                  }
                  className="min-h-10 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  Continue
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {manualConfirmationOpen && manualCustomer && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="alertdialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Confirm service
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Mark {manualName.trim()} as served?
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => setManualConfirmationOpen(false)}
                className="min-h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Go back
              </button>
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => void confirmManualServe()}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {manualBusy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Check size={15} />
                )}
                Yes, serve
              </button>
            </div>
          </section>
        </div>
      )}

      {/* QR verification modal with big centered A4 Download */}
      {qrVerificationUrl && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="board-qr-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <button
              type="button"
              onClick={() => setQrVerificationUrl(null)}
              aria-label="Close QR verification"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X size={17} />
            </button>
            <h2
              id="board-qr-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              QR verification
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Scan to verify a queue entry and mark yourself served.
            </p>
            <div
              ref={qrServeContainerRef}
              className="mx-auto mt-4 inline-flex rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
            >
              <QRCodeSVG
                value={qrVerificationUrl}
                size={192}
                bgColor="#FFFFFF"
                fgColor="#0B1220"
                level="M"
                marginSize={3}
                title={`QR verification code for ${businessName}`}
              />
            </div>
            <p className="mt-3 break-all rounded-lg bg-slate-50 px-3 py-2 text-[10px] text-slate-600 dark:bg-[#0B1220] dark:text-slate-300">
              {qrVerificationUrl}
            </p>
            <button
              type="button"
              onClick={handleDownloadServeQr}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Download size={16} aria-hidden="true" />
              Download A4 QR sheet
            </button>
            {qrDownloadFeedback && (
              <p role="status" className="mt-2 text-xs text-green-700 dark:text-green-400">
                {qrDownloadFeedback}
              </p>
            )}
            {qrDownloadError && (
              <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-300">
                {qrDownloadError}
              </p>
            )}
          </section>
        </div>
      )}

      {/* Unlock modal */}
      {unlockModalOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-share-queue-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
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
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white"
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

      {verificationFeedback && (
        <div className="pointer-events-none fixed inset-0 z-[260] flex items-center justify-center p-4">
          <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 text-sm font-bold shadow-2xl dark:border-slate-700 dark:bg-[#101827]">
            <Check
              size={18}
              className={
                verificationFeedback === "approved"
                  ? "text-green-600 dark:text-green-400"
                  : "text-amber-600 dark:text-amber-400"
              }
            />
            <span className="text-slate-900 dark:text-white">
              {verificationFeedback === "approved"
                ? "Service approved"
                : "Service declined"}
            </span>
          </div>
        </div>
      )}
    </main>
  );
}
