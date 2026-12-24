"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Database,
  LoaderCircle,
  LogOut,
  Megaphone,
  Send,
  Store,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { triggerPushNotification } from "@/lib/notifications";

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

function formatSupabaseError(error: {
  message?: string;
  code?: string;
  details?: string;
  hint?: string;
}): string {
  const parts = [error.message?.trim()];
  if (error.code) parts.push(`Code: ${error.code}`);
  if (error.details?.trim()) parts.push(`Details: ${error.details.trim()}`);
  if (error.hint?.trim()) parts.push(`Hint: ${error.hint.trim()}`);
  return parts.filter(Boolean).join(" — ");
}

export default function AdminPage() {
  const router = useRouter();
  const [supabase] = useState(() => createClient());
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [draft, setDraft] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [deletingAnnouncementId, setDeletingAnnouncementId] = useState<string | null>(null);
  const [databaseUsage, setDatabaseUsage] = useState<DatabaseUsage | null>(null);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    void loadAdminData();
  }, []);

  const loadAdminData = async () => {
    setLoading(true);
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

      const businessUserIds = (roleRows ?? [])
        .filter((row) => row.role === "user")
        .map((row) => row.user_id);
      const { data: projects, error: projectsError } =
        businessUserIds.length > 0
          ? await supabase
              .from("project")
              .select("user_id")
              .in("user_id", businessUserIds)
          : { data: [], error: null };
      if (projectsError) throw projectsError;

      const businessIds = new Set(
        (projects ?? [])
          .map((project) => project.user_id)
          .filter((userId): userId is string => Boolean(userId)),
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
          hasBusiness:
            row.role !== "user" ||
            businessIds.has(row.user_id),
        })),
      );

      const { data: announcementRows, error: announcementsError } =
        await supabase
          .from("admin_message")
          .select("id,content,created_at")
          .order("created_at", { ascending: false })
          .limit(50);
      if (announcementsError) throw announcementsError;
      setAnnouncements(
        (announcementRows ?? []).map((row) => ({
          id: row.id,
          content: row.content,
          created_at: row.created_at,
        })),
      );

      const configuredLimit = Number(
        process.env.NEXT_PUBLIC_SUPABASE_DB_LIMIT_BYTES,
      );
      const limitBytes =
        Number.isFinite(configuredLimit) && configuredLimit > 0
          ? configuredLimit
          : 500 * 1024 * 1024;
      const { data: usageRows, error: usageError } = await supabase.rpc(
        "get_admin_database_usage",
        { p_limit_bytes: limitBytes },
      );
      if (usageError) {
        console.error("Could not load database usage:", usageError);
      } else if (
        usageRows &&
        typeof usageRows === "object" &&
        "used_bytes" in usageRows
      ) {
        const usedBytes = Number(usageRows.used_bytes);
        const returnedLimit = Number(usageRows.limit_bytes);
        if (Number.isFinite(usedBytes) && usedBytes >= 0) {
          const resolvedLimit =
            Number.isFinite(returnedLimit) && returnedLimit > 0
              ? returnedLimit
              : limitBytes;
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
    }
  };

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
        message:
          sendError instanceof Error
            ? sendError.message
            : "The announcement could not be sent.",
      });
    } finally {
      setSending(false);
    }
  };

  const deleteAnnouncement = async (announcement: AnnouncementRow) => {
    if (!window.confirm("Delete this announcement? It will be removed for recipients.")) {
      return;
    }

    setDeletingAnnouncementId(announcement.id);
    setStatus(null);
    try {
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
      setStatus({
        type: "success",
        message: "Announcement deleted.",
      });
    } catch (deleteError) {
      setStatus({
        type: "error",
        message:
          deleteError instanceof Error
            ? deleteError.message
            : "The announcement could not be deleted.",
      });
    } finally {
      setDeletingAnnouncementId(null);
    }
  };

  const removeRole = async (account: AccountRow) => {
    if (account.role !== "user") return;
    const confirmed = window.confirm(
      `Remove the business role from ${account.user_name || "this account"}?`,
    );
    if (!confirmed) return;

    const { error } = await supabase
      .from("roles")
      .delete()
      .eq("id", account.id);
    if (error) {
      setStatus({ type: "error", message: error.message });
      return;
    }
    setAccounts((current) =>
      current.filter((row) => row.id !== account.id),
    );
    setStatus({ type: "success", message: "Inactive business role removed." });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/register");
  };

  const businessUsers = accounts.filter((account) => account.role === "user");
  const customers = accounts.filter((account) => account.role === "customer");
  const inactiveUsers = businessUsers.filter((account) => !account.hasBusiness);

  return (
    <main className="min-h-[100dvh] bg-slate-50 px-4 py-6 text-slate-900 dark:bg-[#0B1220] dark:text-white sm:px-6">
      <div className="mx-auto max-w-7xl">
        <header className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-600 dark:text-blue-300">
              Buzaid Admin
            </p>
            <h1 className="mt-1 text-2xl font-bold">Platform overview</h1>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#253247]"
          >
            <LogOut size={16} />
            Sign out
          </button>
        </header>

        <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[
            {
              label: "Business users",
              value: businessUsers.length,
              icon: Store,
            },
            {
              label: "Customers",
              value: customers.length,
              icon: Users,
            },
            {
              label: "Inactive businesses",
              value: inactiveUsers.length,
              icon: LoaderCircle,
            },
            {
              label: "Database used",
              value: databaseUsage ? formatBytes(databaseUsage.usedBytes) : "Unavailable",
              icon: Database,
            },
            {
              label: "Database left",
              value: databaseUsage ? formatBytes(databaseUsage.freeBytes) : "Unavailable",
              icon: Database,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-[#111C2E]"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <card.icon size={21} />
              </span>
              <div>
                <p className="text-2xl font-bold">{loading ? "..." : card.value}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{card.label}</p>
              </div>
            </div>
          ))}
        </section>

        <div className="mt-6 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Accounts</h2>
          <button
            type="button"
            onClick={() => {
              setStatus(null);
              setDialogOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Megaphone size={16} />
            Announcement
          </button>
        </div>

        {status && (
          <p
            role={status.type === "error" ? "alert" : "status"}
            className={`mt-4 rounded-xl px-4 py-3 text-sm ${
              status.type === "error"
                ? "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-200"
                : "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"
            }`}
          >
            {status.type === "success" && <Check size={14} className="mr-1 inline" />}
            {status.message}
          </p>
        )}

        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Sent announcements</h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {announcements.length}
            </span>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
            {announcements.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No announcements sent yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-700">
                {announcements.map((announcement) => (
                  <article
                    key={announcement.id}
                    className="flex items-start gap-3 px-4 py-4"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                      <Megaphone size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="whitespace-pre-wrap break-words text-sm text-slate-800 dark:text-slate-100">
                        {announcement.content}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {new Date(announcement.created_at).toLocaleString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteAnnouncement(announcement)}
                      disabled={deletingAnnouncementId === announcement.id}
                      aria-label="Delete announcement"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-500/10"
                    >
                      {deletingAnnouncementId === announcement.id ? (
                        <LoaderCircle size={16} className="animate-spin" />
                      ) : (
                        <Trash2 size={16} />
                      )}
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-500 dark:text-slate-400">
              <LoaderCircle size={18} className="animate-spin" />
              Loading accounts...
            </div>
          ) : accounts.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
              No accounts found.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-700">
              {accounts.map((account) => (
                <div
                  key={account.id}
                  className="flex items-center gap-3 px-4 py-3.5"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 text-sm font-bold text-slate-600 dark:bg-[#253247] dark:text-slate-200">
                    {account.photo ? (
                      <img
                        src={account.photo}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (account.user_name || account.role).charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {account.user_name || "Unnamed account"}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {account.phone_number || account.user_id}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                      account.role === "user"
                        ? account.hasBusiness
                          ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                        : "bg-slate-100 text-slate-600 dark:bg-[#253247] dark:text-slate-300"
                    }`}
                  >
                    {account.role === "user" && !account.hasBusiness
                      ? "Inactive"
                      : account.role}
                  </span>
                  {account.role === "user" && !account.hasBusiness && (
                    <button
                      type="button"
                      onClick={() => void removeRole(account)}
                      aria-label={`Remove role from ${account.user_name || "account"}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {dialogOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialogOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-title"
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
          >
            <header className="flex items-center gap-3 border-b border-slate-100 p-4 dark:border-slate-700">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Megaphone size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="announcement-title" className="font-bold">
                  Send announcement
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Delivered to every business user
                </p>
              </div>
              <button
                type="button"
                aria-label="Close announcement"
                onClick={() => setDialogOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#253247]"
              >
                <X size={18} />
              </button>
            </header>
            <form onSubmit={sendAnnouncement} className="p-4">
              <textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={4000}
                rows={5}
                autoFocus
                placeholder="Write an announcement..."
                className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  className="min-h-10 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#253247]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!draft.trim() || sending}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {sending ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <Send size={15} />
                  )}
                  Send
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
