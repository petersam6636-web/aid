
import Link from "next/link";
import {
  ArrowUpRight,
  Clock3,
  Ticket,
} from "lucide-react";

import DashboardCard from "./DashboardCard";

type Props = {
  count: number;
  isBusinessOwner?: boolean;
};

export default function ActiveQueuesCard({
  count,
  isBusinessOwner = false,
}: Props) {
  return (
    <DashboardCard
      title="Active queues"
      description="Queues currently in progress"
      icon={<Clock3 size={19} />}
    >
      <div className="flex min-h-[155px] flex-col justify-between">
        <div>
          <div className="flex items-end gap-2">
            <h3 className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              {count.toLocaleString()}
            </h3>

            <span className="mb-1.5 rounded-full bg-blue-50 px-2 py-1 text-[10px] font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              Active
            </span>
          </div>

          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Your unfinished service queues.
          </p>
        </div>

        <Link
          href={isBusinessOwner ? "/user/queue" : "/my-queues"}
          className="mt-5 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-blue-500/10 dark:hover:text-blue-300"
        >
          <span className="flex items-center gap-2">
            <Ticket size={15} />
            Manage queues
          </span>

          <ArrowUpRight size={16} />
        </Link>
      </div>
    </DashboardCard>
  );
}