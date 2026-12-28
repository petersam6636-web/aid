"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  Clock3,
  Download,
  LoaderCircle,
  Plus,
  ShieldCheck,
  Phone,
  QrCode,
  Send,
  Ticket,
  UserRound,
  Users,
  X,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import { postQueueServiceApproval } from "@/lib/queue/approval";
import { generateSixDigitCode } from "@/lib/queue/code";
import { hashQueuePin } from "@/lib/queue/pin";
import { validateRequiredQueuePhone } from "@/lib/profile/validation";
import { cleanupServedQueue } from "@/lib/queue/served-cleanup";
import { downloadCenteredA4QrSheet } from "@/lib/queue/download-a4-qr";
import { getQueuePositionStatus } from "@/lib/queue/format-customers";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { ErrorBanner } from "@/components/ui/ErrorState";
import { createClient } from "@/lib/supabase/client";
import type { QueueServiceRequestStatus } from "@/types";
import type { QueueCustomerPreview, QueueServiceOption } from "./types";

type Props = {
  customers: QueueCustomerPreview[];
  services: QueueServiceOption[];
  projectId: string | null;
  loading: boolean;
  error: string | null;
};

type ActionFeedback = {
  type: "success" | "error";
  message: string;
};

type VerificationFeedback = "approved" | "declined";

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

function getSafeAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function QueueCustomerRow({
  customer,
  index,
}: {
  customer: QueueCustomerPreview;
  index: number;
}) {
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);
  const safePhotoUrl = getSafeAvatarUrl(customer.photoUrl);
  const showPhoto = Boolean(safePhotoUrl && failedPhotoUrl !== safePhotoUrl);
  const phoneHref = customer.phoneNumber?.replace(/[^\d+]/g, "");
  const positionStatus = getQueuePositionStatus(index, customer.status);
  const statusBadgeStyles = {
    turn: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
    prepare: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
    ready:
      "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300",
    called: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300",
    waiting:
      "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  } as const;
  const statusClass = statusBadgeStyles[positionStatus.tone];

  return (
    <li className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 transition-colors hover:border-blue-200 hover:bg-blue-50/50 sm:gap-3 dark:border-slate-800 dark:bg-slate-900/30 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/5">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold ${
          rankStyles[index] ??
          "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
        }`}
        aria-label={`Queue position ${index + 1}`}
      >
        {index + 1}
      </span>

      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
        {showPhoto && safePhotoUrl ? (
          <Image
            src={safePhotoUrl}
            alt={customer.customerName}
            width={40}
            height={40}
            unoptimized
            onError={() => setFailedPhotoUrl(safePhotoUrl)}
            className="h-full w-full object-cover"
          />
        ) : (
          getInitials(customer.customerName) || <UserRound size={18} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="max-w-full truncate text-xs font-extrabold text-slate-950 dark:text-white sm:text-sm">
            {customer.customerName}
          </p>
          <span
            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${statusClass}`}
          >
            {positionStatus.label}
          </span>
        </div>

        <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
          {customer.serviceName}
        </p>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Clock3 size={11} />
            Joined {formatJoinedAt(customer.joinedAt)}
          </span>
          {phoneHref && (
            <a
              href={`tel:${phoneHref}`}
              className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 font-bold text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
              aria-label={`Call ${customer.customerName}`}
            >
              <Phone size={11} />
              {customer.phoneNumber}
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

export default function CurrentQueueCard({
  customers,
  services,
  projectId: dashboardProjectId,
  loading,
  error,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogVisible, setDialogVisible] = useState(false);
  const [serveMethodOpen, setServeMethodOpen] = useState(false);
  const [manualPickerOpen, setManualPickerOpen] = useState(false);
  const [qrVerificationUrl, setQrVerificationUrl] = useState<string | null>(null);
  const [qrDownloadFeedback, setQrDownloadFeedback] = useState("");
  const [qrDownloadError, setQrDownloadError] = useState("");
  const qrServeContainerRef = useRef<HTMLDivElement>(null);
  const [approvalDialogOpen, setApprovalDialogOpen] = useState(false);
  const [requestStatuses, setRequestStatuses] = useState<
    Record<string, QueueServiceRequestStatus>
  >({});
  const [requestingQueueId, setRequestingQueueId] = useState<string | null>(null);
  const [manualCustomer, setManualCustomer] =
    useState<QueueCustomerPreview | null>(null);
  const [manualName, setManualName] = useState("");
  const [manualPin, setManualPin] = useState("");
  const [manualQueueCode, setManualQueueCode] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualBusy, setManualBusy] = useState(false);
  const [manualConfirmationOpen, setManualConfirmationOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [addCustomerName, setAddCustomerName] = useState("");
  const [addCustomerPhone, setAddCustomerPhone] = useState("");
  const [addCustomerPin, setAddCustomerPin] = useState("");
  const [addCustomerServiceId, setAddCustomerServiceId] = useState("");
  const [addCustomerBusy, setAddCustomerBusy] = useState(false);
  const [addCustomerError, setAddCustomerError] = useState<string | null>(null);
  const [addedCustomer, setAddedCustomer] = useState<{
    name: string;
    serviceName: string;
    queueCode: string;
  } | null>(null);
  const [actionFeedback, setActionFeedback] = useState<ActionFeedback | null>(null);
  const [verificationFeedback, setVerificationFeedback] =
    useState<VerificationFeedback | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const serveMethodCloseButtonRef = useRef<HTMLButtonElement>(null);
  const manualPickerCloseButtonRef = useRef<HTMLButtonElement>(null);
  const qrCloseButtonRef = useRef<HTMLButtonElement>(null);
  const approvalCloseButtonRef = useRef<HTMLButtonElement>(null);
  const manualCloseButtonRef = useRef<HTMLButtonElement>(null);
  const manualConfirmButtonRef = useRef<HTMLButtonElement>(null);
  const actionFeedbackTimer = useRef<number | null>(null);
  const verificationFeedbackTimer = useRef<number | null>(null);
  const requestStatusesRef = useRef(requestStatuses);
  const activeCustomers = customers.filter((customer) => !customer.served);
  const visibleCustomers = activeCustomers.slice(0, 6);
  const approvalCustomers = activeCustomers
    .filter((customer) => customer.projectId && customer.userMode === "phone")
    .slice(0, 6);
  const manualCustomers = activeCustomers
    .filter(
      (customer) =>
        customer.projectId && customer.userMode === "phoneless",
    )
    .slice(0, 6);
  const canRequestApproval = approvalCustomers.some(
    (customer) =>
      requestStatuses[customer.id] !== "pending" &&
      requestStatuses[customer.id] !== "approved",
  );
  const activeQueueIdsKey = activeCustomers
    .map((customer) => customer.id)
    .join(",");
  const activeQueueIds = useMemo(
    () => (activeQueueIdsKey ? activeQueueIdsKey.split(",") : []),
    [activeQueueIdsKey],
  );
  const activeQueueIdsRef = useRef(activeQueueIds);
  const queueProjectId =
    dashboardProjectId ??
    activeCustomers.find((customer) => customer.projectId)?.projectId;

  const showActionFeedback = useCallback((feedback: ActionFeedback | null) => {
    if (actionFeedbackTimer.current !== null) {
      window.clearTimeout(actionFeedbackTimer.current);
      actionFeedbackTimer.current = null;
    }
    setActionFeedback(feedback);
    if (feedback?.type === "success") {
      actionFeedbackTimer.current = window.setTimeout(() => {
        setActionFeedback(null);
        actionFeedbackTimer.current = null;
      }, 1_600);
    }
  }, []);

  const showVerificationFeedback = useCallback(
    (status: VerificationFeedback) => {
      if (verificationFeedbackTimer.current !== null) {
        window.clearTimeout(verificationFeedbackTimer.current);
      }
      setVerificationFeedback(status);
      verificationFeedbackTimer.current = window.setTimeout(() => {
        setVerificationFeedback(null);
        verificationFeedbackTimer.current = null;
      }, 1_600);
    },
    [],
  );

  useEffect(() => {
    activeQueueIdsRef.current = activeQueueIds;
  }, [activeQueueIds]);

  useEffect(
    () => () => {
      if (actionFeedbackTimer.current !== null) {
        window.clearTimeout(actionFeedbackTimer.current);
      }
      if (verificationFeedbackTimer.current !== null) {
        window.clearTimeout(verificationFeedbackTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (
      !dialogOpen &&
      !serveMethodOpen &&
      !manualPickerOpen &&
      !qrVerificationUrl &&
      !approvalDialogOpen &&
      !manualCustomer
    ) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      if (dialogOpen) {
        setDialogVisible(true);
        closeButtonRef.current?.focus();
      } else if (serveMethodOpen) {
        serveMethodCloseButtonRef.current?.focus();
      } else if (manualPickerOpen) {
        manualPickerCloseButtonRef.current?.focus();
      } else if (qrVerificationUrl) {
        qrCloseButtonRef.current?.focus();
      } else if (manualConfirmationOpen) {
        manualConfirmButtonRef.current?.focus();
      } else if (manualCustomer) {
        manualCloseButtonRef.current?.focus();
      } else {
        approvalCloseButtonRef.current?.focus();
      }
    });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDialogOpen(false);
        setServeMethodOpen(false);
        setManualPickerOpen(false);
        setQrVerificationUrl(null);
        setApprovalDialogOpen(false);
        if (!manualBusy) {
          setManualCustomer(null);
          setManualConfirmationOpen(false);
        }
      }
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [
    approvalDialogOpen,
    dialogOpen,
    manualBusy,
    manualCustomer,
    manualConfirmationOpen,
    manualPickerOpen,
    qrVerificationUrl,
    serveMethodOpen,
  ]);

  const openDialog = () => {
    setDialogVisible(false);
    setDialogOpen(true);
  };

  const refreshRequestStatuses = useCallback(async () => {
    const queueIds = activeQueueIdsRef.current;
    if (queueIds.length === 0) return;

    const { data, error: requestError } = await supabase
      .from("queue_service_requests")
      .select("queue_id,status")
      .in("queue_id", queueIds);
    if (requestError) throw requestError;

    const nextStatuses: Record<string, QueueServiceRequestStatus> = {};
    for (const request of data ?? []) {
      if (request.status === "pending" || request.status === "approved" || request.status === "declined") {
        nextStatuses[request.queue_id] = request.status;
      }
    }
    requestStatusesRef.current = nextStatuses;
    setRequestStatuses(nextStatuses);
  }, [supabase]);

  useEffect(() => {
    if (!queueProjectId) return;
    let active = true;
    const refresh = () => {
      void refreshRequestStatuses().catch((requestError: unknown) => {
        if (active) {
          console.error("Could not load queue approval status:", requestError);
        }
      });
    };

    if (activeQueueIdsRef.current.length > 0) refresh();
    const channel = supabase
      .channel(`queue-service-requests-owner:${queueProjectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_service_requests",
          filter: `project_id=eq.${queueProjectId}`,
        },
        (payload) => {
          const row = getApprovalStatusRow(payload.new);
          const wasPending =
            row && requestStatusesRef.current[row.queue_id] === "pending";
          if (
            payload.eventType === "UPDATE" &&
            row &&
            wasPending &&
            (row.status === "approved" || row.status === "declined")
          ) {
            const nextStatuses: Record<string, QueueServiceRequestStatus> = {
              ...requestStatusesRef.current,
              [row.queue_id]: row.status,
            };
            requestStatusesRef.current = nextStatuses;
            setRequestStatuses(nextStatuses);
            setApprovalDialogOpen(false);
            showVerificationFeedback(row.status);
            if (row.status === "approved") {
              void postQueueServiceApproval({
                action: "owner_served_notify",
                queueId: row.queue_id,
              })
                .then(() => {
                  window.dispatchEvent(
                    new Event("buzaid:unread-messages-changed"),
                  );
                })
                .catch((notifyError: unknown) => {
                  console.error(
                    "Could not send served confirmation message:",
                    notifyError,
                  );
                });
            }
          }
          refresh();
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live queue approval updates are unavailable:", status);
        }
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [
    queueProjectId,
    refreshRequestStatuses,
    showVerificationFeedback,
    supabase,
  ]);

  const requestCustomerApproval = async (customer: QueueCustomerPreview) => {
    setRequestingQueueId(customer.id);
    showActionFeedback(null);
    try {
      await postQueueServiceApproval({
        action: "request",
        queueId: customer.id,
      });

      const nextStatuses: Record<string, QueueServiceRequestStatus> = {
        ...requestStatusesRef.current,
        [customer.id]: "pending",
      };
      requestStatusesRef.current = nextStatuses;
      setRequestStatuses(nextStatuses);
      showActionFeedback({
        type: "success",
        message: `Approval request sent to ${customer.customerName}.`,
      });
    } catch (requestError) {
      console.error("Could not request queue service approval:", requestError);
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

  const handleAddCustomer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addCustomerBusy || !dashboardProjectId) return;
    setAddCustomerBusy(true);
    setAddCustomerError(null);
    try {
      const selectedService = services.find(
        (service) => service.id === addCustomerServiceId,
      );
      if (!selectedService) {
        throw new Error("Choose a service for this customer.");
      }

      const phoneCheck = validateRequiredQueuePhone(addCustomerPhone);
      if (!phoneCheck.ok) {
        throw new Error(phoneCheck.error);
      }

      const pinHash = await hashQueuePin(addCustomerPin);
      let queueCode: string | null = null;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidateCode = generateSixDigitCode();
        const { error: reserveError } = await supabase
          .from("queue_code")
          .insert({
            project_id: dashboardProjectId,
            queue_code: candidateCode,
          });
        if (reserveError?.code === "23505") continue;
        if (reserveError) throw reserveError;

        const { error: insertError } = await supabase
          .from("service_queues")
          .insert({
            user_id: null,
            name: addCustomerName.trim(),
            phone_number: phoneCheck.value,
            project_id: dashboardProjectId,
            service_id: selectedService.id,
            queue_code: candidateCode,
            pin_hash: pinHash,
            userMode: "phoneless",
            served: false,
            cancelled: false,
          });
        if (!insertError) {
          queueCode = candidateCode;
          break;
        }

        const { error: releaseError } = await supabase
          .from("queue_code")
          .delete()
          .eq("project_id", dashboardProjectId)
          .eq("queue_code", candidateCode);
        if (releaseError) {
          console.error("Could not release an unused queue code:", releaseError);
          throw new Error("The unused queue code could not be released.");
        }
        if (insertError.code === "23505") continue;
        throw insertError;
      }

      if (!queueCode) {
        throw new Error(
          "A unique queue code could not be generated. Please retry.",
        );
      }

      setAddedCustomer({
        name: addCustomerName.trim(),
        serviceName: selectedService.name,
        queueCode,
      });
      window.dispatchEvent(
        new CustomEvent("buzaid:queue-code-reservations-updated", {
          detail: { projectId: dashboardProjectId, queueCode },
        }),
      );
      setAddCustomerOpen(false);
      setAddCustomerName("");
      setAddCustomerPhone("");
      setAddCustomerPin("");
      setAddCustomerServiceId("");
    } catch (addError) {
      console.error("Could not add a walk-in customer:", addError);
      setAddCustomerError(
        addError instanceof Error
          ? addError.message
          : "The customer could not be added to the queue.",
      );
    } finally {
      setAddCustomerBusy(false);
    }
  };

  const handleManualServe = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!manualCustomer || manualBusy) return;
    setManualError(null);
    setManualConfirmationOpen(true);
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
        projectId: customer.projectId ?? dashboardProjectId ?? undefined,
        customerName: manualName,
        pin: manualPin,
        queueCode: manualQueueCode,
      });

      setManualCustomer(null);
      setManualConfirmationOpen(false);
      showVerificationFeedback("approved");
      const servedProjectId = customer.projectId ?? result.projectId;
      const servedUserId = customer.userId ?? result.userId ?? null;
      if (servedProjectId) {
        void cleanupServedQueue({
          queue_id: customer.id,
          project_id: servedProjectId,
          queue_code: manualQueueCode,
          user_id: servedUserId,
        }).catch((cleanupError: unknown) => {
          console.error("Could not clean up the served queue:", cleanupError);
        });
      } else {
        console.error("Could not clean up the served queue: customer details are incomplete.");
      }
      setManualPin("");
      setManualQueueCode("");
    } catch (serveError) {
      console.error("Could not verify phoneless queue customer:", serveError);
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

  return (
    <>
      <div className="mb-2 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => {
            setAddCustomerError(null);
            setAddCustomerServiceId(services[0]?.id ?? "");
            setAddCustomerOpen(true);
          }}
          disabled={
            !dashboardProjectId || services.length === 0 || loading
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-500/30 dark:bg-[#101827] dark:text-blue-300 dark:hover:bg-blue-500/10"
        >
          <Plus size={14} />
          Add customer
        </button>
        <button
          type="button"
          onClick={() => {
            showActionFeedback(null);
            setServeMethodOpen(true);
          }}
          disabled={activeCustomers.length === 0 || loading}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <ShieldCheck size={14} />
          Request to serve
        </button>
      </div>
      <DashboardCard
        title="Current queue"
        description="Earliest joiners first, so you can serve customers in order"
        icon={<Ticket size={19} />}
        action={
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <Users size={13} />
              Top 6
            </span>
            <button
              type="button"
              onClick={openDialog}
              disabled={activeCustomers.length === 0 || loading}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <ArrowUpRight size={13} />
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="space-y-3" role="status" aria-label="Loading queue">
            {Array.from({ length: 6 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5 dark:border-slate-800"
              >
                <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
                <span className="h-10 flex-1 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : error ? (
          <ErrorBanner
            error={error}
            message={getFriendlyErrorMessage(
              error,
              "We couldn't load the queue right now. Please try again in a moment.",
            )}
          />
        ) : visibleCustomers.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 text-center dark:border-slate-700">
            <Users size={22} className="text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              No customers waiting
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              New queue entries will appear here in join order.
            </p>
          </div>
        ) : (
          <ol
            className="space-y-3"
            aria-label="First six customers in the current queue"
          >
            {visibleCustomers.map((customer, index) => (
              <QueueCustomerRow
                key={customer.id}
                customer={customer}
                index={index}
              />
            ))}
          </ol>
        )}
      </DashboardCard>

      {addCustomerOpen && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-walk-in-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <UserRound size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="add-walk-in-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Add walk-in customer
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Create a phoneless queue entry for manual verification.
                </p>
              </div>
              <button
                type="button"
                disabled={addCustomerBusy}
                onClick={() => setAddCustomerOpen(false)}
                aria-label="Close add customer form"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>
            <form onSubmit={handleAddCustomer} className="space-y-4 p-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Customer name
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  maxLength={100}
                  required
                  value={addCustomerName}
                  onChange={(event) => setAddCustomerName(event.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Service
                </span>
                <select
                  required
                  value={addCustomerServiceId}
                  onChange={(event) =>
                    setAddCustomerServiceId(event.target.value)
                  }
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                >
                  <option value="" disabled>
                    Choose a service
                  </option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {service.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Phone number
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  maxLength={30}
                  required
                  value={addCustomerPhone}
                  onChange={(event) => setAddCustomerPhone(event.target.value)}
                  placeholder="e.g. +233 24 123 4567"
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  6-digit PIN
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={addCustomerPin}
                  onChange={(event) =>
                    setAddCustomerPin(
                      event.target.value.replace(/\D/g, "").slice(0, 6),
                    )
                  }
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
              {addCustomerError && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  {addCustomerError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={addCustomerBusy}
                  onClick={() => setAddCustomerOpen(false)}
                  className="min-h-10 rounded-xl px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    addCustomerBusy ||
                    !addCustomerName.trim() ||
                    !addCustomerPhone.trim() ||
                    addCustomerPin.length !== 6 ||
                    !addCustomerServiceId
                  }
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {addCustomerBusy ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Plus size={15} />
                  )}
                  Add to queue
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {addedCustomer && (
        <div className="fixed inset-0 z-[106] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="status"
            aria-live="polite"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300">
              <Check size={27} />
            </span>
            <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
              Customer added
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {addedCustomer.name} · {addedCustomer.serviceName}
            </p>
            <div className="mt-4 rounded-xl bg-blue-50 px-4 py-3 dark:bg-blue-500/10">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                Queue code
              </p>
              <p className="mt-1 font-mono text-3xl font-black tracking-[0.2em] text-slate-950 dark:text-white">
                {addedCustomer.queueCode}
              </p>
            </div>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Keep this code and PIN for manual verification when the customer
              is served.
            </p>
            <button
              type="button"
              onClick={() => setAddedCustomer(null)}
              className="mt-5 min-h-10 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700"
            >
              Done
            </button>
          </section>
        </div>
      )}

      {serveMethodOpen && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="serve-method-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="serve-method-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Choose how to serve
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select a secure verification method for this queue.
                </p>
              </div>
              <button
                ref={serveMethodCloseButtonRef}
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
                disabled={!queueProjectId}
                onClick={() => {
                  setServeMethodOpen(false);
                  if (!queueProjectId) return;
                  setQrDownloadFeedback("");
                  setQrDownloadError("");
                  const path = `/qrcode/${encodeURIComponent(queueProjectId)}`;
                  setQrVerificationUrl(
                    new URL(path, window.location.origin).toString(),
                  );
                }}
                className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-3 py-2 text-left transition hover:border-blue-300 hover:bg-blue-50/60 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/5"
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

      {manualPickerOpen && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-customer-picker-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <h2
                  id="manual-customer-picker-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Choose a customer
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select one of the first six customers for manual verification.
                </p>
              </div>
              <button
                ref={manualPickerCloseButtonRef}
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

      {qrVerificationUrl && (
        <div className="fixed inset-0 z-[105] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-qr-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-center shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <button
              ref={qrCloseButtonRef}
              type="button"
              onClick={() => setQrVerificationUrl(null)}
              aria-label="Close QR verification"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X size={17} />
            </button>
            <h2
              id="queue-qr-title"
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
                title="QR verification code"
              />
            </div>
            <p className="mt-3 break-all rounded-lg bg-slate-50 px-3 py-2 text-[10px] text-slate-600 dark:bg-[#0B1220] dark:text-slate-300">
              {qrVerificationUrl}
            </p>
            <button
              type="button"
              onClick={() => {
                setQrDownloadFeedback("");
                setQrDownloadError("");
                try {
                  downloadCenteredA4QrSheet({
                    container: qrServeContainerRef.current,
                    fileName: "buzaid-serve-qr-a4",
                    heading: "Scan to serve",
                  });
                  setQrDownloadFeedback("A4 QR sheet downloaded.");
                } catch (downloadError) {
                  setQrDownloadError(
                    getFriendlyErrorMessage(
                      downloadError,
                      "Could not download the A4 QR sheet.",
                      "CurrentQueueQRDownload",
                    ),
                  );
                }
              }}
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

      {dialogOpen && (
        <div
          className={`fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-md transition-opacity duration-200 sm:p-4 ${
            dialogVisible ? "opacity-100" : "opacity-0"
          }`}
          onClick={() => setDialogOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-customers-title"
            tabIndex={-1}
            className={`flex max-h-[calc(100dvh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all duration-200 sm:max-h-[80vh] sm:rounded-3xl dark:border-slate-700 dark:bg-[#101827] ${
              dialogVisible
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-3 scale-[0.98] opacity-0"
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800">
              <div className="min-w-0">
                <h2
                  id="queue-customers-title"
                  className="truncate text-base font-bold text-slate-900 dark:text-white"
                >
                  All queue customers
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {activeCustomers.length} active{" "}
                  {activeCustomers.length === 1 ? "customer" : "customers"} ·
                  oldest joiners first
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setDialogOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label="Close queue customers"
              >
                <X size={18} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
              <ol
                className="grid grid-cols-1 gap-3"
                aria-label="All active queue customers"
              >
                {activeCustomers.map((customer, index) => (
                  <QueueCustomerRow
                    key={customer.id}
                    customer={customer}
                    index={index}
                  />
                ))}
              </ol>
            </div>
          </section>
        </div>
      )}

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
            aria-labelledby="queue-approval-picker-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Send size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="queue-approval-picker-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Request service approval
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Choose the customer to request approval from.
                </p>
              </div>
              <button
                ref={approvalCloseButtonRef}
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

      {manualCustomer && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !manualBusy) {
              setManualCustomer(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-queue-verify-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="manual-queue-verify-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Verify customer
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Enter the details provided by {manualCustomer.customerName}.
                </p>
              </div>
              <button
                ref={manualCloseButtonRef}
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

            <form onSubmit={handleManualServe} className="space-y-4 p-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Customer name
                </span>
                <input
                  type="text"
                  autoComplete="off"
                  value={manualName}
                  onChange={(event) => setManualName(event.target.value)}
                  required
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
                    value={manualPin}
                    onChange={(event) =>
                      setManualPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    required
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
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
                    value={manualQueueCode}
                    onChange={(event) =>
                      setManualQueueCode(event.target.value.replace(/\D/g, "").slice(0, 6))
                    }
                    required
                    className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                  />
                </label>
              </div>

              {manualError && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  {manualError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={manualBusy}
                  onClick={() => {
                    setManualCustomer(null);
                    setManualConfirmationOpen(false);
                  }}
                  className="min-h-10 rounded-xl px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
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
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {manualBusy ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  Continue to confirm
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
            aria-labelledby="manual-serve-confirm-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <h2
              id="manual-serve-confirm-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Serve this customer?
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Confirm that {manualName.trim()} has been verified and served.
            </p>
            {manualError && (
              <p
                role="alert"
                className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
              >
                {manualError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                ref={manualConfirmButtonRef}
                type="button"
                disabled={manualBusy}
                onClick={() => setManualConfirmationOpen(false)}
                className="min-h-10 rounded-xl px-4 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                No, go back
              </button>
              <button
                type="button"
                disabled={manualBusy}
                onClick={() => void confirmManualServe()}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {manualBusy ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <ShieldCheck size={15} />
                )}
                Yes, serve customer
              </button>
            </div>
          </section>
        </div>
      )}

      {verificationFeedback && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="status"
            aria-live="polite"
            className="flex min-h-56 w-full max-w-md flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-10 text-center shadow-2xl dark:border-slate-700 dark:bg-[#101827]"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              {verificationFeedback === "approved" ? (
                <Check size={28} />
              ) : (
                <X size={25} />
              )}
            </span>
            <p className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              {verificationFeedback === "approved"
                ? "Verification successful"
                : "Request cancelled"}
            </p>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {verificationFeedback === "approved"
                ? "The customer approved service and was moved to queue history."
                : "The customer cancelled the service request."}
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Returning to your queue…
            </p>
          </section>
        </div>
      )}

      {actionFeedback && (
        <div
          role={actionFeedback.type === "error" ? "alert" : "status"}
          aria-live={actionFeedback.type === "error" ? "assertive" : "polite"}
          className={`fixed bottom-5 left-1/2 z-[120] flex w-[min(92vw,28rem)] -translate-x-1/2 items-start gap-2 rounded-xl border bg-white px-4 py-3 text-sm shadow-xl dark:bg-[#101827] ${
            actionFeedback.type === "error"
              ? "border-red-200 text-red-700 dark:border-red-500/30 dark:text-red-200"
              : "border-blue-200 text-slate-800 dark:border-blue-500/30 dark:text-slate-100"
          }`}
        >
          {actionFeedback.type === "success" ? (
            <Check size={17} className="mt-0.5 shrink-0 text-blue-600" />
          ) : (
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
          )}
          <p className="min-w-0 flex-1 leading-5">{actionFeedback.message}</p>
          <button
            type="button"
            aria-label="Dismiss queue action message"
            onClick={() => showActionFeedback(null)}
            className="shrink-0 rounded-full p-1 opacity-70 hover:bg-slate-100 hover:opacity-100 dark:hover:bg-slate-800"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </>
  );
}
