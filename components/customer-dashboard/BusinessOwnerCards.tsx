"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowUpRight,
  BriefcaseBusiness,
  Clock3,
  PhoneCall,
  UserRound,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type {
  BusinessOperationsSummary,
  QueueCustomerPreview,
} from "./types";

const ReactECharts = dynamic(
  () => import("echarts-for-react"),
  { ssr: false },
);

export function DailyOperationsCard({
  summary,
}: {
  summary: BusinessOperationsSummary;
}) {
  const metrics = [
    { name: "Joined today", value: summary.queuesToday, color: "#3B82F6" },
    { name: "Served today", value: summary.servedToday, color: "#10B981" },
    { name: "Waiting now", value: summary.waiting, color: "#F59E0B" },
    { name: "Called now", value: summary.called, color: "#8B5CF6" },
  ];
  const peak = Math.max(0, ...metrics.map((metric) => metric.value));
  const chartData = metrics.map((metric) => ({
    name: metric.name,
    count: metric.value,
    percent: peak === 0 ? 0 : Math.round((metric.value / peak) * 100),
    value: [
      metric.name,
      peak === 0 ? 0 : Math.round((metric.value / peak) * 100),
    ],
    itemStyle: { color: metric.color },
  }));

  const option = {
    animationDuration: 700,
    tooltip: {
      trigger: "item",
      backgroundColor: "#0F172A",
      borderWidth: 0,
      textStyle: { color: "#FFFFFF", fontSize: 11 },
      formatter: (params: {
        name: string;
        value: unknown;
        data: unknown;
      } | {
        name: string;
        value: unknown;
        data: unknown;
      }[]) => {
        const point = Array.isArray(params) ? params[0] : params;
        if (!point) return "";

        const rawData = point.data;
        const count =
          typeof rawData === "object" &&
          rawData !== null &&
          "count" in rawData &&
          typeof rawData.count === "number"
            ? rawData.count
            : 0;
        const rawValue = Array.isArray(point.value)
          ? point.value[1]
          : point.value;
        const percent = typeof rawValue === "number" ? rawValue : 0;

        return `${point.name}: ${count} (${percent}% of highest count)`;
      },
    },
    polar: {
      radius: ["24%", "78%"],
    },
    angleAxis: {
      type: "value",
      min: 0,
      max: 100,
      interval: 25,
      startAngle: 90,
      clockwise: true,
      axisLabel: {
        color: "#94A3B8",
        fontSize: 9,
        formatter: (value: number) => `${value}%`,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: "rgba(148,163,184,0.12)",
          type: "dashed",
        },
      },
    },
    radiusAxis: {
      type: "category",
      data: metrics.map((metric) => metric.name),
      axisLabel: { show: false },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: {
        lineStyle: {
          color: "rgba(148,163,184,0.16)",
        },
      },
    },
    series: [
      {
        name: "Daily operations",
        type: "bar",
        coordinateSystem: "polar",
        roundCap: true,
        barWidth: 12,
        showBackground: true,
        backgroundStyle: {
          color: "rgba(148,163,184,0.10)",
        },
        data: chartData,
      },
    ],
  };

  return (
    <DashboardCard
      title="Queue activity"
      description="Customers joined and served today, with live waiting and called counts"
      icon={<BriefcaseBusiness size={19} />}
      action={
        <Link
          href="/user/queue"
          aria-label="View queue"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
        >
          <ArrowUpRight size={17} />
        </Link>
      }
    >
      <div className="h-[210px] min-w-0 sm:h-[230px]">
        <ReactECharts
          option={option}
          notMerge
          lazyUpdate
          autoResize
          style={{ height: "100%", width: "100%" }}
        />
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
        {metrics.map((metric, index) => (
          <div key={metric.name} className="flex min-w-0 items-center gap-2">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: metric.color }}
            />
            <span className="min-w-0 flex-1 truncate text-[10px] text-slate-500 dark:text-slate-400">
              {metric.name}
            </span>
            <span className="shrink-0 text-[9px] tabular-nums text-slate-400 dark:text-slate-500">
              {metric.value.toLocaleString()}
            </span>
            <span className="shrink-0 text-[10px] font-bold text-slate-900 dark:text-white">
              {chartData[index].percent}%
            </span>
          </div>
        ))}
      </div>
    </DashboardCard>
  );
}

export function QueueWaitCard({
  customers,
}: {
  customers: QueueCustomerPreview[];
}) {
  const longestWaiting = customers
    .filter((customer) => customer.status === "waiting")
    .sort(
      (left, right) =>
        new Date(left.joinedAt).getTime() - new Date(right.joinedAt).getTime(),
    )
    .slice(0, 3);

  return (
    <DashboardCard
      title="Waiting longest"
      description="The first three customers still waiting"
      icon={<Clock3 size={19} />}
      action={
        <Link
          href="/user/queue"
          aria-label="View queue"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
        >
          <ArrowUpRight size={17} />
        </Link>
      }
    >
      {longestWaiting.length === 0 ? (
        <div className="flex min-h-[150px] items-center justify-center text-center text-xs text-slate-400">
          No customers are waiting right now.
        </div>
      ) : (
        <div className="space-y-3">
          {longestWaiting.map((customer) => (
            <div
              key={customer.id}
              className="flex min-w-0 items-center gap-2.5 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-900/60"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <UserRound size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  {customer.customerName}
                </p>
                <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {customer.queueCode} · {customer.serviceName}
                </p>
                <p className="mt-0.5 text-[9px] text-slate-400">
                  Joined{" "}
                  {new Date(customer.joinedAt).toLocaleTimeString("en-GH", {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}

export function CalledCustomersCard({
  customers,
}: {
  customers: QueueCustomerPreview[];
}) {
  const calledCustomers = customers
    .filter((customer) => customer.status === "called")
    .sort(
      (left, right) =>
        new Date(left.joinedAt).getTime() - new Date(right.joinedAt).getTime(),
    )
    .slice(0, 3);

  return (
    <DashboardCard
      title="Called customers"
      description="Customers who have been called and are ready for service"
      icon={<PhoneCall size={19} />}
      action={
        <Link
          href="/user/queue"
          aria-label="Manage queue"
          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
        >
          <ArrowUpRight size={17} />
        </Link>
      }
    >
      {calledCustomers.length === 0 ? (
        <div className="flex min-h-[150px] items-center justify-center text-center text-xs text-slate-400">
          No customers have been called yet.
        </div>
      ) : (
        <div className="space-y-3">
          {calledCustomers.map((customer) => (
            <div
              key={customer.id}
              className="flex min-w-0 items-center gap-2.5 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-900/60"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <UserRound size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  {customer.customerName}
                </p>
                <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                  {customer.queueCode} · {customer.serviceName}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}
