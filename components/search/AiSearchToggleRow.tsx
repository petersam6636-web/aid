"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import {
  AI_SEARCH_PREF_EVENT,
  readStoredAiSearchPreference,
  writeStoredAiSearchPreference,
} from "@/lib/search/intent";

export default function AiSearchToggleRow() {
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setEnabled(readStoredAiSearchPreference(true));
    });

    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      if (typeof detail === "boolean") {
        setEnabled(detail);
      } else {
        setEnabled(readStoredAiSearchPreference(true));
      }
    };
    window.addEventListener(AI_SEARCH_PREF_EVENT, onChanged);
    return () => {
      active = false;
      window.removeEventListener(AI_SEARCH_PREF_EVENT, onChanged);
    };
  }, []);

  const toggle = () => {
    const next = !enabled;
    setEnabled(next);
    writeStoredAiSearchPreference(next);
  };

  return (
    <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-[#111C2E] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Sparkles size={15} className="shrink-0 text-[#2563EB] dark:text-blue-400" aria-hidden="true" />
            AI Search
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Understand everyday problem descriptions (like &ldquo;my phone battery is damaged&rdquo;). When off, regular keyword search is used without AI.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Toggle AI Search"
          onClick={toggle}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E] ${
            enabled ? "bg-[#2563EB]" : "bg-slate-300 dark:bg-slate-600"
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
              enabled ? "translate-x-6" : "translate-x-1"
            }`}
          />
        </button>
      </div>
    </div>
  );
}
