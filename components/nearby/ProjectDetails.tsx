"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, MapPin, Store, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { generateSixDigitCode } from "@/lib/queue/code";
import { hashQueuePin } from "@/lib/queue/pin";
import { useApp } from "@/lib/useApp";
import type { ProjectRow, ServicesRow, ServiceSubRow } from "@/types";

type ProjectDetailsProps = {
  projectId: string;
};

type QueueSummary = {
  user_id: string | null;
  service_id: string;
  served: boolean;
  cancelled: boolean;
};

type RecentlyReceivedQueue = {
  id: string;
  created_at: string;
};

type ProjectDetailsSnapshot = {
  project: ProjectRow;
  services: ServicesRow[];
  subServices: ServiceSubRow[];
  queues: QueueSummary[];
  recentlyReceived: RecentlyReceivedQueue[];
  queueWarning: boolean;
  activityWarning: boolean;
};

type QueueTicket = {
  queueCode: string;
  serviceName: string;
  title: string;
  notice: string | null;
};

const PROJECT_DETAILS_CACHE_TTL_MS = 30_000;
const PROJECT_QUEUE_CODE_PAGE_SIZE = 1_000;
const projectDetailsCache = new Map<
  string,
  { snapshot: ProjectDetailsSnapshot; cachedAt: number }
>();
const projectQueueCodeCache = new Map<
  string,
  { codes: Set<string>; cachedAt: number }
>();

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null) {
    const parts = [
      "message" in error ? error.message : null,
      "details" in error ? error.details : null,
      "hint" in error ? error.hint : null,
    ].filter(
      (part): part is string => typeof part === "string" && part.trim().length > 0,
    );
    const code =
      "code" in error && typeof error.code === "string"
        ? ` (${error.code})`
        : "";
    if (parts.length > 0) return `${parts.join(" ")}${code}`;
  }
  return fallback;
}

function formatPrice(price: number | null): string {
  if (price === null) return "Ask for price";
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 2,
  }).format(price);
}

function getLocation(project: ProjectRow): string {
  return (
    [project.suburb, project.village, project.town, project.city]
      .find((place) => place?.trim())
      ?.trim() || "Location not provided"
  );
}

export function ProjectDetailsSkeleton() {
  return (
    <main
      role="status"
      aria-label="Loading business details"
      aria-busy="true"
      className="mx-auto min-h-screen w-full max-w-5xl space-y-6 px-4 pb-32 pt-6 sm:px-6 lg:px-8"
    >
      <span className="sr-only">Loading business details and services...</span>
      <div className="h-5 w-36 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
        <div className="h-56 animate-pulse bg-slate-200 dark:bg-slate-800 sm:h-72" />
        <div className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7">
          <div className="space-y-3">
            <div className="h-4 w-full max-w-2xl animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-4 w-2/3 max-w-xl animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-8 w-52 animate-pulse rounded-full bg-blue-100 dark:bg-blue-500/10" />
          </div>
          <div className="h-12 w-full animate-pulse rounded-xl bg-blue-200 dark:bg-blue-500/20 sm:w-44" />
        </div>
      </section>
      <section>
        <div className="h-7 w-32 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
        <div className="mt-2 h-4 w-40 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((card) => (
            <div
              key={card}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
            >
              <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
              <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

export default function ProjectDetails({ projectId }: ProjectDetailsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const projectHref = pathname.startsWith("/queue/") ? "/queue" : "/home";
  const supabase = useMemo(() => createClient(), []);
  const { userId: appUserId, authReady } = useApp();
  const homeRedirectTimerRef = useRef<number | null>(null);
  const pendingJoinHandled = useRef(false);
  const unauthenticatedRedirectStarted = useRef(false);
  const projectQueueCodeLoad = useRef<Promise<Set<string>> | null>(null);
  const [snapshot, setSnapshot] = useState<ProjectDetailsSnapshot | null>(
    () => projectDetailsCache.get(projectId)?.snapshot ?? null,
  );
  const [loading, setLoading] = useState(
    () => projectDetailsCache.get(projectId) === undefined,
  );
  const [queueWarning, setQueueWarning] = useState(
    () => projectDetailsCache.get(projectId)?.snapshot.queueWarning ?? false,
  );
  const [activityWarning, setActivityWarning] = useState(
    () => projectDetailsCache.get(projectId)?.snapshot.activityWarning ?? false,
  );
  const [logoImageFailed, setLogoImageFailed] = useState(false);
  const [refreshWarning, setRefreshWarning] = useState("");
  const [error, setError] = useState("");
  const [selectedService, setSelectedService] = useState<ServicesRow | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPin, setCustomerPin] = useState("");
  const [checkingJoinAuth, setCheckingJoinAuth] = useState(false);
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [checkingProjectQueue, setCheckingProjectQueue] = useState(false);
  const [hasActiveProjectQueue, setHasActiveProjectQueue] = useState(false);
  const [projectQueueCheckError, setProjectQueueCheckError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState("");
  const [queueTicket, setQueueTicket] = useState<QueueTicket | null>(null);
  const [copiedQueueCode, setCopiedQueueCode] = useState(false);
  const [queueCodeCopyError, setQueueCodeCopyError] = useState("");
  const [projectQueueCheckAttempt, setProjectQueueCheckAttempt] = useState(0);

  const returnToHomeAfterJoin = useCallback(() => {
    if (!pathname.startsWith("/registercustomer/")) return;
    if (homeRedirectTimerRef.current !== null) {
      window.clearTimeout(homeRedirectTimerRef.current);
    }
    homeRedirectTimerRef.current = window.setTimeout(
      () => router.replace("/home"),
      1_600,
    );
  }, [pathname, router]);

  useEffect(
    () => () => {
      if (homeRedirectTimerRef.current !== null) {
        window.clearTimeout(homeRedirectTimerRef.current);
      }
    },
    [],
  );

  const copyQueueCode = async () => {
    if (!queueTicket) return;

    setQueueCodeCopyError("");
    try {
      await navigator.clipboard.writeText(queueTicket.queueCode);
      setCopiedQueueCode(true);
    } catch (copyError) {
      console.error("Could not copy the queue code:", copyError);
      setCopiedQueueCode(false);
      setQueueCodeCopyError("Could not copy automatically. Select and copy the code above.");
    }
  };

  const closeQueueTicket = () => {
    if (homeRedirectTimerRef.current !== null) {
      window.clearTimeout(homeRedirectTimerRef.current);
      homeRedirectTimerRef.current = null;
    }
    setQueueTicket(null);
    if (pathname.startsWith("/registercustomer/")) {
      router.replace("/home");
    }
  };

  const cancelJoinFlow = () => {
    if (submittingJoin) return;
    if (pathname.startsWith("/registercustomer/")) {
      router.replace("/home");
      return;
    }
    setSelectedService(null);
  };

  const loadProject = useCallback(async (forceRefresh = false) => {
    const cached = projectDetailsCache.get(projectId);
    if (cached) {
      setSnapshot(cached.snapshot);
      setQueueWarning(cached.snapshot.queueWarning);
      setActivityWarning(cached.snapshot.activityWarning);
      setLoading(false);
      if (
        !forceRefresh &&
        Date.now() - cached.cachedAt < PROJECT_DETAILS_CACHE_TTL_MS
      ) {
        return;
      }
    } else {
      setSnapshot(null);
      setLoading(true);
    }

    setError("");
    setRefreshWarning("");

    try {
      const [projectResult, servicesResult] = await Promise.all([
        supabase
          .from("project")
          .select(
            "id,user_id,business_name,business_logo,category,description,working_hours,latitude,longitude,country,city,town,village,suburb,created_at,updated_at",
          )
          .eq("id", projectId)
          .maybeSingle(),
        supabase
          .from("services")
          .select("id,project_id,service_name,category,description,price,image_url,created_at,updated_at")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false }),
      ]);

      if (projectResult.error) throw projectResult.error;
      if (servicesResult.error) throw servicesResult.error;
      if (!projectResult.data) {
        projectDetailsCache.delete(projectId);
        setSnapshot(null);
        return;
      }

      const projectRow = projectResult.data as unknown as ProjectRow;
      const serviceRows = (servicesResult.data ?? []) as unknown as ServicesRow[];
      const serviceIds = serviceRows.map((service) => service.id);
      let subServices: ServiceSubRow[] = [];
      let queues: QueueSummary[] = [];
      let recentlyReceived: RecentlyReceivedQueue[] = [];
      let hasQueueWarning = false;
      let hasActivityWarning = false;

      if (serviceIds.length > 0) {
        const activityStart = new Date();
        activityStart.setMinutes(0, 0, 0);
        activityStart.setHours(activityStart.getHours() - 6);
        const [subServiceResult, queueResult, activityResult] = await Promise.all([
          supabase
            .from("service_sub")
            .select("id,service_id,name,description,price,image_url,created_at,updated_at")
            .in("service_id", serviceIds)
            .order("created_at", { ascending: false }),
          supabase
            .from("service_queues")
            .select("user_id,service_id,served,cancelled")
            .in("service_id", serviceIds)
            .eq("cancelled", false)
            .limit(5000),
          supabase
            .from("service_queues")
            .select("id,created_at")
            .eq("project_id", projectId)
            .gte("created_at", activityStart.toISOString())
            .order("created_at", { ascending: false })
            .limit(1000),
        ]);
        if (subServiceResult.error) throw subServiceResult.error;
        subServices = (subServiceResult.data ?? []) as unknown as ServiceSubRow[];

        if (queueResult.error) {
          console.error(
            "Could not load project queue counts:",
            queueResult.error.message,
          );
          hasQueueWarning = true;
        } else {
          queues = (queueResult.data ?? []) as QueueSummary[];
        }

        if (activityResult.error) {
          console.error(
            "Could not load recently received customer activity:",
            activityResult.error.message,
          );
          hasActivityWarning = true;
        } else {
          recentlyReceived = (activityResult.data ?? []) as RecentlyReceivedQueue[];
        }
      }

      const nextSnapshot = {
        project: projectRow,
        services: serviceRows,
        subServices,
        queues,
        recentlyReceived,
        queueWarning: hasQueueWarning,
        activityWarning: hasActivityWarning,
      };
      projectDetailsCache.set(projectId, {
        snapshot: nextSnapshot,
        cachedAt: Date.now(),
      });
      setSnapshot(nextSnapshot);
      setQueueWarning(hasQueueWarning);
      setActivityWarning(hasActivityWarning);
    } catch (loadError) {
      console.error("Project details loading error:", loadError);
      if (cached) {
        setRefreshWarning(
          "Could not refresh these details. The saved version is still shown.",
        );
      } else {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "This business could not be loaded.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [projectId, supabase]);

  const loadProjectQueueCodes = useCallback((): Promise<Set<string>> => {
    const cached = projectQueueCodeCache.get(projectId);
    if (cached && Date.now() - cached.cachedAt < PROJECT_DETAILS_CACHE_TTL_MS) {
      return Promise.resolve(cached.codes);
    }
    if (projectQueueCodeLoad.current) return projectQueueCodeLoad.current;

    const loadingCodes = (async () => {
      const codes = new Set<string>();
      for (let offset = 0; ; offset += PROJECT_QUEUE_CODE_PAGE_SIZE) {
        const { data, error: codeError } = await supabase
          .from("queue_code")
          .select("queue_code")
          .eq("project_id", projectId)
          .range(offset, offset + PROJECT_QUEUE_CODE_PAGE_SIZE - 1);
        if (codeError) throw codeError;
        for (const row of data ?? []) codes.add(row.queue_code);
        if (!data || data.length < PROJECT_QUEUE_CODE_PAGE_SIZE) break;
      }

      projectQueueCodeCache.set(projectId, { codes, cachedAt: Date.now() });
      return codes;
    })()
      .finally(() => {
        if (projectQueueCodeLoad.current === loadingCodes) {
          projectQueueCodeLoad.current = null;
        }
      });

    projectQueueCodeLoad.current = loadingCodes;
    return loadingCodes;
  }, [projectId, supabase]);

  useEffect(() => {
    if (!authReady || !appUserId) return;
    void loadProjectQueueCodes().catch((codeLoadError: unknown) => {
      console.error("Could not preload project queue codes:", codeLoadError);
    });
  }, [appUserId, authReady, loadProjectQueueCodes]);

  useEffect(() => {
    if (!authReady || !appUserId) return;
    let active = true;
    let refreshTimer: number | null = null;
    const refreshQueueCodes = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        if (!active) return;
        projectQueueCodeCache.delete(projectId);
        projectQueueCodeLoad.current = null;
        void loadProjectQueueCodes().catch((codeLoadError: unknown) => {
          if (active) {
            console.error("Could not refresh project queue codes:", codeLoadError);
          }
        });
      }, 100);
    };
    const refreshLocalQueueCodes = (event: Event) => {
      const { projectId: changedProjectId } = (
        event as CustomEvent<{ projectId?: string }>
      ).detail ?? {};
      if (changedProjectId === projectId) refreshQueueCodes();
    };

    window.addEventListener(
      "buzaid:queue-code-reservations-updated",
      refreshLocalQueueCodes,
    );
    const channel = supabase
      .channel(`queue-code-reservations:${projectId}:${appUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "queue_code",
          filter: `project_id=eq.${projectId}`,
        },
        refreshQueueCodes,
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live queue-code updates are unavailable:", status);
        }
      });

    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      window.removeEventListener(
        "buzaid:queue-code-reservations-updated",
        refreshLocalQueueCodes,
      );
      void supabase.removeChannel(channel);
    };
  }, [appUserId, authReady, loadProjectQueueCodes, projectId, supabase]);

  useEffect(() => {
    if (!authReady) return;

    let active = true;
    const loadActiveQueue = async () => {
      setCheckingProjectQueue(Boolean(appUserId));
      setProjectQueueCheckError(null);

      if (!appUserId) {
        setHasActiveProjectQueue(false);
        setCheckingProjectQueue(false);
        return;
      }

      try {
        const { data, error: queueError } = await supabase
          .from("service_queues")
          .select("id")
          .eq("user_id", appUserId)
          .eq("project_id", projectId)
          .eq("served", false)
          .eq("cancelled", false)
          .limit(1)
          .maybeSingle();

        if (queueError) throw queueError;
        if (active) setHasActiveProjectQueue(Boolean(data));
      } catch (queueError) {
        console.error("Could not check the customer's existing project queue:", queueError);
        if (active) {
          setHasActiveProjectQueue(false);
          setProjectQueueCheckError(
            queueError instanceof Error
              ? queueError.message
              : "Could not check whether you already joined this business.",
          );
        }
      } finally {
        if (active) setCheckingProjectQueue(false);
      }
    };

    void loadActiveQueue();
    return () => {
      active = false;
    };
  }, [appUserId, authReady, projectId, projectQueueCheckAttempt, supabase]);

  useEffect(() => {
    const refreshProjectQueueStatus = () => {
      setProjectQueueCheckAttempt((attempt) => attempt + 1);
    };
    window.addEventListener(
      "buzaid:queue-records-updated",
      refreshProjectQueueStatus,
    );
    return () => {
      window.removeEventListener(
        "buzaid:queue-records-updated",
        refreshProjectQueueStatus,
      );
    };
  }, []);

  const ensureProjectLink = useCallback(
    async (linkUserId: string): Promise<string | null> => {
      const projectOwnerId = snapshot?.project.user_id;
      if (!projectOwnerId) {
        return "The business owner could not be identified.";
      }
      if (projectOwnerId === linkUserId) return null;

      try {
        const { data: existingLink, error: lookupError } = await supabase
          .from("links")
          .select("id")
          .eq("user_id", projectOwnerId)
          .eq("link_user_id", linkUserId)
          .limit(1)
          .maybeSingle();

        if (lookupError) {
          console.error("Could not check the project-user link:", lookupError.message);
          return lookupError.message;
        }
        if (existingLink) return null;

        const { error: insertError } = await supabase.from("links").insert({
          user_id: projectOwnerId,
          link_user_id: linkUserId,
        });
        if (insertError) {
          console.error("Could not create the project-user link:", insertError.message);
          return insertError.message;
        }
        return null;
      } catch (linkError) {
        console.error("Project-user link request failed:", linkError);
        return linkError instanceof Error
          ? linkError.message
          : "The business link could not be saved.";
      }
    },
    [snapshot, supabase],
  );

  const openQueueDialog = useCallback(
    async (service: ServicesRow): Promise<boolean> => {
      setJoinError("");

      if (checkingProjectQueue || projectQueueCheckError) {
        setJoinError(
          projectQueueCheckError
            ? "We couldn't confirm your queue status. Retry the check before joining."
            : "Checking whether you already joined this business...",
        );
        return false;
      }

      if (hasActiveProjectQueue) {
        setJoinError(
          "You already have an active queue at this business. Complete or leave it before joining another service.",
        );
        return false;
      }

      if (!appUserId && !pathname.startsWith("/registercustomer/")) {
        const next = `${projectHref}/${encodeURIComponent(projectId)}?join=${encodeURIComponent(service.id)}`;
        router.push(`/register?next=${encodeURIComponent(next)}`);
        return false;
      }

      setCheckingJoinAuth(true);
      try {
        if (appUserId) {
          const { data: roleData, error: roleError } = await supabase
            .from("roles")
            .select("user_name")
            .eq("user_id", appUserId)
            .maybeSingle();
          if (roleError) {
            console.error("Could not load the customer profile name:", roleError.message);
          }
          setCustomerName(roleData?.user_name?.trim() || "");
        } else {
          setCustomerName("");
        }

        setCustomerPin("");
        setSelectedService(service);
        return true;
      } catch (profileError) {
        console.error("Could not load the customer profile:", profileError);
        setJoinError(
          profileError instanceof Error
            ? profileError.message
            : "Your profile could not be loaded. Please try again.",
        );
        return false;
      } finally {
        setCheckingJoinAuth(false);
      }
    },
    [
      appUserId,
      authReady,
      checkingProjectQueue,
      hasActiveProjectQueue,
      pathname,
      projectHref,
      projectId,
      projectQueueCheckError,
      router,
      supabase,
    ],
  );

  const submitQueueJoin = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!selectedService) {
        setJoinError("Choose a service before joining its queue.");
        return;
      }

      const trimmedName = customerName.trim();
      if (!trimmedName) {
        setJoinError("Enter your name to join the queue.");
        return;
      }
      if (!/^\d{6}$/.test(customerPin)) {
        setJoinError("Enter a 6-digit PIN.");
        return;
      }

      setSubmittingJoin(true);
      setJoinError("");
      try {
        const isPublicCustomerPage = pathname.startsWith("/registercustomer/");
        if (!appUserId && !isPublicCustomerPage) {
          const next = `${projectHref}/${encodeURIComponent(projectId)}?join=${encodeURIComponent(selectedService.id)}`;
          router.push(`/register?next=${encodeURIComponent(next)}`);
          return;
        }

        const activeQueueRequest = appUserId
          ? await supabase
              .from("service_queues")
              .select("queue_code,service_id")
              .eq("user_id", appUserId)
              .eq("project_id", projectId)
              .eq("served", false)
              .eq("cancelled", false)
              .limit(1)
              .maybeSingle()
          : { data: null, error: null };
        if (activeQueueRequest.error) throw activeQueueRequest.error;

        if (activeQueueRequest.data && appUserId) {
          const activeQueue = activeQueueRequest.data;
          const linkWarning = await ensureProjectLink(appUserId);
          setHasActiveProjectQueue(true);
          setCopiedQueueCode(false);
          setQueueCodeCopyError("");
          setQueueTicket({
            queueCode: activeQueue.queue_code,
            serviceName:
              snapshot?.services.find(
                (service) => service.id === activeQueue.service_id,
              )?.service_name ?? selectedService.service_name,
            title: "You already joined this business",
            notice: linkWarning,
          });
          setSelectedService(null);
          returnToHomeAfterJoin();
          return;
        }

        const pinHash = await hashQueuePin(customerPin);
        const existingProjectCodes = appUserId
          ? await loadProjectQueueCodes()
          : new Set<string>();
        let queueEntry: { id: string; queue_code: string } | null = null;

        for (let attempt = 0; attempt < 5; attempt += 1) {
          const queueCode = generateSixDigitCode();
          if (existingProjectCodes.has(queueCode)) continue;

          const { error: reserveError } = await supabase
            .from("queue_code")
            .insert({ project_id: projectId, queue_code: queueCode });
          if (reserveError) {
            if (reserveError.code === "23505") {
              existingProjectCodes.add(queueCode);
              continue;
            }
            throw reserveError;
          }
          existingProjectCodes.add(queueCode);
          projectQueueCodeCache.set(projectId, {
            codes: existingProjectCodes,
            cachedAt: Date.now(),
          });

          const { data: insertedQueue, error: insertError } = await supabase
            .from("service_queues")
            .insert({
              user_id: appUserId,
              name: trimmedName,
              project_id: projectId,
              service_id: selectedService.id,
              queue_code: queueCode,
              pin_hash: pinHash,
              userMode: appUserId ? "phone" : "phoneless",
              served: false,
              cancelled: false,
            })
            .select("id,queue_code")
            .single();

          if (insertError) {
            const { error: releaseError } = await supabase
              .from("queue_code")
              .delete()
              .eq("project_id", projectId)
              .eq("queue_code", queueCode);
            if (releaseError) {
              console.error("Could not release an unused queue code:", releaseError);
              throw new Error("The unused queue code could not be released.");
            }
            if (insertError.code === "23505") {
              continue;
            }
            throw insertError;
          }

          queueEntry = insertedQueue;
          break;
        }

        if (!queueEntry) {
          throw new Error("A unique queue code could not be generated. Please retry.");
        }

        const linkWarning = appUserId
          ? await ensureProjectLink(appUserId)
          : null;
        setHasActiveProjectQueue(true);
        const currentSnapshot =
          projectDetailsCache.get(projectId)?.snapshot ?? snapshot;
        if (currentSnapshot) {
          const updatedSnapshot = {
            ...currentSnapshot,
            queues: [
              ...currentSnapshot.queues,
              {
                user_id: appUserId,
                service_id: selectedService.id,
                served: false,
                cancelled: false,
              },
            ],
          };
          projectDetailsCache.set(projectId, {
            snapshot: updatedSnapshot,
            cachedAt: Date.now(),
          });
          setSnapshot(updatedSnapshot);
        }

        setCopiedQueueCode(false);
        setQueueCodeCopyError("");
        setQueueTicket({
          queueCode: queueEntry.queue_code,
          serviceName: selectedService.service_name,
          title: "You joined the queue",
          notice: linkWarning
            ? `Your queue entry was created, but the business link could not be saved: ${linkWarning}`
            : null,
        });
        returnToHomeAfterJoin();
        setCustomerName("");
        setCustomerPin("");
        setSelectedService(null);
      } catch (submitError) {
        console.error("Could not join the service queue:", submitError);
        setJoinError(getErrorMessage(
          submitError,
          "Your queue entry could not be created. Please try again.",
        ));
      } finally {
        setSubmittingJoin(false);
      }
    },
    [
      appUserId,
      customerName,
      ensureProjectLink,
      loadProjectQueueCodes,
      pathname,
      returnToHomeAfterJoin,
      projectId,
      projectHref,
      router,
      selectedService,
      snapshot,
      supabase,
      customerPin,
    ],
  );

  useEffect(() => {
    if (!authReady) return;
    if (!appUserId && !pathname.startsWith("/registercustomer/")) {
      if (!unauthenticatedRedirectStarted.current) {
        unauthenticatedRedirectStarted.current = true;
        const destination = `${pathname}${window.location.search}`;
        router.replace(
          `/register?next=${encodeURIComponent(destination)}`,
        );
      }
      return;
    }

    void loadProject();
  }, [appUserId, authReady, loadProject, pathname, router]);

  const project = snapshot?.project ?? null;
  const services = snapshot?.services ?? [];
  const subServices = snapshot?.subServices ?? [];
  const queues = snapshot?.queues ?? [];
  const recentlyReceived = snapshot?.recentlyReceived ?? [];

  useEffect(() => {
    if (
      !authReady ||
      !appUserId ||
      loading ||
      !project ||
      pendingJoinHandled.current
    ) {
      return;
    }

    const requestedServiceId = new URLSearchParams(window.location.search).get("join");
    if (!requestedServiceId) return;
    pendingJoinHandled.current = true;

    const requestedService = services.find(
      (service) => service.id === requestedServiceId,
    );
    if (!requestedService) {
      setJoinError("That service is no longer available.");
      router.replace(`${projectHref}/${encodeURIComponent(projectId)}`, { scroll: false });
      return;
    }

    void openQueueDialog(requestedService).then((opened) => {
      if (opened) {
        router.replace(`${projectHref}/${encodeURIComponent(projectId)}`, { scroll: false });
      }
    });
  }, [
    appUserId,
    authReady,
    loading,
    openQueueDialog,
    project,
    projectHref,
    projectId,
    router,
    services,
  ]);

  const serviceStats = useMemo(() => {
    const stats = new Map<string, { waiting: number; served: number }>();
    queues.forEach((queue) => {
      const current = stats.get(queue.service_id) ?? { waiting: 0, served: 0 };
      if (!queue.cancelled && queue.served) current.served += 1;
      if (!queue.cancelled && !queue.served && queue.user_id !== appUserId) {
        current.waiting += 1;
      }
      stats.set(queue.service_id, current);
    });
    return stats;
  }, [appUserId, queues]);
  const totalWaiting = useMemo(
    () =>
      [...serviceStats.values()].reduce(
        (total, stats) => total + stats.waiting,
        0,
      ),
    [serviceStats],
  );
  const activityBuckets = useMemo(() => {
    const currentHour = new Date();
    currentHour.setMinutes(0, 0, 0);

    return Array.from({ length: 7 }, (_, index) => {
      const start = new Date(currentHour);
      start.setHours(start.getHours() - (6 - index));
      const end = new Date(start);
      end.setHours(end.getHours() + 1);
      const count = recentlyReceived.filter((queue) => {
        const receivedAt = new Date(queue.created_at);
        return receivedAt >= start && receivedAt < end;
      }).length;

      return {
        hour: start,
        count,
        label: new Intl.DateTimeFormat(undefined, { hour: "numeric" }).format(start),
      };
    });
  }, [recentlyReceived]);
  const activityPeak = Math.max(1, ...activityBuckets.map((bucket) => bucket.count));
  const activityPoints = activityBuckets.map((bucket, index) => ({
    ...bucket,
    percentage: Math.round((bucket.count / activityPeak) * 100),
    x: 58 + (index / Math.max(1, activityBuckets.length - 1)) * 622,
  }));
  const activityLine = activityPoints
    .map((point, index) => {
      const y = 174 - (point.percentage / 100) * 150;
      return `${index === 0 ? "M" : "L"} ${point.x} ${y}`;
    })
    .join(" ");
  const activityArea = `${activityLine} L 680 174 L 58 174 Z`;

  if (!authReady || !appUserId || loading) {
    return <ProjectDetailsSkeleton />;
  }

  if (error || !project) {
    return (
      <main className="mx-auto min-h-[65vh] w-full max-w-3xl px-4 py-10 sm:px-6">
        <Link
          href={projectHref}
          className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300"
        >
          <ArrowLeft size={17} />
          Back to discovery
        </Link>
        <div
          role={error ? "alert" : "status"}
          className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-[#111C2E]"
        >
          <h1 className="font-bold text-slate-900 dark:text-white">
            {error ? "Business details could not be loaded" : "Business not found"}
          </h1>
          {error && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
          )}
          {error && (
            <button
              type="button"
              onClick={() => void loadProject(true)}
              className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Try again
            </button>
          )}
        </div>
      </main>
    );
  }

  const logoUrl = project.business_logo
    ? /^https?:\/\//i.test(project.business_logo)
      ? project.business_logo
      : supabase.storage.from("attachments").getPublicUrl(project.business_logo).data.publicUrl
    : null;
  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl px-4 pb-32 pt-6 sm:px-6 lg:px-8">
      <Link
        href={projectHref}
        className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-slate-600 transition hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300"
      >
        <ArrowLeft size={17} />
        Back to discovery
      </Link>

      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
        <div className="relative flex min-h-56 items-center justify-center bg-blue-50 dark:bg-slate-800 sm:min-h-72">
          {logoUrl && !logoImageFailed ? (
            <img
              src={logoUrl}
              alt={`${project.business_name} logo`}
              onError={() => setLogoImageFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <Store size={56} className="text-blue-600 dark:text-blue-300" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/10 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-8">
            <p className="text-sm font-semibold text-blue-100">{project.category}</p>
            <h1 className="mt-1 text-2xl font-black text-white sm:text-4xl">
              {project.business_name}
            </h1>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-white/85">
              <MapPin size={15} aria-hidden="true" />
              {getLocation(project)}
            </p>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-[1fr_auto] sm:items-center sm:p-7">
          <div>
            <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
              {project.description || "Explore the services available at this business."}
            </p>
          </div>
        </div>
      </section>

      <section
        aria-label="Current queue status"
        className="mt-4 flex flex-col gap-4 rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-500/30 dark:bg-blue-500/10 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Users size={24} aria-hidden="true" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-blue-800 dark:text-blue-200">
              People waiting now
            </p>
            <p className="mt-0.5 text-3xl font-black leading-none text-slate-950 dark:text-white">
              {totalWaiting}
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Choose a service below to join its queue.
            </p>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-3 border-t border-blue-200 pt-4 dark:border-blue-500/30 sm:border-t-0 sm:border-l sm:pl-5 sm:pt-0">
          {logoUrl && !logoImageFailed ? (
            <img
              src={logoUrl}
              alt=""
              onError={() => setLogoImageFailed(true)}
              className="h-11 w-11 shrink-0 rounded-xl object-cover"
            />
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 dark:bg-[#111C2E] dark:text-blue-300">
              <Store size={20} aria-hidden="true" />
            </span>
          )}
          <span className="truncate font-semibold text-slate-900 dark:text-white">
            {project.business_name}
          </span>
        </div>
      </section>

      <section
        aria-labelledby="recent-activity-heading"
        className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="recent-activity-heading"
              className="font-semibold text-slate-900 dark:text-white"
            >
              Customers received
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Hourly activity for the last 6 hours, including this hour
            </p>
          </div>
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {activityBuckets.reduce((total, bucket) => total + bucket.count, 0)} received
          </span>
        </div>
        {activityWarning ? (
          <p role="status" className="mt-4 text-sm text-amber-700 dark:text-amber-300">
            Recent activity could not be loaded.
          </p>
        ) : (
          <svg
            role="img"
            aria-label={`Customers received by hour: ${activityBuckets
              .map((bucket) => `${bucket.label}: ${bucket.count}`)
              .join(", ")}`}
            viewBox="0 0 700 220"
            preserveAspectRatio="none"
            className="mt-4 h-48 w-full overflow-visible"
          >
            <defs>
              <linearGradient id="queue-activity-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#2563EB" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#2563EB" stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {[100, 75, 50, 25, 0].map((tick) => {
              const y = 24 + ((100 - tick) / 100) * 150;
              return (
                <g key={tick}>
                  <text
                    x="0"
                    y={y + 4}
                    className="fill-slate-500 text-[11px] dark:fill-slate-400"
                  >
                    {tick}%
                  </text>
                  <line
                    x1="52"
                    x2="690"
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeDasharray={tick === 0 ? undefined : "3 5"}
                    className="text-slate-200 dark:text-slate-700"
                    strokeWidth="1"
                  />
                </g>
              );
            })}
            <path d={activityArea} fill="url(#queue-activity-fill)" />
            <path
              d={activityLine}
              fill="none"
              stroke="#2563EB"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
            />
            {activityPoints.map((point) => {
              const y = 174 - (point.percentage / 100) * 150;
              return (
                <g key={point.hour.toISOString()}>
                  <circle
                    cx={point.x}
                    cy={y}
                    r="4"
                    fill="#2563EB"
                    stroke="white"
                    strokeWidth="2"
                  />
                  <text
                    x={point.x}
                    y="207"
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] dark:fill-slate-400"
                  >
                    {point.label}
                  </text>
                </g>
              );
            })}
          </svg>
        )}
      </section>

      {refreshWarning && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {refreshWarning}
          <button
            type="button"
            onClick={() => void loadProject(true)}
            className="ml-2 font-semibold underline underline-offset-2"
          >
            Retry
          </button>
        </p>
      )}

      {projectQueueCheckError && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          We couldn&apos;t verify whether you already joined this business.
          <button
            type="button"
            onClick={() => setProjectQueueCheckAttempt((attempt) => attempt + 1)}
            className="ml-2 font-semibold underline underline-offset-2"
          >
            Check again
          </button>
        </p>
      )}

      {queueWarning && (
        <p
          role="status"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          Queue counts could not be loaded. Service details are still available.
        </p>
      )}

      {joinError && !selectedService && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
        >
          {joinError}
        </p>
      )}

      <section className="mt-8" aria-labelledby="services-heading">
        <h2
          id="services-heading"
          className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl"
        >
          Services
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {services.length} service{services.length === 1 ? "" : "s"} available
        </p>

        {services.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
            This business has not added any services yet.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {services.map((service) => {
              const stats = serviceStats.get(service.id) ?? { waiting: 0, served: 0 };
              const options = subServices.filter(
                (subService) => subService.service_id === service.id,
              );
              return (
                <article
                  key={service.id}
                  className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-[#111C2E]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {service.service_name}
                      </p>
                      <p className="mt-1 text-xs font-medium uppercase tracking-wide text-blue-700 dark:text-blue-300">
                        {service.category}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-slate-900 dark:text-white">
                      {formatPrice(service.price)}
                    </span>
                  </div>
                  {service.description && (
                    <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                      {service.description}
                    </p>
                  )}
                  <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <Users size={14} className="text-blue-600 dark:text-blue-400" />
                    {stats.waiting} waiting · {stats.served} served
                  </div>
                  {options.length > 0 && (
                    <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-700">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Options
                      </p>
                      <ul className="mt-2 space-y-2">
                        {options.map((option) => (
                          <li
                            key={option.id}
                            className="flex items-center justify-between gap-3 text-sm"
                          >
                            <span className="text-slate-600 dark:text-slate-300">
                              {option.name}
                            </span>
                            <span className="shrink-0 font-semibold text-slate-800 dark:text-slate-100">
                              {formatPrice(option.price)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={
                      !authReady ||
                      checkingJoinAuth ||
                      submittingJoin ||
                      checkingProjectQueue ||
                      hasActiveProjectQueue ||
                      Boolean(projectQueueCheckError)
                    }
                    onClick={() => void openQueueDialog(service)}
                    className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {checkingProjectQueue
                      ? "Checking your queue..."
                      : projectQueueCheckError
                        ? "Queue check unavailable"
                        : hasActiveProjectQueue
                          ? "Already joined this business"
                          : checkingJoinAuth
                            ? "Checking account..."
                            : "Join this queue"}
                  </button>
                  {hasActiveProjectQueue && (
                    <Link
                      href="/queue"
                      className="mt-2 inline-flex min-h-10 w-full items-center justify-center rounded-xl border border-blue-200 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500/30 dark:text-blue-300 dark:hover:bg-blue-500/10"
                    >
                      View your active queue
                    </Link>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {selectedService && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={cancelJoinFlow}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="join-queue-title"
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
            onClick={(event) => event.stopPropagation()}
          >
            <h2
              id="join-queue-title"
              className="text-xl font-bold text-slate-950 dark:text-white"
            >
              Join {selectedService.service_name}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Enter the name the business should call. We’ll generate a queue
              code and a one-time PIN for you.
            </p>
            <form onSubmit={submitQueueJoin} className="mt-5 space-y-4">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Your name
                <input
                  autoComplete="name"
                  required
                  maxLength={100}
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                6-digit PIN
                <input
                  type="password"
                  inputMode="numeric"
                  autoComplete="new-password"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={customerPin}
                  onChange={(event) =>
                    setCustomerPin(event.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="Choose a 6-digit PIN"
                  className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
                />
                <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                  You will need this PIN to verify your queue entry.
                </span>
              </label>
              {joinError && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-200"
                >
                  {joinError}
                </p>
              )}
              <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={submittingJoin}
                  onClick={cancelJoinFlow}
                  className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingJoin}
                  className="inline-flex min-h-11 items-center justify-center rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submittingJoin ? "Joining..." : "Confirm and join"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {queueTicket && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-ticket-title"
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
          >
            <h2
              id="queue-ticket-title"
              className="text-xl font-bold text-slate-950 dark:text-white"
            >
              {queueTicket.title}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {queueTicket.serviceName}
            </p>
            <div className="mt-5 rounded-2xl bg-blue-50 p-4 dark:bg-blue-500/10">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-800 dark:text-blue-200">
                Queue code
              </p>
              <div className="mt-1 flex items-center justify-between gap-3">
                <p className="font-mono text-3xl font-black tracking-[0.2em] text-slate-950 dark:text-white">
                  {queueTicket.queueCode}
                </p>
                <button
                  type="button"
                  aria-label={`Copy queue code ${queueTicket.queueCode}`}
                  onClick={() => void copyQueueCode()}
                  className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-blue-200 bg-white px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-400/30 dark:bg-[#111C2E] dark:text-blue-200 dark:hover:bg-[#172A46]"
                >
                  {copiedQueueCode ? (
                    <Check size={16} aria-hidden="true" />
                  ) : (
                    <Copy size={16} aria-hidden="true" />
                  )}
                  {copiedQueueCode ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
            {copiedQueueCode && (
              <p role="status" className="mt-2 text-sm text-green-700 dark:text-green-300">
                Queue code copied.
              </p>
            )}
            {queueCodeCopyError && (
              <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-300">
                {queueCodeCopyError}
              </p>
            )}
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Your PIN was hashed before storage. Keep it private for future
              queue verification.
            </p>
            {queueTicket.notice && (
              <p
                role="status"
                className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
              >
                {queueTicket.notice}
              </p>
            )}
            <button
              type="button"
              onClick={closeQueueTicket}
              className="mt-5 min-h-11 w-full rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Done
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
