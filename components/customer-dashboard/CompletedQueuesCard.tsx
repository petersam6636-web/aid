
import Link from "next/link";
import {
  ArrowUpRight,
  CheckCircle2,
  History,
} from "lucide-react";

import DashboardCard from "./DashboardCard";

type Props = {
  count: number;
  isBusinessOwner?: boolean;
};

export default function CompletedQueuesCard({
  count,
  isBusinessOwner = false,
}: Props) {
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