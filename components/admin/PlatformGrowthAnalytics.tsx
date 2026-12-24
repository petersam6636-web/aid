"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertCircle, BarChart3, CheckCircle2, Store, TrendingUp, Users } from "lucide-react";

export type AnalyticsAccount = {
  role: "customer" | "user" | "admin";
  created_at: string | null;
};

export type AnalyticsProject = {
  id: string;
  user_id: string | null;
  category: string | null;
};

export type AnalyticsQueueRow = {
  project_id: string;
  served: boolean;
  cancelled: boolean;
  created_at: string;
  served_at: string | null;
};

type RangeDays = 7 | 14 | 30;
type ChartMode = "signups" | "served";

type PlatformGrowthAnalyticsProps = {
  accounts: AnalyticsAccount[];
  projects: AnalyticsProject[];
  queues: AnalyticsQueueRow[];
  totalQueuesServed: number | null;
  totalQueuesJoined: number | null;
  analyticsWarning: string | null;
  loading: boolean;
};

function getDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatShortDay(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function normalizeCategory(raw: string | null): string {
  const trimmed = raw?.trim();
  if (!trimmed) return "Uncategorized";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export default function PlatformGrowthAnalytics({
  accounts,
  projects,
  queues,
  totalQueuesServed,
  totalQueuesJoined,
  analyticsWarning,
  loading,
}: PlatformGrowthAnalyticsProps) {
  const [rangeDays, setRangeDays] = useState<RangeDays>(14);
  const [chartMode, setChartMode] = useState<ChartMode>("signups");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [todayMs, setTodayMs] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const ms = now.getTime();
    void Promise.resolve().then(() => {
      if (active) setTodayMs(ms);
    });
    return () => {
      active = false;
    };
  }, []);

  const dayBuckets = useMemo(() => {
    if (todayMs === null) return [];
    const now = new Date(todayMs);

    const days: {
      key: string;
      label: string;
      shortLabel: string;
      signups: number;
      customerSignups: number;
      businessSignups: number;
      served: number;
    }[] = [];

    const byKey = new Map<string, (typeof days)[number]>();

    for (let offset = rangeDays - 1; offset >= 0; offset -= 1) {
      const date = new Date(now);
      date.setDate(now.getDate() - offset);
      const key = getDayKey(date);
      const bucket = {
        key,
        label: formatShortDay(date),
        shortLabel:
          rangeDays === 7
            ? date.toLocaleDateString(undefined, { weekday: "short" })
            : String(date.getDate()),
        signups: 0,
        customerSignups: 0,
        businessSignups: 0,
        served: 0,
      };
      days.push(bucket);
      byKey.set(key, bucket);
    }

    for (const account of accounts) {
      if (!account.created_at) continue;
      const date = new Date(account.created_at);
      if (Number.isNaN(date.getTime())) continue;
      const bucket = byKey.get(getDayKey(date));
      if (!bucket) continue;
      bucket.signups += 1;
      if (account.role === "user") bucket.businessSignups += 1;
      else if (account.role === "customer") bucket.customerSignups += 1;
    }

    for (const queue of queues) {
      if (!queue.served) continue;
      const timestamp = queue.served_at || queue.created_at;
      const date = new Date(timestamp);
      if (Number.isNaN(date.getTime())) continue;
      const bucket = byKey.get(getDayKey(date));
      if (!bucket) continue;
      bucket.served += 1;
    }

    return days;
  }, [accounts, queues, rangeDays, todayMs]);

  const maxBarValue = useMemo(() => {
    let peak = 0;
    for (const bucket of dayBuckets) {
      const value = chartMode === "signups" ? bucket.signups : bucket.served;
      if (value > peak) peak = value;
    }
    return peak;
  }, [chartMode, dayBuckets]);

  const signupsInRange = useMemo(
    () => dayBuckets.reduce((sum, bucket) => sum + bucket.signups, 0),
    [dayBuckets],
  );

  const servedInRange = useMemo(
    () => dayBuckets.reduce((sum, bucket) => sum + bucket.served, 0),
    [dayBuckets],
  );

  const serveRate =
    totalQueuesJoined !== null && totalQueuesJoined > 0 && totalQueuesServed !== null
      ? Math.round((totalQueuesServed / totalQueuesJoined) * 100)
      : null;

  const topCategories = useMemo(() => {
    const projectCategory = new Map<string, string>();
    const stats = new Map<
      string,
      { name: string; businesses: number; served: number; totalQueues: number }
    >();

    for (const project of projects) {
      const category = normalizeCategory(project.category);
      projectCategory.set(project.id, category);
      const entry = stats.get(category) ?? {
        name: category,
        businesses: 0,
        served: 0,
        totalQueues: 0,
      };
      entry.businesses += 1;
      stats.set(category, entry);
    }

    for (const queue of queues) {
      const category = projectCategory.get(queue.project_id) ?? "Other";
      const entry = stats.get(category) ?? {
        name: category,
        businesses: 0,
        served: 0,
        totalQueues: 0,
      };
      entry.totalQueues += 1;
      if (queue.served) entry.served += 1;
      stats.set(category, entry);
    }

    return Array.from(stats.values())
      .sort((a, b) => {
        if (b.served !== a.served) return b.served - a.served;
        if (b.businesses !== a.businesses) return b.businesses - a.businesses;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 6);
  }, [projects, queues]);

  const maxCategoryScore = useMemo(() => {
    if (topCategories.length === 0) return 1;
    const useServed = topCategories.some((item) => item.served > 0);
    return Math.max(
      1,
      ...topCategories.map((item) => (useServed ? item.served : item.businesses)),
    );
  }, [topCategories]);

  const useServedForCategories = topCategories.some((item) => item.served > 0);

  const activeBucket =
    dayBuckets.find((bucket) => bucket.key === hoveredKey) ??
    dayBuckets[dayBuckets.length - 1] ??
    null;

  return (
    <section
      aria-labelledby="growth-analytics-heading"
      className="mt-6 space-y-4"
    >
      {/* Section Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="growth-analytics-heading"
            className="text-base font-bold text-slate-900 dark:text-white"
          >
            Platform growth analytics
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Track served queues, active businesses, daily signups, and top
            categories across Buzaid.
          </p>
        </div>

        {/* Range Switcher */}
        <div
          role="tablist"
          aria-label="Analytics time range"
          className="inline-flex w-fit items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 dark:border-[#253247] dark:bg-[#111C2E]"
        >
          {([7, 14, 30] as const).map((days) => {
            const active = rangeDays === days;
            return (
              <button
                key={days}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setRangeDays(days)}
                className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                  active
                    ? "bg-blue-600 text-white shadow-sm"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                {days} days
              </button>
            );
          })}
        </div>
      </div>

      {analyticsWarning && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
        >
          <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>{analyticsWarning}</p>
        </div>
      )}

      {/* Compact Growth Metric Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Queues served
            </p>
            <CheckCircle2 size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
          ) : (
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {totalQueuesServed !== null ? totalQueuesServed.toLocaleString() : "—"}
            </p>
          )}
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {serveRate !== null ? `${serveRate}% completion rate` : "All-time served"}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Active businesses
            </p>
            <Store size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
          ) : (
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {projects.length.toLocaleString()}
            </p>
          )}
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {topCategories.length} categories listed
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              New signups ({rangeDays}d)
            </p>
            <Users size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
          ) : (
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {signupsInRange.toLocaleString()}
            </p>
          )}
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {accounts.length.toLocaleString()} total registered
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Served ({rangeDays}d)
            </p>
            <TrendingUp size={16} className="text-green-600 dark:text-green-400" aria-hidden="true" />
          </div>
          {loading ? (
            <div className="mt-2 h-7 w-16 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
          ) : (
            <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {servedInRange.toLocaleString()}
            </p>
          )}
          <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            Last {rangeDays} days activity
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-stretch">
        {/* Daily Activity Bar Chart */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 size={16} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {chartMode === "signups" ? "Daily signups" : "Daily queues served"}
                </h3>
              </div>
              {activeBucket && !loading && (
                <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {activeBucket.label}:{" "}
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {chartMode === "signups"
                      ? `${activeBucket.signups} signup${activeBucket.signups === 1 ? "" : "s"}`
                      : `${activeBucket.served} served`}
                  </span>
                  {chartMode === "signups" && activeBucket.signups > 0 && (
                    <span>
                      {" "}
                      ({activeBucket.customerSignups} customer ·{" "}
                      {activeBucket.businessSignups} business)
                    </span>
                  )}
                </p>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Chart metric"
              className="inline-flex w-fit items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-[#0B1220]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === "signups"}
                onClick={() => setChartMode("signups")}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  chartMode === "signups"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                Signups
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={chartMode === "served"}
                onClick={() => setChartMode("served")}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                  chartMode === "served"
                    ? "bg-white text-slate-900 shadow-sm dark:bg-[#172A46] dark:text-white"
                    : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                }`}
              >
                Queues served
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-6 flex h-52 items-end gap-2">
              {Array.from({ length: 10 }).map((_, index) => (
                <div
                  key={index}
                  className="flex-1 animate-pulse rounded-t-lg bg-slate-200/80 dark:bg-[#253247]"
                  style={{ height: `${25 + ((index * 19) % 60)}%` }}
                />
              ))}
            </div>
          ) : (
            <div className="mt-6 flex flex-1 flex-col justify-end">
              <ul
                aria-label={
                  chartMode === "signups"
                    ? "Daily signups bar chart"
                    : "Daily queues served bar chart"
                }
                className={`flex h-52 items-end ${rangeDays === 30 ? "gap-1" : "gap-1.5 sm:gap-2"}`}
              >
                {dayBuckets.map((bucket, index) => {
                  const value =
                    chartMode === "signups" ? bucket.signups : bucket.served;
                  const heightPercent =
                    maxBarValue === 0
                      ? 4
                      : value === 0
                        ? 4
                        : Math.max(10, Math.round((value / maxBarValue) * 100));
                  const isToday = index === dayBuckets.length - 1;
                  const isHovered = hoveredKey === bucket.key;
                  const showLabel =
                    rangeDays === 7 ||
                    (rangeDays === 14 && (index % 2 === 0 || isToday)) ||
                    (rangeDays === 30 && (index % 5 === 0 || isToday));

                  return (
                    <li
                      key={bucket.key}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                      onMouseEnter={() => setHoveredKey(bucket.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                    >
                      <button
                        type="button"
                        onFocus={() => setHoveredKey(bucket.key)}
                        onBlur={() => setHoveredKey(null)}
                        aria-label={`${bucket.label}: ${value} ${
                          chartMode === "signups" ? "signups" : "queues served"
                        }`}
                        title={`${bucket.label}: ${value}`}
                        className="group flex w-full flex-1 flex-col items-center justify-end focus:outline-none"
                      >
                        <span
                          className={`mb-1 text-[10px] font-semibold tabular-nums transition-opacity ${
                            isHovered || (rangeDays === 7 && value > 0)
                              ? "opacity-100 text-slate-700 dark:text-slate-200"
                              : "opacity-0"
                          }`}
                        >
                          {value}
                        </span>
                        <span className="flex h-full w-full max-w-12 items-end rounded-lg bg-slate-100/80 dark:bg-[#0B1220]">
                          <span
                            className={`w-full rounded-lg transition-all duration-200 ${
                              value === 0
                                ? "bg-slate-200 dark:bg-[#253247]"
                                : isToday || isHovered
                                  ? "bg-[#2563EB]"
                                  : "bg-blue-400/80 dark:bg-blue-500/70"
                            }`}
                            style={{ height: `${heightPercent}%` }}
                          />
                        </span>
                      </button>
                      <span
                        className={`h-4 whitespace-nowrap text-[10px] tabular-nums ${
                          showLabel
                            ? isToday
                              ? "font-semibold text-blue-600 dark:text-blue-400"
                              : "text-slate-500 dark:text-slate-400"
                            : "text-transparent"
                        }`}
                      >
                        {bucket.shortLabel}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Top-Performing Categories */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 dark:border-[#253247] dark:bg-[#111C2E]">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Top-performing categories
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {useServedForCategories
                ? "Ranked by queues served (last 30 days)"
                : "Ranked by active businesses listed"}
            </p>
          </div>

          {loading ? (
            <div className="mt-5 space-y-4">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="space-y-2">
                  <div className="h-3.5 w-40 animate-pulse rounded bg-slate-200/80 dark:bg-[#253247]" />
                  <div className="h-2 w-full animate-pulse rounded-full bg-slate-100 dark:bg-[#172A46]" />
                </div>
              ))}
            </div>
          ) : topCategories.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                No category data yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Categories appear here once businesses are registered.
              </p>
            </div>
          ) : (
            <ul className="mt-5 space-y-4">
              {topCategories.map((category, index) => {
                const metric = useServedForCategories
                  ? category.served
                  : category.businesses;
                const widthPercent = Math.max(
                  6,
                  Math.round((metric / maxCategoryScore) * 100),
                );
                return (
                  <li key={category.name}>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="truncate font-semibold text-slate-900 dark:text-white">
                          {category.name}
                        </span>
                      </div>
                      <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">
                        {category.businesses} biz · {category.served} served
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#0B1220]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          index === 0
                            ? "bg-[#2563EB]"
                            : "bg-blue-400/80 dark:bg-blue-500/70"
                        }`}
                        style={{ width: `${widthPercent}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
