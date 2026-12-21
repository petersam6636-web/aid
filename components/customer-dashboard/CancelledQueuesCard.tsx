"use client";

import { useState } from "react";
import { Ban } from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { CancelledQueueHistoryItem } from "./types";

type Props = {
  history: CancelledQueueHistoryItem[];
};

function formatCancelledAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function CancelledQueuesCard({ history }: Props) {
  const [showAllHistory, setShowAllHistory] = useState(false);
  const visibleHistory = showAllHistory ? history : history.slice(0, 2);

  return (
    <DashboardCard
      title="Cancelled queues"
      description="Customers who left your queue"
      icon={<Ban size={19} />}
    >
      {history.length === 0 ? (
        <p className="flex min-h-[150px] items-center justify-center text-center text-xs text-slate-400">
          No cancelled queues yet.
        </p>
      ) : (
        <>
          <div
            aria-label="Recently cancelled queues"
            className={`space-y-1.5 overflow-y-auto ${
              showAllHistory ? "max-h-40" : "max-h-28"
            }`}
          >
            {visibleHistory.map((item) => (
              <article
                key={item.id}
                className="rounded-xl border border-rose-100 bg-rose-50/60 px-3 py-2 dark:border-rose-500/20 dark:bg-rose-500/5"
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
                  Cancelled {formatCancelledAt(item.cancelledAt)}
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
    </DashboardCard>
  );
}
