
"use client";

import dynamic from "next/dynamic";
import { BarChart3 } from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { PopularService } from "./types";

const ReactECharts = dynamic(
  () => import("echarts-for-react"),
  { ssr: false }
);

type Props = {
  data: PopularService[];
};

export default function PopularServicesChart({ data }: Props) {
  const sorted = [...data]
    .sort((a, b) => b.queueCount - a.queueCount)
    .slice(0, 5);
  const peak = sorted[0]?.queueCount ?? 0;
  const relativeActivity = sorted.map((item) =>
    peak === 0 ? 0 : Math.round((item.queueCount / peak) * 100),
  );

  const option = {
    animationDuration: 900,

    tooltip: {
      trigger: "axis",
      axisPointer: {
        type: "shadow",
      },
      backgroundColor: "#0F172A",
      borderWidth: 0,
      textStyle: {
        color: "#FFFFFF",
      },
      valueFormatter: (value: number) => `${value}% of top service`,
    },

    grid: {
      left: 5,
      right: 20,
      top: 10,
      bottom: 10,
      containLabel: true,
    },

    xAxis: {
      type: "value",
      min: 0,
      max: 100,
      interval: 25,
      axisLabel: {
        color: "#94A3B8",
        fontSize: 10,
        formatter: (value: number) => `${value}%`,
      },
      splitLine: {
        lineStyle: {
          color: "rgba(148,163,184,0.13)",
          type: "dashed",
        },
      },
    },

    yAxis: {
      type: "category",
      inverse: true,
      data: sorted.map((item) => item.serviceName),

      axisLabel: {
        color: "#94A3B8",
        fontSize: 10,
        width: 115,
        overflow: "truncate",
      },

      axisLine: {
        show: false,
      },

      axisTick: {
        show: false,
      },
    },

    series: [
      {
        name: "Relative activity",
        type: "bar",
        data: relativeActivity,

        barMaxWidth: 17,

        itemStyle: {
          borderRadius: [0, 7, 7, 0],
          color: {
            type: "linear",
            x: 0,
            y: 0,
            x2: 1,
            y2: 0,
            colorStops: [
              { offset: 0, color: "#2563EB" },
              { offset: 1, color: "#818CF8" },
            ],
          },
        },
      },
    ],
  };

  return (
    <DashboardCard
      title="Popular services"
      description="Top five services relative to the most popular service"
      icon={<BarChart3 size={19} />}
    >
      {sorted.length === 0 ? (
        <div className="flex h-[250px] items-center justify-center text-xs text-slate-400">
          No service activity available yet.
        </div>
      ) : (
        <div className="h-[210px] min-w-0 sm:h-[250px]">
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