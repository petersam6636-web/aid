
export function FinanceCardSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
      <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-9 w-40 rounded bg-slate-200 dark:bg-slate-800" />
      <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

export function FinanceChartSkeleton() {
  return (
    <div className="animate-pulse rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
      <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-800" />

      <div className="flex items-end gap-3 h-44">
        {[45, 70, 55, 85, 65, 95, 75].map(
          (height, index) => (
            <div
              key={index}
              className="flex-1 rounded-t-lg bg-slate-200 dark:bg-slate-800"
              style={{ height: `${height}%` }}
            />
          )
        )}
      </div>
    </div>
  );
}