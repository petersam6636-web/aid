
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Info,
  XCircle,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { CustomerActivityItem } from "./types";

type Props = {
  activities: CustomerActivityItem[];
};

const statusStyles = {
  success: {
    color: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400",
    icon: CheckCircle2,
  },
  pending: {
    color: "bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-400",
    icon: Clock3,
  },
  cancelled: {
    color: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-400",
    icon: XCircle,
  },
  info: {
    color: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400",
    icon: Info,
  },
};

export default function CustomerActivityCard({
  activities,
}: Props) {
  return (
    <DashboardCard
      title="Recent activity"
      description="Your latest activities on Buz|Aid"
      icon={<Activity size={19} />}
      action={
        <Link
          href="/my-activity"
          aria-label="View all activity"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
        >
          <ArrowRight size={17} />
        </Link>
      }
    >
      {activities.length === 0 ? (
        <div className="flex min-h-[190px] flex-col items-center justify-center text-center">
          <CalendarDays
            size={29}
            className="text-slate-300 dark:text-slate-600"
          />

          <p className="mt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
            Nothing to show yet
          </p>

          <p className="mt-1 text-[11px] text-slate-400">
            Your recent activities will appear here.
          </p>
        </div>
      ) : (
        <div className="relative space-y-4">
          {activities.slice(0, 5).map((activity, index) => {
            const status = statusStyles[activity.status ?? "info"];
            const StatusIcon = status.icon;

            return (
              <div
                key={activity.id}
                className="relative flex gap-3"
              >
                {index !== Math.min(activities.length, 5) - 1 && (
                  <div className="absolute left-[17px] top-9 h-7 w-px bg-slate-200 dark:bg-slate-700" />
                )}

                <div
                  className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${status.color}`}
                >
                  <StatusIcon size={16} />
                </div>

                <div className="min-w-0 flex-1 pb-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {activity.title}
                  </p>

                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {activity.description}
                  </p>

                  <p className="mt-1.5 text-[10px] text-slate-400">
                    {new Date(activity.createdAt).toLocaleString(
                      "en-GH",
                      {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                      }
                    )}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </DashboardCard>
  );
}