"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useApp } from "@/lib/useApp";
import type { ThemePreference } from "@/lib/appContext";

const themeOptions: {
  value: ThemePreference;
  label: string;
  description: string;
  icon: typeof Sun;
}[] = [
  {
    value: "light",
    label: "Light",
    description: "Bright, clean surface for well-lit environments.",
    icon: Sun,
  },
  {
    value: "system",
    label: "Auto",
    description: "Matches your device appearance automatically.",
    icon: Monitor,
  },
  {
    value: "dark",
    label: "Dark",
    description: "Deep navy palette designed for low-light comfort.",
    icon: Moon,
  },
];

export default function ThemeSwitcher() {
  const { theme, setTheme } = useApp();
  const activeOption =
    themeOptions.find((option) => option.value === theme) ?? themeOptions[1];

  return (
    <div className="space-y-3">
      <div
        role="radiogroup"
        aria-label="Theme preference"
        className="grid grid-cols-3 gap-1.5 rounded-2xl border border-slate-200/80 bg-slate-100/90 p-1.5 dark:border-[#253247] dark:bg-[#0B1220]"
      >
        {themeOptions.map(({ value, label, icon: Icon }) => {
          const isSelected = theme === value;

          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => setTheme(value)}
              className={`group flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isSelected
                  ? "bg-white text-blue-600 shadow-sm ring-1 ring-slate-200/90 dark:bg-[#172A46] dark:text-blue-400 dark:ring-blue-500/30"
                  : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              }`}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  isSelected
                    ? "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
                    : "bg-transparent text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-slate-200"
                }`}
              >
                <Icon size={15} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {activeOption.description}
        </p>
        <div
          className="flex items-center gap-1.5"
          aria-hidden="true"
        >
          <span className="h-2.5 w-2.5 rounded-full border border-slate-300 bg-[#F8FAFC] dark:border-slate-600" />
          <span className="h-2.5 w-2.5 rounded-full bg-[#2563EB]" />
          <span className="h-2.5 w-2.5 rounded-full border border-slate-700 bg-[#0B1220]" />
        </div>
      </div>
    </div>
  );
}
