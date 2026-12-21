
"use client";

import dynamic from "next/dynamic";
import { PieChart } from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { QueueStatusCounts } from "./types";

const ReactECharts = dynamic(
  () => import("echarts-for-react"),
  { ssr: false }
);

type Props = {
  counts: QueueStatusCounts;
  showCalled?: boolean;
};

export default function QueueStatusChart({
  counts,
  showCalled = true,
}: Props) {
  const items = [
    {
      name: "Waiting",
      value: counts.waiting,
      color: "#F59E0B",
    },
    ...(showCalled
      ? [
          {
            name: "Called",
            value: counts.called,
            color: "#3B82F6",
          },
        ]
      : []),
    {
      name: "Served",
      value: counts.served,
      color: "#10B981",
    },
    {
      name: "Cancelled",
      value: counts.cancelled,
      color: "#F43F5E",
    },
  ];

  const total = items.reduce((sum, item) => sum + item.value, 0);

  const option = {
    animationDuration: 900,

    tooltip: {
      trigger: "item",
      backgroundColor: "#0F172A",
      borderWidth: 0,
      textStyle: {
        color: "#FFFFFF",
      },

      formatter: (params: {
        name: string;
        value: number;
        percent: number;
      }) => {
        return `${params.name}: ${params.value} (${params.percent}%)`;
      },
    },

    series: [
      {
        name: "Queue status",
        type: "pie",
        roseType: "area",
        radius: ["11%", "78%"],
        center: ["50%", "50%"],
        padAngle: 4,
        avoidLabelOverlap: true,
        itemStyle: {
          borderColor: "transparent",
          borderWidth: 4,
          borderRadius: 5,
        },

        label: {
          show: false,
        },

        emphasis: {
          scale: true,
          scaleSize: 7,
        },

        data: items.map((item) => ({
          name: item.name,
          value: item.value,
          itemStyle: {
            color: item.color,
          },
        })),
      },
    ],
  };

  return (
    <DashboardCard
      title="Queue status"
      description="Your queues grouped by status"
      icon={<PieChart size={19} />}
    >
      {total === 0 ? (
        <div className="flex h-[190px] items-center justify-center text-center text-xs text-slate-400">
          No queue status data available yet.
        </div>
      ) : (
        <div className="h-[190px] min-w-0 sm:h-[210px]">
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

      <div className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
        {items.map((item) => (
          <div key={item.name} className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: item.color }}
            />

            <span className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
              {item.name}
            </span>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
              {item.value.toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </DashboardCard>
  );
}