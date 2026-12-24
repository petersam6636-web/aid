"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  LoaderCircle,
  ShieldCheck,
  X,
} from "lucide-react";
import { postQueueServiceApproval } from "@/lib/queue/approval";
import { cleanupServedQueue } from "@/lib/queue/served-cleanup";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/lib/useApp";
import type {
  QueueServiceRequestsRow,
  ServiceQueue,
} from "@/types";

type ActiveQueue = Pick<
  ServiceQueue,
  "id" | "name" | "queue_code" | "project_id" | "service_id"
>;

type ApprovalPrompt = {
  request: QueueServiceRequestsRow;
  queue: ActiveQueue;
  businessName: string;
  serviceName: string;
};

export default function QueueServiceApprovalListener() {
  const supabase = useMemo(() => createClient(), []);
  const { userId: appUserId, authReady } = useApp();
  const userId = authReady ? appUserId : "";
  const [prompts, setPrompts] = useState<ApprovalPrompt[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [pin, setPin] = useState("");
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completionMessage, setCompletionMessage] = useState<string | null>(null);
  const completionTimer = useRef<number | null>(null);

  const loadPrompts = useCallback(async () => {
    if (!userId) return;
    try {
      const { data: requestRows, error: requestError } = await supabase
        .from("queue_service_requests")
        .select("id,queue_id,project_id,customer_id,owner_id,status,created_at,responded_at")
        .eq("customer_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: true });
      if (requestError) throw requestError;

      const { data: queueRows, error: queueError } = await supabase
        .from("service_queues")
        .select("id,name,queue_code,project_id,service_id")
        .eq("user_id", userId)
        .eq("served", false)
        .eq("cancelled", false)
        .order("created_at", { ascending: false });
      if (queueError) throw queueError;

      const activeQueues = (queueRows ?? []) as ActiveQueue[];
      const requestedIds = new Set(
        (requestRows ?? []).map((request) => request.queue_id),
      );
      const relevantQueues = activeQueues.filter((queue) =>
        requestedIds.has(queue.id),
      );
      const projectIds = [...new Set(relevantQueues.map((queue) => queue.project_id))];
      const serviceIds = [...new Set(relevantQueues.map((queue) => queue.service_id))];

      const [projectsResult, servicesResult] = await Promise.all([
        projectIds.length
          ? supabase.from("project").select("id,business_name").in("id", projectIds)
          : Promise.resolve({ data: [], error: null }),
        serviceIds.length
          ? supabase.from("services").select("id,service_name").in("id", serviceIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (projectsResult.error) throw projectsResult.error;
      if (servicesResult.error) throw servicesResult.error;

      const projects = new Map(
        (projectsResult.data ?? []).map((project) => [project.id, project.business_name]),
      );
      const services = new Map(
        (servicesResult.data ?? []).map((service) => [service.id, service.service_name]),
      );
      const queueById = new Map(relevantQueues.map((queue) => [queue.id, queue]));

      setPrompts(
        (requestRows ?? []).flatMap((request) => {
          const queue = queueById.get(request.queue_id);
          if (!queue) return [];
          return [{
            request,
            queue,
            businessName: projects.get(queue.project_id) ?? "Business",
            serviceName: services.get(queue.service_id) ?? "Service",
          }];
        }),
      );
      setError(null);
    } catch (loadError) {
      console.error("Could not load queue service approval requests:", loadError);
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load the service approval request.",
      );
    }
  }, [supabase, userId]);

  useEffect(() => {
    if (!authReady || !userId) {
      setPrompts([]);
      return;
    }

    void loadPrompts();
    const channel = supabase
      .channel(`queue-service-approval-customer:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_service_requests",
          filter: `customer_id=eq.${userId}`,
        },
        () => void loadPrompts(),
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live service approval notifications are unavailable:", status);
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [authReady, loadPrompts, supabase, userId]);

  useEffect(() => {
    const prompt = prompts[0];
    if (!prompt) {
      setCustomerName("");
      setPin("");
      setError(null);
      return;
    }
    setCustomerName(prompt.queue.name);
    setPin("");
    setError(null);
  }, [
    prompts[0]?.queue.name,
    prompts[0]?.queue.queue_code,
    prompts[0]?.request.id,
  ]);

  useEffect(
    () => () => {
      if (completionTimer.current !== null) {
        window.clearTimeout(completionTimer.current);
      }
    },
    [],
  );

  const respond = async (approve: boolean) => {
    const prompt = prompts[0];
    if (!prompt || responding) return;
    if (approve && !/^\d{6}$/.test(pin)) {
      setError("Enter your 6-digit PIN to approve service.");
      return;
    }

    setResponding(true);
    setError(null);
    try {
      if (prompt.request.customer_id !== userId) {
        throw new Error("This service request is no longer available.");
      }
      await postQueueServiceApproval({
        action: "respond",
        requestId: prompt.request.id,
        approve,
        ...(approve
          ? {
              customerName,
              pin,
              queueCode: prompt.queue.queue_code,
            }
          : {}),
      });

      if (approve) {
        void cleanupServedQueue({
          queue_id: prompt.queue.id,
          project_id: prompt.queue.project_id,
          queue_code: prompt.queue.queue_code,
          user_id: prompt.request.customer_id,
        }).catch((cleanupError: unknown) => {
          console.error("Could not clean up the served queue:", cleanupError);
        });
      }

      setPrompts((previous) =>
        previous.filter((item) => item.request.id !== prompt.request.id),
      );
      window.dispatchEvent(new Event("buzaid:queue-records-updated"));
      if (approve) {
        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
      }
      setCompletionMessage(
        approve
          ? "Verification successful. Service approved and marked as served."
          : "You cancelled the service request. The business has been notified.",
      );
      completionTimer.current = window.setTimeout(
        () => setCompletionMessage(null),
        1_500,
      );
    } catch (responseError) {
      console.error("Could not respond to queue service request:", responseError);
      setError(
        responseError instanceof Error
          ? responseError.message
          : "Your response could not be sent. Please try again.",
      );
    } finally {
      setResponding(false);
    }
  };

  const prompt = prompts[0];
  if (!prompt && !completionMessage) return null;

  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <section
        role={completionMessage ? "status" : "dialog"}
        aria-modal={!completionMessage}
        aria-labelledby={completionMessage ? undefined : "queue-approval-title"}
        className={`max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all duration-200 dark:border-slate-700 dark:bg-[#101827] ${
          completionMessage ? "animate-in zoom-in-95" : ""
        }`}
      >
        {completionMessage ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-6 py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <Check size={28} />
            </span>
            <p className="mt-4 text-base font-bold text-slate-900 dark:text-white">
              {completionMessage}
            </p>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Returning to your page…
            </p>
          </div>
        ) : prompt ? (
          <>
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-800">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <ShieldCheck size={19} />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="queue-approval-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Service approval requested
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  {prompt.businessName} is ready to serve you for{" "}
                  {prompt.serviceName}.
                </p>
              </div>
              <button
                type="button"
                aria-label="Cancel service approval request"
                disabled={responding}
                onClick={() => void respond(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <X size={17} />
              </button>
            </header>

            <div className="space-y-3 p-4">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Confirm your name
                </span>
                <input
                  type="text"
                  autoComplete="name"
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>

              <section
                aria-label="Queue code"
                className="flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 px-3 py-2 dark:border-blue-500/30 dark:bg-blue-500/5"
              >
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Queue code
                </span>
                <span className="font-mono text-sm font-bold tracking-widest text-slate-900 dark:text-white">
                  {prompt.queue.queue_code}
                </span>
              </section>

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
                  placeholder="Enter 6-digit PIN"
                  value={pin}
                  onChange={(event) =>
                    setPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-center font-mono text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>

              {error && (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  {error}
                </p>
              )}

              <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
                Do you want to confirm that this business may serve you now?
              </p>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={responding}
                  onClick={() => void respond(false)}
                  className="min-h-10 rounded-xl px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancel request
                </button>
                <button
                  type="button"
                  disabled={
                    responding ||
                    !customerName.trim() ||
                    pin.length !== 6 ||
                    prompt.queue.queue_code.length !== 6
                  }
                  onClick={() => void respond(true)}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {responding ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Check size={15} />
                  )}
                  Approve service
                </button>
              </div>
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
