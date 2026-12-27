"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { ArrowUpRight, Clock3, Phone, UserRound, Users } from "lucide-react";

import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import { createClient } from "@/lib/supabase/client";
import { getProfileInitials } from "@/lib/profile/validation";
import { formatQueueCustomers } from "@/lib/queue/format-customers";

const rankStyles = [
  "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  "bg-slate-200 text-slate-700 dark:bg-slate-600/40 dark:text-slate-200",
  "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300",
];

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

export default function SharedQueueCustomers({
  projectId,
}: {
  projectId: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const {
    people,
    customers,
    services,
    loadPeople,
    loadCustomers,
    loadServices,
  } = useUserWorkspace();

  useEffect(() => {
    void Promise.all([loadPeople(), loadCustomers(), loadServices()]);

    let active = true;
    let refreshTimer: number | null = null;

    const scheduleRefresh = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        if (!active) return;
        void loadPeople(true).then(() =>
          Promise.all([loadCustomers(true), loadServices(true)]),
        );
      }, 150);
    };

    const channel = supabase
      .channel(`shared-queue-settings-${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "service_queues",
          filter: `project_id=eq.${projectId}`,
        },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "services",
          filter: `project_id=eq.${projectId}`,
        },
        scheduleRefresh,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "roles",
        },
        scheduleRefresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && active) {
          scheduleRefresh();
        }
      });

    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [loadCustomers, loadPeople, loadServices, projectId, supabase]);

  const queueCustomers = useMemo(
    () =>
      formatQueueCustomers({
        people: people.data,
        customers: customers.data,
        services: services.data,
      }).filter((customer) => !customer.served),
    [customers.data, people.data, services.data],
  );

  const isLoading = [people.status, customers.status, services.status].some(
    (status) => status === "idle" || status === "loading",
  );
  const error = people.error ?? customers.error ?? services.error;

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-[#253247] dark:bg-[#0B1220]/70">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Users size={15} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
            Customers in this queue
            {!isLoading && !error && (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                {queueCustomers.length}
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Live list matching your current queue dashboard.
          </p>
        </div>

        <Link
          href="/user/queue"
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-500/10"
        >
          Open queue
          <ArrowUpRight size={13} aria-hidden="true" />
        </Link>
      </div>

      {isLoading ? (
        <div className="space-y-2.5" role="status" aria-label="Loading queue customers">
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="flex items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-2.5 dark:border-[#253247] dark:bg-[#111C2E]"
            >
              <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
              <span className="h-9 flex-1 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      ) : error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          Could not load customers: {error}
        </p>
      ) : queueCustomers.length === 0 ? (
        <div className="flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white/70 px-4 py-5 text-center dark:border-[#253247] dark:bg-[#111C2E]/40">
          <Users size={18} className="text-slate-400" aria-hidden="true" />
          <p className="mt-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            No customers waiting
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Customers who join via your shared link or walk-in queue will appear here live.
          </p>
        </div>
      ) : (
        <ol
          className="max-h-80 space-y-2 overflow-y-auto pr-0.5"
          aria-label="Live customers in your shared queue"
        >
          {queueCustomers.map((customer, index) => {
            const phoneHref = customer.phoneNumber?.replace(/[^\d+]/g, "");
            const statusClass =
              customer.status === "called"
                ? "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300";

            return (
              <li
                key={customer.id}
                className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200/70 bg-white p-2.5 transition-colors hover:border-blue-200 hover:bg-blue-50/40 dark:border-[#253247] dark:bg-[#111C2E] dark:hover:border-blue-500/30 dark:hover:bg-[#172A46]/60 sm:gap-3"
              >
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold ${
                    rankStyles[index] ??
                    "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                  }`}
                  aria-label={`Queue position ${index + 1}`}
                >
                  {index + 1}
                </span>

                <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {customer.photoUrl ? (
                    <Image
                      src={customer.photoUrl}
                      alt=""
                      width={36}
                      height={36}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    getProfileInitials(customer.customerName) || (
                      <UserRound size={16} aria-hidden="true" />
                    )
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                    <p className="max-w-full truncate text-xs font-bold text-slate-900 dark:text-white">
                      {customer.customerName}
                    </p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${statusClass}`}
                    >
                      {customer.status === "called" ? "Called" : "Waiting"}
                    </span>
                  </div>

                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {customer.serviceName}
                  </p>

                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock3 size={10} aria-hidden="true" />
                      Joined {formatJoinedAt(customer.joinedAt)}
                    </span>
                    {phoneHref && (
                      <a
                        href={`tel:${phoneHref}`}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
                        aria-label={`Call ${customer.customerName}`}
                      >
                        <Phone size={10} aria-hidden="true" />
                        {customer.phoneNumber}
                      </a>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
