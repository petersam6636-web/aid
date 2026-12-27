"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import {
  ArrowLeft, Check, ChevronDown, Copy, MapPin, Search, Store, Users, X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { ErrorState } from "@/components/ui/ErrorState";
import { generateSixDigitCode } from "@/lib/queue/code";
import { hashQueuePin } from "@/lib/queue/pin";
import { validateRequiredQueuePhone } from "@/lib/profile/validation";
import { useApp } from "@/lib/useApp";
import type { ProjectRow, ServicesRow, ServiceSubRow } from "@/types";

gsap.registerPlugin(useGSAP);

type ProjectDetailsProps = { projectId: string };

type QueueSummary = {
  user_id: string | null;
  service_id: string;
  served: boolean;
  cancelled: boolean;
};

type RecentlyReceivedQueue = { id: string; created_at: string };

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

/* ---------- shared styles ---------- */

const PANEL =
  "rounded-2xl border border-slate-200 bg-white dark:border-slate-700/70 dark:bg-[#111C2E]";
const PRIMARY =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white transition hover:bg-blue-700 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60";
const INPUT =
  "h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white";
const WARNING =
  "mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200";

/* ---------- helpers ---------- */

function getErrorMessage(error: unknown, fallback: string): string {
  return getFriendlyErrorMessage(error, fallback, "ProjectDetails");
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

const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- small components ---------- */

function SafeImage({
  src, alt, className, fallback,
}: {
  src: string | null;
  alt: string;
  className: string;
  fallback: ReactNode;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return <>{fallback}</>;
  return (
    <img src={src} alt={alt} className={className} onError={() => setFailedSrc(src)} />
  );
}

function Modal({
  labelledBy, onBackdrop, layer, children, closing = false, origin,
}: {
  labelledBy: string;
  onBackdrop?: () => void;
  layer: string;
  children: ReactNode;
  closing?: boolean;
  origin?: { x: number; y: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      ref={ref}
      onClick={onBackdrop}
      className={`fixed inset-0 ${layer} flex items-end justify-center bg-slate-950/65 backdrop-blur-sm transition-opacity duration-[150ms] sm:items-center sm:p-4 ${
        shown && !closing ? "opacity-100" : "opacity-0"
      }`}
    >
      <section
        data-sheet
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onClick={(event) => event.stopPropagation()}
        className={`max-h-[92dvh] w-full max-w-md origin-center overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl transition-all duration-[150ms] ease-out motion-reduce:transition-none dark:bg-[#111C2E] sm:rounded-3xl ${
          shown && !closing
            ? "translate-y-0 scale-100 opacity-100"
            : "translate-y-5 scale-[0.96] opacity-0"
        }`}
      >
        {children}
      </section>
    </div>
  );
}

function ServiceCard({
  service, options, waiting, served, open, onToggle, onJoin,
  joinLabel, joinDisabled, showActiveQueueLink, resolveImage,
}: {
  service: ServicesRow;
  options: ServiceSubRow[];
  waiting: number;
  served: number;
  open: boolean;
  onToggle: () => void;
  onJoin: (event: MouseEvent<HTMLButtonElement>) => void;
  joinLabel: string;
  joinDisabled: boolean;
  showActiveQueueLink: boolean;
  resolveImage: (path: string | null) => string | null;
}) {
  const ref = useRef<HTMLElement>(null);
  const panelId = `service-panel-${service.id}`;

  useGSAP(
    () => {
      const reduce = prefersReducedMotion();
      gsap.to("[data-panel]", {
        height: open ? "auto" : 0,
        autoAlpha: open ? 1 : 0,
        duration: reduce ? 0 : 0.4,
        ease: "power2.inOut",
        overwrite: true,
      });
      gsap.to("[data-chevron]", { rotate: open ? 180 : 0, duration: reduce ? 0 : 0.3 });
      if (open && !reduce) {
        gsap.fromTo(
          "[data-option]",
          { x: -12, autoAlpha: 0 },
          { x: 0, autoAlpha: 1, stagger: 0.06, delay: 0.15, duration: 0.3, overwrite: true },
        );
      }
    },
    { scope: ref, dependencies: [open] },
  );

  const initial = (
    <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-2xl font-black text-blue-700 dark:bg-blue-500/10 dark:text-blue-200">
      {service.service_name.charAt(0).toUpperCase()}
    </span>
  );

  return (
    <article
      ref={ref}
      className={`${PANEL} overflow-hidden transition-colors ${open ? "border-blue-500 dark:border-blue-500" : "hover:border-blue-300"}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        className="flex w-full items-center gap-4 p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:p-5"
      >
        <SafeImage
          src={resolveImage(service.image_url)}
          alt=""
          className="h-16 w-16 shrink-0 rounded-2xl object-cover"
          fallback={initial}
        />
        <span className="min-w-0 flex-1">
          <span className="block font-bold text-slate-900 dark:text-white">
            {service.service_name}
          </span>
          <span className="block text-sm text-slate-500 dark:text-slate-400">
            {service.category}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 text-sm">
            <span className="font-bold text-blue-700 dark:text-blue-300">
              {formatPrice(service.price)}
            </span>
            <span className="text-slate-600 dark:text-slate-300">{waiting} waiting</span>
          </span>
        </span>
        <span data-chevron className="shrink-0 text-slate-400">
          <ChevronDown size={20} aria-hidden="true" />
        </span>
      </button>

      <div
        id={panelId}
        data-panel
        className="overflow-hidden"
        style={{ height: 0, visibility: "hidden" }}
      >
        <div className="border-t border-slate-100 px-4 pb-4 pt-4 dark:border-slate-700 sm:px-5 sm:pb-5">
          <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
            {service.description || "No description has been added for this service."}
          </p>
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
            {served} customer{served === 1 ? "" : "s"} served
          </p>

          {options.length > 0 && (
            <>
              <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-white">
                What’s offered ({options.length})
              </h3>
              <ul className="mt-2 divide-y divide-slate-100 dark:divide-slate-700">
                {options.map((option) => (
                  <li key={option.id} data-option className="flex items-start gap-3 py-3">
                    <SafeImage
                      src={resolveImage(option.image_url)}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded-xl object-cover"
                      fallback={null}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        {option.name}
                      </p>
                      {option.description && (
                        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
                          {option.description}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-sm font-bold text-slate-900 dark:text-white">
                      {formatPrice(option.price)}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <div className="px-4 pb-4 sm:px-5 sm:pb-5">
        <button
          type="button"
          disabled={joinDisabled}
          onClick={onJoin}
          className={`${PRIMARY} w-full`}
        >
          {joinLabel}
        </button>
        {showActiveQueueLink && (
          <Link
            href="/queue"
            className="mt-2 flex min-h-11 items-center justify-center rounded-xl text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
          >
            View your active queue
          </Link>
        )}
      </div>
    </article>
  );
}

export function ProjectDetailsSkeleton() {
  const block = "animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800";
  return (
    <main
      role="status"
      aria-label="Loading business details"
      aria-busy="true"
      className="mx-auto min-h-screen w-full max-w-6xl space-y-4 px-4 pb-32 pt-6 sm:px-6 lg:px-8"
    >
      <span className="sr-only">Loading business details and services...</span>
      <div className={`${block} h-5 w-36`} />
      <div className={`${block} h-72`} />
      <div className={`${block} h-24`} />
      <div className="grid gap-4 md:grid-cols-2">
        {[0, 1, 2, 3].map((card) => (
          <div key={card} className={`${block} h-44`} />
        ))}
      </div>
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
  const pageRef = useRef<HTMLElement>(null);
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
  const [refreshWarning, setRefreshWarning] = useState("");
  const [error, setError] = useState("");
  const [selectedService, setSelectedService] = useState<ServicesRow | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [authenticatedCustomerName, setAuthenticatedCustomerName] = useState("");
  const [authenticatedCustomerPhone, setAuthenticatedCustomerPhone] = useState("");
  const [customerPin, setCustomerPin] = useState("");
  const [checkingJoinAuth, setCheckingJoinAuth] = useState(false);
  const [joinDialogClosing, setJoinDialogClosing] = useState(false);
  const [joinDialogOrigin, setJoinDialogOrigin] = useState<{ x: number; y: number }>();
  const [submittingJoin, setSubmittingJoin] = useState(false);
  const [checkingProjectQueue, setCheckingProjectQueue] = useState(false);
  const [hasActiveProjectQueue, setHasActiveProjectQueue] = useState(false);
  const [projectQueueCheckError, setProjectQueueCheckError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState("");
  const [queueTicket, setQueueTicket] = useState<QueueTicket | null>(null);
  const [copiedQueueCode, setCopiedQueueCode] = useState(false);
  const [queueCodeCopyError, setQueueCodeCopyError] = useState("");
  const [projectQueueCheckAttempt, setProjectQueueCheckAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [openServiceId, setOpenServiceId] = useState<string | null>(null);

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

  useEffect(() => {
    if (!authReady || !appUserId) {
      setAuthenticatedCustomerName("");
      setAuthenticatedCustomerPhone("");
      return;
    }
    let active = true;
    void supabase
      .from("roles")
      .select("user_name,phone_number")
      .eq("user_id", appUserId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error("Could not load the authenticated customer profile:", error.message);
          return;
        }
        setAuthenticatedCustomerName(data?.user_name?.trim() || "");
        setAuthenticatedCustomerPhone(data?.phone_number?.trim() || "");
      });
    return () => {
      active = false;
    };
  }, [appUserId, authReady, supabase]);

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
    if (pathname.startsWith("/registercustomer/")) router.replace("/home");
  };

  const cancelJoinFlow = () => {
    if (submittingJoin) return;
    if (pathname.startsWith("/registercustomer/")) {
      router.replace("/home");
      return;
    }
    if (joinDialogClosing) return;
    setJoinDialogClosing(true);
    window.setTimeout(() => {
      setJoinDialogClosing(false);
      setSelectedService(null);
    }, 50);
  };

  const loadProject = useCallback(async (forceRefresh = false) => {
    const cached = projectDetailsCache.get(projectId);
    if (cached) {
      setSnapshot(cached.snapshot);
      setQueueWarning(cached.snapshot.queueWarning);
      setActivityWarning(cached.snapshot.activityWarning);
      setLoading(false);
      if (!forceRefresh && Date.now() - cached.cachedAt < PROJECT_DETAILS_CACHE_TTL_MS) {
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
        activityStart.setHours(activityStart.getHours() - 5);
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
          console.error("Could not load project queue counts:", queueResult.error.message);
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
      projectDetailsCache.set(projectId, { snapshot: nextSnapshot, cachedAt: Date.now() });
      setSnapshot(nextSnapshot);
      setQueueWarning(hasQueueWarning);
      setActivityWarning(hasActivityWarning);
    } catch (loadError) {
      console.error("Project details loading error:", loadError);
      if (cached) {
        setRefreshWarning("Could not refresh these details. The saved version is still shown.");
      } else {
        setError(
          loadError instanceof Error ? loadError.message : "This business could not be loaded.",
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

    const loadingCodes: Promise<Set<string>> = (async () => {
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
    })().finally(() => {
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
          if (active) console.error("Could not refresh project queue codes:", codeLoadError);
        });
      }, 50);
    };
    const refreshLocalQueueCodes = (event: Event) => {
      const { projectId: changedProjectId } =
        (event as CustomEvent<{ projectId?: string }>).detail ?? {};
      if (changedProjectId === projectId) refreshQueueCodes();
    };

    window.addEventListener("buzaid:queue-code-reservations-updated", refreshLocalQueueCodes);
    const channel = supabase
      .channel(`queue-code-reservations:${projectId}:${appUserId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "queue_code", filter: `project_id=eq.${projectId}` },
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
      window.removeEventListener("buzaid:queue-code-reservations-updated", refreshLocalQueueCodes);
      void supabase.removeChannel(channel);
    };
  }, [appUserId, authReady, loadProjectQueueCodes, projectId, supabase]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    let refreshTimer: number | null = null;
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
            getErrorMessage(queueError, "Could not check whether you already joined this business."),
          );
        }
      } finally {
        if (active) setCheckingProjectQueue(false);
      }
    };

    void loadActiveQueue();
    const channel = supabase
      .channel(`active-project-queue:${projectId}:${appUserId ?? "guest"}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${projectId}`,
        },
        () => {
          if (refreshTimer !== null) window.clearTimeout(refreshTimer);
          refreshTimer = window.setTimeout(() => {
            if (active) setProjectQueueCheckAttempt((attempt) => attempt + 1);
          }, 50);
        },
      )
      .subscribe();
    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [appUserId, authReady, projectId, projectQueueCheckAttempt, supabase]);

  useEffect(() => {
    const refreshProjectQueueStatus = () => {
      setProjectQueueCheckAttempt((attempt) => attempt + 1);
    };
    window.addEventListener("buzaid:queue-records-updated", refreshProjectQueueStatus);
    return () => {
      window.removeEventListener("buzaid:queue-records-updated", refreshProjectQueueStatus);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let refreshTimer: number | null = null;
    const refreshActivity = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (active) void loadProject(true);
      }, 150);
    };

    const channel = supabase
      .channel(`project-activity:${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${projectId}`,
        },
        refreshActivity,
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live project activity updates are unavailable:", status);
        }
      });

    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadProject, projectId, supabase]);

  const ensureProjectLink = useCallback(
    async (linkUserId: string): Promise<string | null> => {
      const projectOwnerId = snapshot?.project.user_id;
      if (!projectOwnerId) return "The business owner could not be identified.";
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
    async (
      service: ServicesRow,
      event?: MouseEvent<HTMLButtonElement>,
    ): Promise<boolean> => {
      setJoinError("");
      setJoinDialogClosing(false);
      if (event) {
        const rect = event.currentTarget.getBoundingClientRect();
        setJoinDialogOrigin({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
      }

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
        setCustomerName(authenticatedCustomerName);
        setCustomerPhone(authenticatedCustomerPhone);
        setCustomerPin("");
        setSelectedService(service);
        return true;
      } catch (profileError) {
        console.error("Could not load the customer profile:", profileError);
        setJoinError(
          getErrorMessage(profileError, "Your profile could not be loaded. Please try again."),
        );
        return false;
      } finally {
        setCheckingJoinAuth(false);
      }
    },
    [
      appUserId, authenticatedCustomerName, authenticatedCustomerPhone,
      checkingProjectQueue, hasActiveProjectQueue, pathname, projectHref,
      projectId, projectQueueCheckError, router,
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
      const phoneCheck = validateRequiredQueuePhone(customerPhone);
      if (!phoneCheck.ok) {
        setJoinError(phoneCheck.error);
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
              snapshot?.services.find((service) => service.id === activeQueue.service_id)
                ?.service_name ?? selectedService.service_name,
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
              phone_number: phoneCheck.value,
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
            if (insertError.code === "23505") continue;
            throw insertError;
          }

          queueEntry = insertedQueue;
          break;
        }

        if (!queueEntry) {
          throw new Error("A unique queue code could not be generated. Please retry.");
        }

        const linkWarning = appUserId ? await ensureProjectLink(appUserId) : null;
        if (appUserId) {
          void fetch("/api/queue-position-notify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ queueId: queueEntry.id }),
            keepalive: true,
          }).catch((notifyError: unknown) => {
            console.warn("Could not trigger queue position alert:", notifyError);
          });
        }
        setHasActiveProjectQueue(true);
        const currentSnapshot = projectDetailsCache.get(projectId)?.snapshot ?? snapshot;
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
          projectDetailsCache.set(projectId, { snapshot: updatedSnapshot, cachedAt: Date.now() });
          setSnapshot(updatedSnapshot);
        }

        setCopiedQueueCode(false);
        setQueueCodeCopyError("");
        setJoinDialogClosing(true);
        window.setTimeout(() => {
          setQueueTicket({
            queueCode: queueEntry.queue_code,
            serviceName: selectedService.service_name,
            title: "You joined the queue",
            notice: linkWarning
              ? `Your queue entry was created, but the business link could not be saved: ${linkWarning}`
              : null,
          });
          setSelectedService(null);
          setJoinDialogClosing(false);
        }, 150);
        returnToHomeAfterJoin();
        setCustomerName("");
        setCustomerPhone("");
        setCustomerPin("");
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
      appUserId, customerName, customerPhone, customerPin, ensureProjectLink, loadProjectQueueCodes,
      pathname, returnToHomeAfterJoin, projectId, projectHref, router,
      selectedService, snapshot, supabase,
    ],
  );

  useEffect(() => {
    if (!authReady) return;
    if (!appUserId && !pathname.startsWith("/registercustomer/")) {
      if (!unauthenticatedRedirectStarted.current) {
        unauthenticatedRedirectStarted.current = true;
        const destination = `${pathname}${window.location.search}`;
        router.replace(`/register?next=${encodeURIComponent(destination)}`);
      }
      return;
    }
    void loadProject();
  }, [appUserId, authReady, loadProject, pathname, router]);

  const project = snapshot?.project ?? null;
  const services = useMemo(() => snapshot?.services ?? [], [snapshot]);
  const subServices = useMemo(() => snapshot?.subServices ?? [], [snapshot]);
  const queues = useMemo(() => snapshot?.queues ?? [], [snapshot]);
  const recentlyReceived = useMemo(() => snapshot?.recentlyReceived ?? [], [snapshot]);

  useEffect(() => {
    if (!authReady || !appUserId || loading || !project || pendingJoinHandled.current) return;

    const requestedServiceId = new URLSearchParams(window.location.search).get("join");
    if (!requestedServiceId) return;
    pendingJoinHandled.current = true;

    const requestedService = services.find((service) => service.id === requestedServiceId);
    if (!requestedService) {
      setJoinError("That service is no longer available.");
      router.replace(`${projectHref}/${encodeURIComponent(projectId)}`, { scroll: false });
      return;
    }

    setOpenServiceId(requestedService.id);
    void openQueueDialog(requestedService).then((opened) => {
      if (opened) {
        router.replace(`${projectHref}/${encodeURIComponent(projectId)}`, { scroll: false });
      }
    });
  }, [
    appUserId, authReady, loading, openQueueDialog, project,
    projectHref, projectId, router, services,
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
    () => [...serviceStats.values()].reduce((total, stats) => total + stats.waiting, 0),
    [serviceStats],
  );

  const activityBuckets = useMemo(() => {
    const currentHour = new Date();
    currentHour.setMinutes(0, 0, 0);

    return Array.from({ length: 6 }, (_, index) => {
      const start = new Date(currentHour);
      start.setHours(start.getHours() - (5 - index));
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
  const activityTotal = activityBuckets.reduce((total, bucket) => total + bucket.count, 0);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(services.map((service) => service.category)))],
    [services],
  );
  const visibleServices = useMemo(() => {
    const term = search.trim().toLowerCase();
    return services.filter((service) => {
      if (category !== "All" && service.category !== category) return false;
      if (!term) return true;
      return [
        service.service_name,
        service.category,
        service.description,
        ...subServices
          .filter((sub) => sub.service_id === service.id)
          .flatMap((sub) => [sub.name, sub.description]),
      ].some((text) => text?.toLowerCase().includes(term));
    });
  }, [category, search, services, subServices]);

  // Public customers (no account) may view /registercustomer/ pages.
  const canView = Boolean(appUserId) || pathname.startsWith("/registercustomer/");
  const ready = authReady && canView && !loading && !error && Boolean(project);

  useGSAP(
    () => {
      if (!ready || prefersReducedMotion()) return;
      gsap.from("[data-enter]", {
        y: 24, autoAlpha: 0, duration: 0.6, stagger: 0.1, ease: "power3.out",
        clearProps: "transform,opacity,visibility",
      });
    },
    { scope: pageRef, dependencies: [ready] },
  );

  useGSAP(
    () => {
      if (!ready || prefersReducedMotion()) return;
      gsap.fromTo(
        "[data-count]",
        { scale: 1.35 },
        { scale: 1, duration: 0.5, ease: "back.out(2)" },
      );
    },
    { scope: pageRef, dependencies: [ready, totalWaiting] },
  );

  const resolveImage = useCallback(
    (path: string | null): string | null => {
      if (!path) return null;
      if (/^(\/|https?:\/\/)/i.test(path)) return path;
      return supabase.storage.from("attachments").getPublicUrl(path).data.publicUrl;
    },
    [supabase],
  );

  if (!authReady || !canView || loading) return <ProjectDetailsSkeleton />;

  if (error || !project) {
    return (
      <ErrorState
        compact
        title={error ? "We couldn't load this business" : "Business not found"}
        description={
          error
            ? error
            : "This business may have been removed or is no longer available."
        }
        onRetry={error ? () => void loadProject(true) : undefined}
        retryLabel="Try again"
        homeHref={projectHref}
        homeLabel="Back to discovery"
      />
    );
  }

  const logoUrl = resolveImage(project.business_logo);
  const joinDisabled =
    checkingJoinAuth || submittingJoin || checkingProjectQueue ||
    hasActiveProjectQueue || Boolean(projectQueueCheckError);
  const joinLabel = checkingProjectQueue
    ? "Checking your queue..."
    : projectQueueCheckError
      ? "Queue check unavailable"
      : hasActiveProjectQueue
        ? "Already joined this business"
        : checkingJoinAuth
          ? "Checking account..."
          : "Join this queue";

  return (
    <main ref={pageRef} className="mx-auto min-h-screen w-full max-w-6xl px-4 pb-32 pt-6 sm:px-6 lg:px-8">
      <Link
        href={projectHref}
        className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-slate-600 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300"
      >
        <ArrowLeft size={17} />
        Back to discovery
      </Link>

      {/* Business header */}
      <header data-enter className="overflow-hidden rounded-3xl bg-[#0B1B3A] text-white">
        <div className="relative h-64 sm:h-80 lg:h-[26rem]">
          <SafeImage
            src={logoUrl}
            alt={`${project.business_name} logo`}
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full items-center justify-center bg-blue-900">
                <Store size={56} className="text-blue-300" aria-hidden="true" />
              </div>
            }
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B1B3A] to-transparent" />
        </div>
        <div className="relative grid gap-5 p-5 sm:grid-cols-[1fr_auto] sm:items-end sm:p-8">
          <div>
            <h1 className="text-3xl font-black tracking-tight sm:text-5xl">
              {project.business_name}
            </h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-blue-200">
              <span>{project.category}</span>
              <span className="flex items-center gap-1.5">
                <MapPin size={15} aria-hidden="true" />
                {getLocation(project)}
              </span>
            </p>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-200">
              {project.description || "Explore the services available at this business."}
            </p>
          </div>
          <section
            aria-label="Current queue status"
            className="flex items-center gap-4 rounded-2xl bg-blue-600 px-5 py-4 text-white shadow-sm sm:flex-col sm:gap-1 sm:text-center"
          >
            <span data-count className="inline-block text-5xl font-black tabular-nums">
              {totalWaiting}
            </span>
            <span className="text-sm font-bold">
              {totalWaiting === 1 ? "person" : "people"} waiting now
            </span>
          </section>
        </div>
      </header>

      {refreshWarning && (
        <p role="status" className={WARNING}>
          {refreshWarning}
          <button type="button" onClick={() => void loadProject(true)} className="ml-2 font-semibold underline">
            Retry
          </button>
        </p>
      )}
      {projectQueueCheckError && (
        <p role="alert" className={WARNING}>
          We couldn’t verify whether you already joined this business.
          <button
            type="button"
            onClick={() => setProjectQueueCheckAttempt((attempt) => attempt + 1)}
            className="ml-2 font-semibold underline"
          >
            Check again
          </button>
        </p>
      )}
      {queueWarning && (
        <p role="status" className={WARNING}>
          Queue counts could not be loaded. Service details are still available.
        </p>
      )}

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_300px]">
        {/* Services */}
        <section data-enter aria-labelledby="services-heading" className="min-w-0">
          <h2 id="services-heading" className="text-2xl font-bold text-slate-900 dark:text-white">
            Choose a service
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Tap a service to see its details, then join its queue.
          </p>

          {services.length > 0 && (
            <>
              <div className="mx-auto mt-4 flex max-w-xl flex-col gap-3 sm:flex-row">
                <label className="relative block min-w-0 flex-1">
                  <span className="sr-only">Search services</span>
                  <Search size={18} aria-hidden="true" className="absolute left-3 top-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search services and options"
                    className={`${INPUT} pl-10`}
                  />
                </label>
                {categories.length > 2 && (
                  <label className="relative block w-full sm:w-44 sm:shrink-0">
                    <span className="sr-only">Filter services by category</span>
                    <select
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                      className="h-12 w-full appearance-none rounded-xl border border-slate-200 bg-white px-4 pr-11 text-sm font-medium text-slate-700 outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200"
                    >
                      {categories.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={17}
                      aria-hidden="true"
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </label>
                )}
              </div>
            </>
          )}

          {visibleServices.length === 0 ? (
            <p className="mt-4 rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              {services.length === 0
                ? "This business has not added any services yet."
                : "No service matches. Try another word or choose All."}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {visibleServices.map((service) => {
                const stats = serviceStats.get(service.id) ?? { waiting: 0, served: 0 };
                return (
                  <ServiceCard
                    key={service.id}
                    service={service}
                    options={subServices.filter((sub) => sub.service_id === service.id)}
                    waiting={stats.waiting}
                    served={stats.served}
                    open={openServiceId === service.id}
                    onToggle={() =>
                      setOpenServiceId((id) => (id === service.id ? null : service.id))
                    }
                    onJoin={(event) => void openQueueDialog(service, event)}
                    joinLabel={joinLabel}
                    joinDisabled={joinDisabled}
                    showActiveQueueLink={hasActiveProjectQueue}
                    resolveImage={resolveImage}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Activity chart */}
        <aside data-enter aria-labelledby="activity-heading" className={`${PANEL} p-5 lg:sticky lg:top-6`}>
          <h2 id="activity-heading" className="font-bold text-slate-900 dark:text-white">
            How busy it has been
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {activityTotal} joined in the last 6 hours, including this hour
          </p>
          {activityWarning ? (
            <p role="status" className="mt-4 text-sm text-amber-700 dark:text-amber-300">
              Recent activity could not be loaded.
            </p>
          ) : (
            <ul className="mt-5 flex h-64 items-stretch gap-2 sm:h-72 lg:h-52">
              {activityBuckets.map((bucket, index) => (
                <li
                  key={bucket.hour.toISOString()}
                  aria-label={`${bucket.label}: ${bucket.count} joined, ${activityTotal === 0 ? 0 : Math.round((bucket.count / activityTotal) * 100)} percent of all joins`}
                  className="flex flex-1 flex-col items-center gap-1"
                >
                  <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200">
                    {bucket.count}
                  </span>
                  <span className="flex w-full max-w-14 flex-1 items-end rounded-lg bg-slate-100 dark:bg-slate-800">
                    <span
                      data-bar
                      className={`w-full rounded-lg transition-[height,background-color] duration-[150ms] ease-out motion-reduce:transition-none ${
                        index === activityBuckets.length - 1
                          ? "bg-blue-600"
                          : "bg-amber-400"
                      }`}
                      style={{
                        height: `${activityTotal === 0 ? 0 : (bucket.count / activityTotal) * 100}%`,
                      }}
                    />
                  </span>
                  <span className="whitespace-nowrap text-[10px] text-slate-500 dark:text-slate-400">
                    {bucket.label}
                  </span>
                  <span className="whitespace-nowrap text-[9px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    {activityTotal === 0
                      ? "0%"
                      : `${bucket.count}/${activityTotal} · ${Math.round((bucket.count / activityTotal) * 100)}%`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {joinError && !selectedService && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-24 z-[110] mx-auto flex max-w-md items-start gap-3 rounded-xl bg-red-700 p-4 text-sm text-white shadow-xl"
        >
          <span className="flex-1">{joinError}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setJoinError("")}>
            <X size={18} />
          </button>
        </div>
      )}

      {selectedService && (
        <Modal
          labelledBy="join-queue-title"
          onBackdrop={cancelJoinFlow}
          layer="z-[120]"
          closing={joinDialogClosing}
          origin={joinDialogOrigin}
        >
          <h2 id="join-queue-title" className="text-xl font-bold text-slate-950 dark:text-white">
            Join {selectedService.service_name}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            Enter your details and choose a PIN. We’ll give you a queue code.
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
                className={`${INPUT} mt-2`}
              />
            </label>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Phone number
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                maxLength={30}
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
                placeholder="e.g. +233 24 123 4567"
                className={`${INPUT} mt-2`}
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
                className={`${INPUT} mt-2`}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500 dark:text-slate-400">
                You will need this PIN to verify your queue entry.
              </span>
            </label>
            {joinError && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-200">
                {joinError}
              </p>
            )}
            <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={submittingJoin}
                onClick={cancelJoinFlow}
                className="min-h-12 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel
              </button>
              <button type="submit" disabled={submittingJoin} className={PRIMARY}>
                {submittingJoin ? "Joining..." : "Confirm and join"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {queueTicket && (
        <Modal labelledBy="queue-ticket-title" layer="z-[130]">
          <h2 id="queue-ticket-title" className="text-xl font-bold text-slate-950 dark:text-white">
            {queueTicket.title}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {queueTicket.serviceName} at {project.business_name}
          </p>
          <div className="mt-5 rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50 p-5 text-center dark:border-blue-400 dark:bg-blue-500/10">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Your queue code</p>
            <p className="mt-1 select-all text-4xl font-black tracking-[0.2em] text-slate-950 dark:text-white">
              {queueTicket.queueCode}
            </p>
            <button
              type="button"
              aria-label={`Copy queue code ${queueTicket.queueCode}`}
              onClick={() => void copyQueueCode()}
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-800 dark:bg-slate-800 dark:text-white"
            >
              {copiedQueueCode ? <Check size={16} /> : <Copy size={16} />}
              {copiedQueueCode ? "Copied" : "Copy code"}
            </button>
          </div>
          {copiedQueueCode && <p role="status" className="sr-only">Queue code copied.</p>}
          {queueCodeCopyError && (
            <p role="alert" className="mt-2 text-sm text-red-600 dark:text-red-300">
              {queueCodeCopyError}
            </p>
          )}
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
            Keep your PIN private. The business uses it to verify your queue entry.
          </p>
          {queueTicket.notice && <p role="status" className={WARNING}>{queueTicket.notice}</p>}
          <button type="button" onClick={closeQueueTicket} className={`${PRIMARY} mt-5 w-full`}>
            Done
          </button>
        </Modal>
      )}
    </main>
  );
}
