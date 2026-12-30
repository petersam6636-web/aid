import { Suspense } from "react";
import SmartSearchClient from "@/components/search/SmartSearchClient";

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] p-4 dark:bg-[#0B1220]">
          <div className="mx-auto max-w-3xl space-y-4">
            <div className="h-12 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          </div>
        </div>
      }
    >
      <SmartSearchClient />
    </Suspense>
  );
}
