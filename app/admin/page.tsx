"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  LoaderCircle,
  LogOut,
  Megaphone,
  Moon,
  RefreshCw,
  Search,
  Send,
  Store,
  Sun,
  Trash2,
  UserX,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { triggerPushNotification } from "@/lib/notifications";
import { useApp } from "@/lib/useApp";
import PlatformGrowthAnalytics, {
  type AnalyticsProject,
  type AnalyticsQueueRow,
} from "@/components/admin/PlatformGrowthAnalytics";
import GerminiPoolMonitor from "@/components/admin/GerminiPoolMonitor";

type AccountRow = {
  id: string;
  user_id: string;
  role: "customer" | "user" | "admin";
  user_name: string | null;
  photo: string | null;
  phone_number: string | null;
  created_at: string | null;
  hasBusiness: boolean;
};

type DatabaseUsage = {
  usedBytes: number;
  limitBytes: number;
  freeBytes: number;
};

type AnnouncementRow = {
  id: string;
  content: string;
  created_at: string;
};

type AccountFilter = "all" | "business" | "customer" | "inactive" | "admin";

type PendingConfirm =
  | { kind: "delete_announcement"; announcement: AnnouncementRow }
  | { kind: "remove_role"; account: AccountRow };

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unitIndex = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** unitIndex;
  return `${value >= 10 || unitIndex === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unitIndex]}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSupabaseError(error: {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}): string {
  return getFriendlyErrorMessage(
    error,
    "The announcement could not be sent. Please try again.",
    "Admin announcement",
  );
}

function getInitials(name: string | null, role: AccountRow["role"]): string {
  const source = (name || role).trim();
  if (!source) return "?";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function getRoleMeta(account: AccountRow): {
  label: string;
  statusLabel: string;
  dotColor: string;
  textColor: string;
} {
  if (account.role === "admin") {
    return {
      label: "Admin",
      statusLabel: "Platform",
      dotColor: "bg-blue-600 dark:bg-blue-400",
      textColor: "text-blue-700 dark:text-blue-300",
    };
  }
  if (account.role === "user") {
    return account.hasBusiness
      ? {
          label: "Business",
          statusLabel: "Active",
          dotColor: "bg-green-600 dark:bg-green-400",
          textColor: "text-green-700 dark:text-green-400",
        }
      : {
          label: "Business",
          statusLabel: "No business",
          dotColor: "bg-amber-500",
          textColor: "text-amber-700 dark:text-amber-400",
        };
  }
  return {
    label: "Customer",
    statusLabel: "Member",
    dotColor: "bg-slate-400 dark:bg-slate-500",
    textColor: "text-slate-600 dark:text-slate-400",
  };
}

export default function AdminPage() {
  const router = useRouter();
  const { theme, setTheme } = useApp();
  const [supabase] = useState(() => createClient());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [projects, setProjects] = useState<AnalyticsProject[]>([]);
  const [queueActivity, setQueueActivity] = useState<AnalyticsQueueRow[]>([]);
  const [totalQueuesServed, setTotalQueuesServed] = useState<number | null>(null);
  const [totalQueuesJoined, setTotalQueuesJoined] = useState<number | null>(null);
  const [analyticsWarning, setAnalyticsWarning] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [databaseUsage, setDatabaseUsage] = useState<DatabaseUsage | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [filter, setFilter] = useState<AccountFilter>("all");

  const [draft, setDraft] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [deletingAnnouncementId, setDeletingAnnouncementId] = useState<string | null>(null);
  const [removingRoleId, setRemovingRoleId] = useState<string | null>(null);

  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const loadAdminData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const { data: authData, error: authError } =
          await supabase.auth.getUser();
        if (authError || !authData.user) {
          router.replace("/register");
          return;
        }

        const { data: adminRole, error: adminRoleError } = await supabase
          .from("roles")
          .select("role")
          .eq("user_id", authData.user.id)
          .maybeSingle();
        if (adminRoleError) throw adminRoleError;
        if (adminRole?.role !== "admin") {
          router.replace("/register");
          return;
        }

        const { data: roleRows, error: rolesError } = await supabase
          .from("roles")
          .select("id,user_id,role,user_name,photo,phone_number,created_at")
          .order("created_at", { ascending: false });
        if (rolesError) throw rolesError;

        const thirtyDaysAgoIso = new Date(
          Date.now() - 30 * 24 * 60 * 60 * 1000,
        ).toISOString();

        const [
          projectsResult,
          announcementsResult,
          usageResult,
          queuesRecentResult,
          servedCountResult,
          joinedCountResult,
        ] = await Promise.all([
          supabase.from("project").select("id,user_id,category"),
          supabase
            .from("admin_message")
            .select("id,content,created_at")
            .order("created_at", { ascending: false })
            .limit(50),
          (() => {
            const configuredLimit = Number(
              process.env.NEXT_PUBLIC_SUPABASE_DB_LIMIT_BYTES,
            );
            const limitBytes =
              Number.isFinite(configuredLimit) && configuredLimit > 0
                ? configuredLimit
                : 500 * 1024 * 1024;
            return supabase
              .rpc("get_admin_database_usage", { p_limit_bytes: limitBytes })
              .then((res) => ({ ...res, limitBytes }));
          })(),
          supabase
            .from("service_queues")
            .select("project_id,served,cancelled,created_at,served_at")
            .gte("created_at", thirtyDaysAgoIso)
            .order("created_at", { ascending: false })
            .limit(5000),
          supabase
            .from("service_queues")
            .select("id", { count: "exact", head: true })
            .eq("served", true),
          supabase
            .from("service_queues")
            .select("id", { count: "exact", head: true }),
        ]);

        if (projectsResult.error) throw projectsResult.error;
        if (announcementsResult.error) throw announcementsResult.error;

        const allProjects = (projectsResult.data ?? []).map((project) => ({
          id: project.id,
          user_id: project.user_id,
          category: project.category ?? null,
        }));
        setProjects(allProjects);

        const queueErrors: string[] = [];
        if (queuesRecentResult.error) {
          console.error("Could not load queue analytics:", queuesRecentResult.error);
          queueErrors.push("recent queue activity");
          setQueueActivity([]);
        } else {
          setQueueActivity(
            (queuesRecentResult.data ?? []).map((row) => ({
              project_id: row.project_id,
              served: Boolean(row.served),
              cancelled: Boolean(row.cancelled),
              created_at: row.created_at,
              served_at: row.served_at ?? null,
            })),
          );
        }

        if (servedCountResult.error) {
          console.error("Could not count served queues:", servedCountResult.error);
          queueErrors.push("served totals");
          setTotalQueuesServed(null);
        } else {
          setTotalQueuesServed(servedCountResult.count ?? 0);
        }

        if (joinedCountResult.error) {
          console.error("Could not count joined queues:", joinedCountResult.error);
          setTotalQueuesJoined(null);
        } else {
          setTotalQueuesJoined(joinedCountResult.count ?? 0);
        }

        setAnalyticsWarning(
          queueErrors.length > 0
            ? `Some queue metrics (${queueErrors.join(" and ")}) could not be loaded with the current permissions.`
            : null,
        );

        const businessUserIds = (roleRows ?? [])
          .filter((row) => row.role === "user")
          .map((row) => row.user_id);
        const businessUserSet = new Set(businessUserIds);
        const businessIds = new Set(
          allProjects
            .map((project) => project.user_id)
            .filter(
              (userId): userId is string =>
                Boolean(userId) && businessUserSet.has(userId),
            ),
        );

        setAccounts(
          (roleRows ?? []).map((row) => ({
            id: row.id,
            user_id: row.user_id,
            role: row.role,
            user_name: row.user_name,
            photo: row.photo,
            phone_number: row.phone_number,
            created_at: row.created_at,
            hasBusiness: row.role !== "user" || businessIds.has(row.user_id),
          })),
        );

        setAnnouncements(
          (announcementsResult.data ?? []).map((row) => ({
            id: row.id,
            content: row.content,
            created_at: row.created_at,
          })),
        );

        if (usageResult.error) {
          console.error("Could not load database usage:", usageResult.error);
        } else if (
          usageResult.data &&
          typeof usageResult.data === "object" &&
          "used_bytes" in usageResult.data
        ) {
          const usedBytes = Number(usageResult.data.used_bytes);
          const returnedLimit = Number(usageResult.data.limit_bytes);
          if (Number.isFinite(usedBytes) && usedBytes >= 0) {
            const resolvedLimit =
              Number.isFinite(returnedLimit) && returnedLimit > 0
                ? returnedLimit
                : usageResult.limitBytes;
            setDatabaseUsage({
              usedBytes,
              limitBytes: resolvedLimit,
              freeBytes: Math.max(resolvedLimit - usedBytes, 0),
            });
          }
        }
      } catch (loadError) {
        setStatus({
          type: "error",
          message:
            loadError instanceof Error
              ? loadError.message
              : "Could not load platform accounts.",
        });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router, supabase],
  );

  useEffect(() => {
    void Promise.resolve().then(() => {
      void loadAdminData(false);
    });
  }, [loadAdminData]);

  useEffect(() => {
    if (!dialogOpen && !pendingConfirm) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (pendingConfirm && !confirmBusy) {
        setPendingConfirm(null);
      } else if (dialogOpen && !sending) {
        setDialogOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmBusy, dialogOpen, pendingConfirm, sending]);

  const sendAnnouncement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;

    setSending(true);
    setStatus(null);
    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();
      if (authError) throw authError;
      if (!authData.user) throw new Error("Please sign in first.");

      const { data: sentMessage, error: insertError } = await supabase
        .from("admin_message")
        .insert({
          sender_id: authData.user.id,
          content,
          attachments: [],
          conversation_id: null,
        })
        .select("id,content,created_at")
        .single();
      if (insertError) {
        throw new Error(formatSupabaseError(insertError));
      }

      setDraft("");
      setDialogOpen(false);
      if (sentMessage) {
        setAnnouncements((current) => [sentMessage, ...current]);
      }
      triggerPushNotification({
        action: "admin_announcement",
        content,
        adminMessageId: sentMessage?.id ?? null,
      });
      setStatus({
        type: "success",
        message: "Announcement sent to all business users.",
      });
    } catch (sendError) {
      setStatus({
        type: "error",
        message: getFriendlyErrorMessage(
          sendError,
          "The announcement could not be sent. Please try again.",
          "Admin send announcement",
        ),
      });
    } finally {
      setSending(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    setStatus(null);

    try {
      if (pendingConfirm.kind === "delete_announcement") {
        const { announcement } = pendingConfirm;
        setDeletingAnnouncementId(announcement.id);

        const { error: recipientError } = await supabase
          .from("user_messages")
          .delete()
          .eq("admin_message_id", announcement.id);
        if (recipientError) throw recipientError;

        const { error: announcementError } = await supabase
          .from("admin_message")
          .delete()
          .eq("id", announcement.id);
        if (announcementError) throw announcementError;

        setAnnouncements((current) =>
          current.filter((row) => row.id !== announcement.id),
        );
        setStatus({ type: "success", message: "Announcement deleted." });
      } else {
        const { account } = pendingConfirm;
        if (account.role !== "user") return;
        setRemovingRoleId(account.id);

        const { error } = await supabase
          .from("roles")
          .delete()
          .eq("id", account.id);
        if (error) throw error;

        setAccounts((current) =>
          current.filter((row) => row.id !== account.id),
        );
        setStatus({
          type: "success",
          message: "Inactive business role removed.",
        });
      }
      setPendingConfirm(null);
    } catch (actionError) {
      setStatus({
        type: "error",
        message: getFriendlyErrorMessage(
          actionError,
          "That action could not be completed. Please try again.",
          "Admin action",
        ),
      });
    } finally {
      setConfirmBusy(false);
      setDeletingAnnouncementId(null);
      setRemovingRoleId(null);
    }
  };

  const toggleTheme = () => {
    const isCurrentlyDark =
      theme === "dark" ||
      (theme === "system" &&
        typeof document !== "undefined" &&
        document.documentElement.classList.contains("dark"));
    setTheme(isCurrentlyDark ? "light" : "dark");
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/register");
  };

  const counts = useMemo(() => {
    let business = 0;
    let activeBusiness = 0;
    let inactive = 0;
    let customer = 0;
    let admin = 0;

    for (const account of accounts) {
      if (account.role === "user") {
        business += 1;
        if (account.hasBusiness) activeBusiness += 1;
        else inactive += 1;
      } else if (account.role === "customer") {
        customer += 1;
      } else if (account.role === "admin") {
        admin += 1;
      }
    }

    return {
      all: accounts.length,
      business,
      activeBusiness,
      inactive,
      customer,
      admin,
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((account) => {
      if (filter === "business" && account.role !== "user") return false;
      if (filter === "customer" && account.role !== "customer") return false;
      if (filter === "admin" && account.role !== "admin") return false;
      if (
        filter === "inactive" &&
        !(account.role === "user" && !account.hasBusiness)
      ) {
        return false;
      }

      if (!q) return true;
      return (
        (account.user_name ?? "").toLowerCase().includes(q) ||
        (account.phone_number ?? "").toLowerCase().includes(q) ||
        account.user_id.toLowerCase().includes(q) ||
        account.role.toLowerCase().includes(q)
      );
    });
  }, [accounts, filter, searchQuery]);

  const usagePercent = databaseUsage
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round((databaseUsage.usedBytes / databaseUsage.limitBytes) * 100),
        ),
      )
    : 0;

  const usageBarColor =
    usagePercent >= 85
      ? "bg-red-600"
      : usagePercent >= 65
        ? "bg-amber-500"
        : "bg-blue-600";

  const filterTabs: { id: AccountFilter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "business", label: "Business", count: counts.business },
    { id: "customer", label: "Customers", count: counts.customer },
    { id: "inactive", label: "Inactive", count: counts.inactive },
    { id: "admin", label: "Admin", count: counts.admin },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#F8FAFC] text-slate-900 dark:bg-[#0B1220] dark:text-[#F8FAFC]">
      {/* Sticky top bar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-[#253247] dark:bg-[#0B1220]/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-1 dark:border-[#253247]">
              <Image
                src="/logo.png"
                alt="Buzaid"
                width={32}
                height={32}
                className="h-full w-full object-contain"
                priority
              />
            </div>
            <div className="flex min-w-0 items-baseline gap-2">
              <span className="whitespace-nowrap text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Buzaid
              </span>
              <span
                className="hidden text-slate-300 dark:text-slate-600 sm:inline"
                aria-hidden="true"
              >
                /
              </span>
              <span className="hidden truncate text-sm font-medium text-slate-500 dark:text-slate-400 sm:inline">
                Admin
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark theme"
              title="Toggle theme"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300 dark:hover:bg-[#172A46] dark:hover:text-white"
            >
              <Sun size={16} className="hidden dark:block" aria-hidden="true" />
              <Moon size={16} className="block dark:hidden" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => void loadAdminData(true)}
              disabled={refreshing || loading}
              aria-label="Refresh dashboard data"
              title="Refresh data"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300 dark:hover:bg-[#172A46] dark:hover:text-white"
            >
              <RefreshCw
                size={15}
                className={refreshing ? "animate-spin" : ""}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => {
                setStatus(null);
                setDialogOpen(true);
              }}
              className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-blue-600 px-3.5 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220]"
            >
              <Megaphone size={15} aria-hidden="true" />
              <span className="hidden sm:inline">Announcement</span>
              <span className="sm:hidden">Post</span>
            </button>

            <button
              type="button"
              onClick={() => void signOut()}
              aria-label="Sign out"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 hover:text-slate-900 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46] dark:hover:text-white"
            >
              <LogOut size={15} aria-hidden="true" />
              <span className="hidden md:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {/* Page title */}
        <div className="mb-6 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-[28px]">
              Platform overview
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Monitor accounts, storage capacity, and broadcast announcements to
              business owners.
            </p>
          </div>
          {!loading && (
            <p className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
              {counts.all} total accounts · {announcements.length} announcements
            </p>
          )}
        </div>

        {/* Status alert */}
        {status && (
          <div
            role={status.type === "error" ? "alert" : "status"}
            className={`mb-6 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
              status.type === "error"
                ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
                : "border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-300"
            }`}
          >
            {status.type === "error" ? (
              <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <p className="min-w-0 flex-1 break-words">{status.message}</p>
            <button
              type="button"
              onClick={() => setStatus(null)}
              aria-label="Dismiss message"
              className="rounded-md p-0.5 opacity-70 transition hover:opacity-100"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        )}

        {/* KPI summary row */}
        <section
          aria-label="Platform metrics"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {/* Business users */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Business users
              </p>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Store size={17} aria-hidden="true" />
              </span>
            </div>
            {loading ? (
              <div className="mt-3 h-8 w-20 animate-pulse rounded-lg bg-slate-200/80 dark:bg-[#253247]" />
            ) : (
              <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
                {counts.business}
              </p>
            )}
            <p className="mt-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {loading
                ? "Loading breakdown..."
                : `${counts.activeBusiness} active · ${counts.inactive} without business`}
            </p>
          </div>

          {/* Customers */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Customers
              </p>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-[#172A46] dark:text-slate-300">
                <Users size={17} aria-hidden="true" />
              </span>
            </div>
            {loading ? (
              <div className="mt-3 h-8 w-20 animate-pulse rounded-lg bg-slate-200/80 dark:bg-[#253247]" />
            ) : (
              <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
                {counts.customer}
              </p>
            )}
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Registered customer accounts
            </p>
          </div>

          {/* Inactive businesses */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Inactive businesses
              </p>
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                  counts.inactive > 0
                    ? "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
                    : "bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-400"
                }`}
              >
                <UserX size={17} aria-hidden="true" />
              </span>
            </div>
            {loading ? (
              <div className="mt-3 h-8 w-16 animate-pulse rounded-lg bg-slate-200/80 dark:bg-[#253247]" />
            ) : (
              <p className="mt-2 text-3xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
                {counts.inactive}
              </p>
            )}
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {loading
                ? "Checking roles..."
                : counts.inactive > 0
                  ? "Roles without an active business"
                  : "All business roles have a listing"}
            </p>
          </div>

          {/* Database storage */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Database storage
              </p>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Database size={17} aria-hidden="true" />
              </span>
            </div>
            {loading ? (
              <div className="mt-3 h-8 w-28 animate-pulse rounded-lg bg-slate-200/80 dark:bg-[#253247]" />
            ) : databaseUsage ? (
              <>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <p className="text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
                    {formatBytes(databaseUsage.usedBytes)}
                  </p>
                  <span className="text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                    {usagePercent}%
                  </span>
                </div>
                <div
                  className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#0B1220]"
                  role="progressbar"
                  aria-valuenow={usagePercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Database storage used"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${usageBarColor}`}
                    style={{ width: `${Math.max(usagePercent, 2)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {formatBytes(databaseUsage.freeBytes)} left of{" "}
                  {formatBytes(databaseUsage.limitBytes)}
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-xl font-semibold text-slate-500 dark:text-slate-400">
                  Unavailable
                </p>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  Storage metrics could not be read
                </p>
              </>
            )}
          </div>
        </section>

        {/* Platform Growth Analytics */}
        <PlatformGrowthAnalytics
          accounts={accounts}
          projects={projects}
          queues={queueActivity}
          totalQueuesServed={totalQueuesServed}
          totalQueuesJoined={totalQueuesJoined}
          analyticsWarning={analyticsWarning}
          loading={loading}
        />

        {/* GERMINI 7-Key Pool Health (Admin only — never exposes secret key values) */}
        <div className="mt-6">
          <GerminiPoolMonitor />
        </div>

        {/* Main 2-column workspace */}
        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:items-start">
          {/* Accounts directory */}
          <section
            aria-labelledby="accounts-heading"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <div className="border-b border-slate-100 p-4 dark:border-[#253247] sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2
                    id="accounts-heading"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    Accounts
                  </h2>
                  <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                    Showing {filteredAccounts.length} of {accounts.length} accounts
                  </p>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search
                    size={15}
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search name, phone, ID..."
                    aria-label="Search accounts"
                    className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/15 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Segmented filter tabs */}
              <div
                role="tablist"
                aria-label="Filter accounts by role"
                className="mt-4 flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1 scrollbar-hide dark:bg-[#0B1220]"
              >
                {filterTabs.map((tab) => {
                  const isActive = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setFilter(tab.id)}
                      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        isActive
                          ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                          : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`tabular-nums ${
                          isActive
                            ? "text-blue-600 dark:text-blue-400"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        {loading ? "–" : tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {loading ? (
              <div className="divide-y divide-slate-100 dark:divide-[#253247]/70">
                {[0, 1, 2, 3, 4].map((skeleton) => (
                  <div
                    key={skeleton}
                    className="flex items-center gap-3.5 px-5 py-4"
                  >
                    <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-slate-200/80 dark:bg-[#253247]" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
                      <div className="h-3 w-48 animate-pulse rounded bg-slate-100 dark:bg-[#172A46]" />
                    </div>
                    <div className="h-3 w-16 animate-pulse rounded bg-slate-100 dark:bg-[#172A46]" />
                  </div>
                ))}
              </div>
            ) : filteredAccounts.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No matching accounts
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {searchQuery.trim() || filter !== "all"
                    ? "Try clearing your search or switching the role filter."
                    : "Accounts will appear here once users register."}
                </p>
                {(searchQuery.trim() || filter !== "all") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setFilter("all");
                    }}
                    className="mt-4 inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            ) : (
              <div className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto dark:divide-[#253247]/70">
                {filteredAccounts.map((account) => {
                  const meta = getRoleMeta(account);
                  const isRemoving = removingRoleId === account.id;

                  return (
                    <div
                      key={account.id}
                      className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-slate-50/80 dark:hover:bg-[#172A46]/45 sm:px-5"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-xs font-bold text-slate-600 dark:bg-[#172A46] dark:text-slate-200">
                        {account.photo ? (
                          <img
                            src={account.photo}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          getInitials(account.user_name, account.role)
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {account.user_name || "Unnamed account"}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="max-w-[200px] truncate tabular-nums">
                            {account.phone_number ||
                              `${account.user_id.slice(0, 8)}…${account.user_id.slice(-4)}`}
                          </span>
                          <span aria-hidden="true" className="hidden sm:inline">
                            ·
                          </span>
                          <span className="hidden tabular-nums sm:inline">
                            Joined {formatDate(account.created_at)}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="text-right">
                          <p
                            className={`text-xs font-semibold ${meta.textColor}`}
                          >
                            {meta.label}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {meta.statusLabel}
                          </p>
                        </div>

                        {account.role === "user" && !account.hasBusiness ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingConfirm({
                                kind: "remove_role",
                                account,
                              })
                            }
                            disabled={isRemoving}
                            aria-label={`Remove business role from ${account.user_name || "account"}`}
                            title="Remove inactive business role"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                          >
                            {isRemoving ? (
                              <LoaderCircle
                                size={15}
                                className="animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Trash2 size={15} aria-hidden="true" />
                            )}
                          </button>
                        ) : (
                          <span className="w-8" aria-hidden="true" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Announcements panel */}
          <section
            aria-labelledby="announcements-heading"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-4 dark:border-[#253247] sm:p-5">
              <div className="min-w-0">
                <h2
                  id="announcements-heading"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Announcements
                </h2>
                <p className="mt-0.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {loading
                    ? "Loading..."
                    : `${announcements.length} sent to business owners`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStatus(null);
                  setDialogOpen(true);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
              >
                <Megaphone size={13} aria-hidden="true" />
                New
              </button>
            </div>

            {loading ? (
              <div className="divide-y divide-slate-100 dark:divide-[#253247]/70">
                {[0, 1, 2].map((skeleton) => (
                  <div key={skeleton} className="space-y-2 p-5">
                    <div className="h-3.5 w-full animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
                    <div className="h-3.5 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-[#172A46]" />
                    <div className="h-3 w-28 animate-pulse rounded bg-slate-100 dark:bg-[#172A46]" />
                  </div>
                ))}
              </div>
            ) : announcements.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                  <Megaphone size={19} aria-hidden="true" />
                </div>
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No announcements yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Send updates, maintenance notices, or tips directly to all
                  business owners.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatus(null);
                    setDialogOpen(true);
                  }}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-700"
                >
                  <Send size={13} aria-hidden="true" />
                  Send first announcement
                </button>
              </div>
            ) : (
              <div className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto dark:divide-[#253247]/70">
                {announcements.map((announcement) => {
                  const isDeleting = deletingAnnouncementId === announcement.id;
                  return (
                    <article
                      key={announcement.id}
                      className="flex items-start gap-3 px-4 py-4 transition-colors hover:bg-slate-50/80 dark:hover:bg-[#172A46]/45 sm:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                          {announcement.content}
                        </p>
                        <p className="mt-1.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateTime(announcement.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingConfirm({
                            kind: "delete_announcement",
                            announcement,
                          })
                        }
                        disabled={isDeleting}
                        aria-label="Delete announcement"
                        title="Delete announcement"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:text-slate-500 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                      >
                        {isDeleting ? (
                          <LoaderCircle
                            size={15}
                            className="animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 size={15} aria-hidden="true" />
                        )}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Send announcement dialog */}
      {dialogOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !sending) {
              setDialogOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 dark:border-[#253247]">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
                <Megaphone size={18} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="announcement-title"
                  className="text-base font-bold text-slate-900 dark:text-white"
                >
                  Send announcement
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Delivered to all {counts.business} business accounts with a push
                  notification.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close announcement dialog"
                disabled={sending}
                onClick={() => setDialogOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-[#172A46] dark:hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <form onSubmit={sendAnnouncement} className="p-5">
              <label
                htmlFor="admin-announcement-text"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Message
              </label>
              <textarea
                id="admin-announcement-text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={4000}
                rows={5}
                autoFocus
                placeholder="Write a clear update for business owners..."
                className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-500"
              />
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-xs tabular-nums text-slate-400 dark:text-slate-500">
                  {draft.length} / 4,000
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setDialogOpen(false)}
                    className="h-10 rounded-xl px-4 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-[#172A46]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!draft.trim() || sending}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sending ? (
                      <LoaderCircle
                        size={15}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Send size={15} aria-hidden="true" />
                    )}
                    {sending ? "Sending..." : "Send"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Confirm destructive action dialog */}
      {pendingConfirm && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !confirmBusy) {
              setPendingConfirm(null);
            }
          }}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-action-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
          >
            <h2
              id="confirm-action-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {pendingConfirm.kind === "delete_announcement"
                ? "Delete announcement?"
                : "Remove business role?"}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              {pendingConfirm.kind === "delete_announcement"
                ? "This announcement will be removed for all recipients and cannot be undone."
                : `This will remove the inactive business role from ${pendingConfirm.account.user_name || "this account"}.`}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                className="h-9 rounded-xl px-3.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-[#172A46]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void executeConfirmedAction()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                {confirmBusy && (
                  <LoaderCircle
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                {pendingConfirm.kind === "delete_announcement"
                  ? "Delete"
                  : "Remove"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
