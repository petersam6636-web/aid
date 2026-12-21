"use client";

import { useState } from "react";
import { Ban, History } from "lucide-react";

import DashboardCard from "./DashboardCard";
import QueueHistoryDialog from "./QueueHistoryDialog";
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
  const visibleHistory = history.slice(0, 3);

  return (
    <>
      <DashboardCard
        title="Cancelled queues"
        description="Customers who left your queue"
        icon={<Ban size={19} />}
        action={
          history.length > 0 ? (
            <button
              type="button"
              onClick={() => setShowAllHistory(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <History size={13} />
            </button>
          ) : undefined
        }
      >
        {history.length === 0 ? (
          <p className="flex min-h-20 items-center justify-center text-center text-xs text-slate-400">
            No cancelled queues yet.
          </p>
        ) : (
          <div aria-label="Recently cancelled queues" className="space-y-1.5">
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
        )}
      </DashboardCard>
      {showAllHistory && (
        <QueueHistoryDialog
          title="Cancelled queues"
          description={`${history.length} cancelled queue entries`}
          onClose={() => setShowAllHistory(false)}
        >
          {history.map((item) => (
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
        </QueueHistoryDialog>
      )}
    </>
  );
}
