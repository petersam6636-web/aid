
import type { ReactNode } from "react";

type DashboardCardProps = {
  title: string;
  description?: string;
  icon: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
};

export default function DashboardCard({
  title,
  description,
  icon,
  action,
  children,
  className = "",
}: DashboardCardProps) {
  return (
    <section
      className={`h-full min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm shadow-slate-950/[0.025] transition-colors sm:rounded-3xl sm:p-4 lg:p-5 dark:border-slate-800 dark:bg-[#101827] ${className}`}
    >
      <div className="mb-3 flex items-start justify-between gap-2 sm:mb-5 sm:gap-3">
        <div className="flex min-w-0 items-start gap-2 sm:gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 sm:h-10 sm:w-10 sm:rounded-2xl dark:bg-blue-500/10 dark:text-blue-400">
            {icon}
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white">
              {title}
            </h2>

            {description && (
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
        </div>

        {action && (
          <div className="shrink-0">
            {action}
          </div>
        )}
      </div>

      {children}
    </section>
  );
}