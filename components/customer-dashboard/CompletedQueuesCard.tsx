
"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  History,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { ServedQueueHistoryItem } from "./types";

type Props = {
  count: number;
  isBusinessOwner?: boolean;
  history?: ServedQueueHistoryItem[];
};

function formatServedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function CompletedQueuesCard({
  count,
  isBusinessOwner = false,
  history = [],
}: Props) {
  const [showAllHistory, setShowAllHistory] = useState(false);
  const visibleHistory = showAllHistory ? history : history.slice(0, 2);

  return (
    <DashboardCard
      title="Completed queues"
      description="Services successfully completed"
      icon={<CheckCircle2 size={19} />}
    >
      <div className="flex min-h-[155px] flex-col justify-between">
        <div>
          <div className="flex items-end gap-2">
            <h3 className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {count.toLocaleString()}
            </h3>

            <span className="mb-1.5 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
              Served
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Your successfully served queue history.
          </p>
        </div>

        {isBusinessOwner && history.length > 0 && (
          <>
            <div
              aria-label="Recently served queue history"
              className={`mt-3 space-y-1.5 overflow-y-auto ${
                showAllHistory ? "max-h-40" : "max-h-28"
              }`}
            >
              {visibleHistory.map((item) => (
                <article
                  key={item.id}
                  className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2 dark:border-emerald-500/20 dark:bg-emerald-500/5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 truncate text-xs font-semibold text-slate-900 dark:text-white">
                      {item.customerName}
                    </p>
                    <p className="shrink-0 font-mono text-xs font-bold tracking-wider text-slate-700 dark:text-slate-200">
                      {item.queueCode}
                    </p>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-slate-600 dark:text-slate-300">
                    {item.serviceName}
                  </p>
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                    Served {formatServedAt(item.servedAt)} · PIN verified
                  </p>
                </article>
              ))}
            </div>
            {history.length > 2 && (
              <div className="mt-2 flex justify-center">
                <button
                  type="button"
                  aria-expanded={showAllHistory}
                  onClick={() => setShowAllHistory((current) => !current)}
                  className="min-h-8 rounded-lg px-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                >
                  {showAllHistory ? "Show less" : `View all (${history.length})`}
                </button>
              </div>
            )}
          </>
        )}

        <Link
          href={isBusinessOwner ? "/user/queue" : "/my-queues?status=served"}
          aria-label={isBusinessOwner ? "Return to the business queue" : undefined}
          className="mt-5 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-emerald-50 hover:text-emerald-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-300"
        >
          <span className="flex items-center gap-2">
            <History size={15} />
            {isBusinessOwner ? "Queue overview" : "View history"}
          </span>

          <ArrowUpRight size={16} />
        </Link>
      </div>
    </DashboardCard>
  );
}