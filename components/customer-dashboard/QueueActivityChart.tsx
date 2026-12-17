
"use client";

import dynamic from "next/dynamic";
import { Activity, TrendingUp } from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { QueueActivityPoint } from "./types";

const ReactECharts = dynamic(
  () => import("echarts-for-react"),
  { ssr: false }
);

type Props = {
  data: QueueActivityPoint[];
};

export default function QueueActivityChart({ data }: Props) {
  const total = data.reduce((sum, item) => sum + item.queues, 0);
  const peak = Math.max(0, ...data.map((item) => item.queues));
  const relativeActivity = data.map((item) =>
    peak === 0 ? 0 : Math.round((item.queues / peak) * 100),
  );

  const option = {
    animationDuration: 900,

    tooltip: {
      trigger: "axis",
      backgroundColor: "#0F172A",
      borderWidth: 0,
      padding: 12,
      textStyle: {
        color: "#FFFFFF",
        fontSize: 12,
      },
      valueFormatter: (value: number) => `${value}% of busiest day`,
    },

    grid: {
      left: 8,
      right: 15,
      top: 20,
      bottom: 10,
      containLabel: true,
    },

    xAxis: {
      type: "category",
      boundaryGap: false,
      data: data.map((item) => item.label),

      axisLine: {
        show: false,
      },

      axisTick: {
        show: false,
      },

      axisLabel: {
        color: "#94A3B8",
        fontSize: 10,
        margin: 14,
      },
    },

    yAxis: {
      type: "value",
      min: 0,
      max: 100,
      interval: 25,

      axisLabel: {
        color: "#94A3B8",
        fontSize: 10,
        formatter: (value: number) => `${value}%`,
      },

      axisLine: {
        show: false,
      },

      axisTick: {
        show: false,
      },

      splitLine: {
        lineStyle: {
          color: "rgba(148,163,184,0.13)",
          type: "dashed",
        },
      },
    },

    series: [
      {
        name: "Relative activity",
        type: "line",
        smooth: true,
        showSymbol: true,
        symbol: "circle",
        symbolSize: 7,

        data: relativeActivity,

        lineStyle: {
          width: 3,
          color: "#3B82F6",
        },

        itemStyle: {
          color: "#3B82F6",
          borderColor: "#FFFFFF",
          borderWidth: 2,
        },

        areaStyle: {
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              {
                offset: 0,
                color: "rgba(59,130,246,0.28)",
              },
              {
                offset: 1,
                color: "rgba(59,130,246,0.015)",
              },
            ],
          },
        },
      },
    ],
  };

  return (
    <DashboardCard
      title="Queue activity"
      description="Daily queue volume relative to your busiest day"
      icon={<Activity size={19} />}
      action={
        <div className="flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
          <TrendingUp size={13} />
          {total} total
        </div>
      }
    >
      {data.length === 0 ? (
        <div className="flex h-[260px] items-center justify-center text-center text-xs text-slate-400">
          No queue activity available yet.
        </div>
      ) : (
        <div className="h-[220px] min-w-0 sm:h-[260px]">
          <ReactECharts
            option={option}
            notMerge
            lazyUpdate
            autoResize
            style={{
              height: "100%",
              width: "100%",
            }}
          />
        </div>
      )}
    </DashboardCard>
  );
}